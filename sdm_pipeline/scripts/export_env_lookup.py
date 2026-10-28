"""
Precompute step for the "click anywhere on the map" environmental-conditions
feature (app/Http/Controllers/EnvironmentalConditionController.php ->
speciesdistribution.tsx's side panel).

Run AFTER sdm_pipeline/data/env/predictors_full.tif exists (produced by
R/03_fetch_environmental_data.R -- an early pipeline stage, not part of the
outputs/ folder that's normally shared). Never touches anything under
sdm_pipeline/R/.

Why this exists: EnvironmentalConditionController::show() used to shell out
to `Rscript R/query_env_point.R <lng> <lat>` on every single map click. That
requires R/terra installed and sdm_pipeline mounted wherever Laravel runs --
neither is true in the app's Docker deployment (see
RASTER_WEB_OPTIMIZATION_REPORT.md-adjacent investigation: no R in
docker/app/Dockerfile, no sdm_pipeline volume mount, no SDM_PIPELINE_ROOT/
RSCRIPT_PATH/R_LIBS_USER configured anywhere), so it 500s there. This script
moves the expensive part (reading a large multi-band GeoTIFF) out of the
live request path entirely, the same pattern export_web_rasters.py already
applies to the suitability rasters: do the raster work once, offline, and
leave Laravel with a cheap lookup against a small precomputed file.

What it does: reads the 9 bands EnvironmentalConditionController::
VARIABLE_META actually uses (by GDAL band description -- "bio2", "bio4",
"bio10", "bio16", "bio18", "bio19", "soc", "sand", "nitrogen", set by
R/03_fetch_environmental_data.R's `names(r_crop) <- ...` / `names(soil_proj)
<- soil_vars`), downsamples them the same nodata-aware way as
export_web_rasters.py, and writes:

  - outputs/env_lookup/predictors_lookup.bin -- a flat, PIXEL-INTERLEAVED
    float32 grid (all 9 band values for cell 0, then all 9 for cell 1, ...).
    Pixel-interleaved (not band-sequential) on purpose: a single point query
    needs all 9 values for one cell, so this makes that one fseek() + one
    36-byte fread() in PHP, not 9 separate seeks across the file. Left
    UNCOMPRESSED on purpose too -- compression would break O(1) random
    access, and this file is never sent to a browser (read server-side
    only), so its size isn't a page-weight concern the way the suitability
    rasters were.
  - outputs/env_lookup/predictors_lookup.json -- sidecar: grid
    width/height, the affine transform (origin + pixel size, same
    convention as GDAL/terra), nodata marker, and the band order the binary
    file's 9-float records follow (so PHP never has to guess it).

outputs/ is what fetch_models.py --sdm / a teammate handoff actually
distributes (predictors_full.tif itself is not), so this is written there
rather than back into data/env/ -- same reasoning as export_web_rasters.py
writing into each species' outputs/<slug>/web/.

Usage:
    .venv/Scripts/python.exe scripts/export_env_lookup.py

Requires: rasterio, numpy (sdm_pipeline/.venv via requirements.txt).
"""

import json
import math
import struct
from pathlib import Path

import numpy as np
import rasterio
from rasterio.enums import Resampling

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
PREDICTORS_FULL = PIPELINE_ROOT / "data" / "env" / "predictors_full.tif"
OUT_DIR = PIPELINE_ROOT / "outputs" / "env_lookup"

# Matches EnvironmentalConditionController::VARIABLE_META exactly -- this
# list IS the lookup file's band order (see "bands" in the JSON sidecar).
VARIABLES = ["bio2", "bio4", "bio10", "bio16", "bio18", "bio19", "soc", "sand", "nitrogen"]

# Same reasoning as export_web_rasters.py's TARGET_MAX_DIM: far more detail
# than a "click a point, see the local climate" UI needs, picked with
# headroom rather than tuned to a minimum. This file is read server-side
# only (never downloaded by the browser), so there's no tile-render ceiling
# to size against the way there was for the suitability rasters -- the
# limit here is just "keep it comfortably small on disk".
TARGET_MAX_DIM = 1400

NODATA = np.float32(np.nan)


def band_index_by_description(src: rasterio.DatasetReader, description: str) -> int:
    try:
        return src.descriptions.index(description) + 1  # rasterio bands are 1-indexed
    except ValueError:
        available = ", ".join(d or "<unnamed>" for d in src.descriptions)
        raise SystemExit(
            f"predictors_full.tif has no band described '{description}'. "
            f"Available band descriptions: {available}. "
            "This script expects the exact names R/03_fetch_environmental_data.R "
            "writes (names(r_crop) <- paste0('bio', i) / names(soil_proj) <- soil_vars) "
            "-- if those changed, update VARIABLES here to match."
        )


def main() -> None:
    if not PREDICTORS_FULL.exists():
        raise SystemExit(
            f"{PREDICTORS_FULL} not found. This is an early-pipeline intermediate "
            "(R/03_fetch_environmental_data.R), not part of outputs/ -- run the "
            "pipeline's environmental-data stage first, or copy it in from a machine "
            "that has, before running this script."
        )

    OUT_DIR.mkdir(parents=True, exist_ok=True)

    with rasterio.open(PREDICTORS_FULL) as src:
        band_indices = [band_index_by_description(src, v) for v in VARIABLES]

        factor = max(src.width, src.height) / TARGET_MAX_DIM
        if factor <= 1:
            factor = 1
        new_w = max(1, round(src.width / factor))
        new_h = max(1, round(src.height / factor))

        # One array per variable, nodata-aware averaging -- same validated
        # approach as export_web_rasters.py's downsample_tif().
        bands = [
            src.read(idx, out_shape=(1, new_h, new_w), resampling=Resampling.average).astype(
                "float32"
            )
            for idx in band_indices
        ]

        dst_transform = src.transform * src.transform.scale(
            src.width / new_w, src.height / new_h
        )
        crs = src.crs

    # Pixel-interleaved: stack into (new_h, new_w, len(VARIABLES)), then a
    # single flat row-major write gives exactly the "9 floats per cell,
    # cells in row-major order" layout the PHP side seeks into.
    stacked = np.stack(bands, axis=-1)  # (h, w, n_vars)
    stacked = np.where(np.isnan(stacked), NODATA, stacked).astype("<f4")  # explicit little-endian

    bin_path = OUT_DIR / "predictors_lookup.bin"
    stacked.tofile(bin_path)

    # Affine transform as GDAL/terra give it: x = origin_x + col*pixel_w,
    # y = origin_y + row*pixel_h (pixel_h negative, north-up).
    sidecar = {
        "width": new_w,
        "height": new_h,
        "bands": VARIABLES,
        "dtype": "float32",
        "byte_order": "little",
        "nodata": None,  # JSON has no NaN -- PHP checks is_nan() after unpacking instead
        "crs": str(crs),
        "transform": {
            "origin_x": dst_transform.c,
            "origin_y": dst_transform.f,
            "pixel_width": dst_transform.a,
            "pixel_height": dst_transform.e,
        },
    }
    json_path = OUT_DIR / "predictors_lookup.json"
    json_path.write_text(json.dumps(sidecar, indent=2))

    bin_bytes = bin_path.stat().st_size
    src_bytes = PREDICTORS_FULL.stat().st_size
    print(
        f"{PREDICTORS_FULL} ({src_bytes / 1e6:.1f}MB, {len(VARIABLES)} of its bands) "
        f"-> {bin_path} ({bin_bytes / 1e6:.2f}MB) + {json_path.name}"
    )


if __name__ == "__main__":
    main()
