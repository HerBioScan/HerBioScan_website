"""
Post-processing step for the web-published suitability rasters.

Run AFTER the R pipeline (sdm_pipeline/R/*.R) has produced outputs/ --
reads the already-written Projections/<dotname>.<suffix>.tif files as
plain input and never touches anything under sdm_pipeline/R/. The
analytical rasters stay exactly as the R pipeline wrote them; this only
adds smaller web/<dotname>.<suffix>.web.tif copies alongside stage 10's
existing web/ exports (bounds.json, species.json, etc.) for
PublishSdmOutputs.php to prefer.

Why this is needed: SuitabilityMapLayer.tsx fetches and client-side
decodes the whole raster before rendering anything. The R pipeline's
native prediction grid (e.g. 8737x4909 for Dipterocarpus_alatus, ~43M
cells) is far finer than a Leaflet map can ever display -- GeoRasterLayer
itself caps render resolution at 256px per tile -- so nearly all of that
detail is wasted bytes on every single page load. Downsampling to
TARGET_MAX_DIM per side plus proper DEFLATE compression is expected to
take a 20-42MB raster down to roughly 1MB.

Value semantics are left untouched on purpose (still float32, still 0-1
suitability, still NaN nodata) specifically so the frontend needs zero
changes -- see RASTER_WEB_OPTIMIZATION_REPORT.md for why a byte-packed
encoding was considered and rejected (it would silently break
SuitabilityCompareLayers.tsx's raw-pixel-value change/diff view).

Usage:
    .venv/Scripts/python.exe scripts/export_web_rasters.py [species_slug]

Requires: rasterio, numpy (installed in sdm_pipeline/.venv via
requirements.txt, not the system/R environment -- see
RASTER_WEB_OPTIMIZATION_REPORT.md for why this is a separate Python venv
rather than an R dependency).
"""

import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.enums import Resampling

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
OUTPUTS_DIR = PIPELINE_ROOT / "outputs"

# Longest raster side after downsampling. GeoRasterLayer renders at 256px
# per tile, so this is already several times more detail than the map can
# show -- picked with headroom rather than tuned to the exact minimum.
TARGET_MAX_DIM = 1400

GDAL_CREATION_OPTIONS = {
    "compress": "deflate",
    "predictor": 3,  # floating-point predictor -- pairs with dtype float32 below
    "tiled": True,
    "blockxsize": 256,
    "blockysize": 256,
}


def downsample_tif(src_path: Path, dst_path: Path) -> tuple[int, int]:
    """Writes a downsampled, compressed copy of src_path to dst_path.
    Returns (src_bytes, dst_bytes) for reporting.
    """
    with rasterio.open(src_path) as src:
        factor = max(src.width, src.height) / TARGET_MAX_DIM
        if factor <= 1:
            # Already small enough (e.g. a coarse-extent species) -- copy
            # the band through unchanged rather than upsampling.
            factor = 1
        new_w = max(1, round(src.width / factor))
        new_h = max(1, round(src.height / factor))

        # Resampling.average is nodata-aware in GDAL's decimated-read path --
        # confirmed directly (valid-pixel fraction stays ~27-29% before and
        # after downsampling a sample raster), so NaN-masked ocean/
        # out-of-domain cells don't bleed into neighbouring valid land
        # cells near a coastline.
        data = src.read(1, out_shape=(1, new_h, new_w), resampling=Resampling.average)

        dst_transform = src.transform * src.transform.scale(
            src.width / new_w, src.height / new_h
        )

        dst_path.parent.mkdir(parents=True, exist_ok=True)
        profile = {
            "driver": "GTiff",
            "height": new_h,
            "width": new_w,
            "count": 1,
            "dtype": "float32",
            "crs": src.crs,
            "transform": dst_transform,
            "nodata": np.nan,
            **GDAL_CREATION_OPTIONS,
        }
        with rasterio.open(dst_path, "w", **profile) as dst:
            dst.write(data.astype("float32"), 1)

    return src_path.stat().st_size, dst_path.stat().st_size


def process_species(species_dir: Path) -> None:
    web_dir = species_dir / "web"
    species_json = web_dir / "species.json"
    if not species_json.exists():
        print(f"skip {species_dir.name}: no web/species.json (run stage 10 first)")
        return

    species = json.loads(species_json.read_text())
    slug = species["slug"]
    dotname = slug.replace("_", ".")
    proj_dir = species_dir / "Projections"

    suffixes = ["Current"]
    scenarios_json = web_dir / "future_scenarios.json"
    if scenarios_json.exists():
        scenarios = json.loads(scenarios_json.read_text())
        suffixes += [s["scenario_name"] for s in scenarios]

    for suffix in suffixes:
        src = proj_dir / f"{dotname}.{suffix}.tif"
        if not src.exists():
            print(f"  {slug}/{suffix}: missing source raster, skipping")
            continue

        dst = web_dir / f"{dotname}.{suffix}.web.tif"
        src_bytes, dst_bytes = downsample_tif(src, dst)
        print(
            f"  {slug}/{suffix}: {src_bytes / 1e6:.1f}MB -> {dst_bytes / 1e6:.2f}MB "
            f"({src_bytes / dst_bytes:.0f}x smaller)"
        )


def main() -> None:
    only_slug = sys.argv[1] if len(sys.argv) > 1 else None

    species_dirs = sorted(d for d in OUTPUTS_DIR.iterdir() if d.is_dir())
    if only_slug:
        species_dirs = [d for d in species_dirs if d.name.lower() == only_slug.lower()]
        if not species_dirs:
            print(f"No species directory matching '{only_slug}' under {OUTPUTS_DIR}")
            sys.exit(1)

    for species_dir in species_dirs:
        print(species_dir.name)
        process_species(species_dir)


if __name__ == "__main__":
    main()
