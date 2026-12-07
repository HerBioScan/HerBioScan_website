"""
Fetches model weights from the BlueSR/HerbaScan_Weights Hugging Face repo
(public, no token needed) into the exact local paths each service expects.

Each MANIFEST entry is deliberately just two independent paths:
  - repo_path:  the file's path inside the HF repo
  - local_path: where it belongs in this project, relative to the repo root
They don't have to match -- add an entry as soon as a weight lands in the HF
repo, regardless of what folder it's uploaded under.

Usage:
    pip install huggingface_hub
    python fetch_models.py                # download everything missing
    python fetch_models.py --check-only   # report what's missing, download nothing
    python fetch_models.py --images       # also the seeded sheet/field images (~2.1 GB, two zips)
    python fetch_models.py --digitisation-samples  # also the real digitisation-job images for the seeder (~3.9 GB)
    python fetch_models.py --figure-sheets  # also the figure-species sheet images (~4.3 GB)
    python fetch_models.py --sdm          # also the SDM outputs + env predictor raster (~16.5 GB)
    python fetch_models.py --wfo          # also the WFO plant list (~600 MB, species-name checks)
    python fetch_models.py --herbascan    # also the sibling HerbaScan repo's weights (~18 GB)

--images/--sdm/--wfo/--herbascan are opt-in: they are either data (not weights) or belong to
a separate sibling project, and --sdm/--herbascan are both large. --images' zips are each
downloaded into the Hugging Face cache and then extracted, so budget about twice their size
in free disk while that runs; --sdm/--herbascan/--wfo fetch directly into place (no zip step,
no extra transient disk usage).

One entry failing (404, network drop, disk full, ...) does not stop the rest -- every fetch
is independent, failures are collected and reported at the end, and the process exits
non-zero only if a real fetch (not --check-only) actually failed.
"""
import argparse
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

from huggingface_hub import hf_hub_download, snapshot_download

ROOT = Path(__file__).resolve().parent
HF_REPO_ID = "BlueSR/HerbaScan_Weights"

# Confirmed uploaded (see README_MASTER.md §7.1 / the HF repo's ai_service_identification/models/ folder).
MANIFEST = [
    {
        "repo_path": "ai_service_identification/models/bioclip2_latest.pth",
        "local_path": "ai_service_identification/models/bioclip2_latest.pth",
    },
    {
        "repo_path": "ai_service_identification/models/open_clip_pytorch_model.bin",
        "local_path": "ai_service_identification/models/open_clip_pytorch_model.bin",
    },
    {
        "repo_path": "ai_service_identification/models/class_text_features_gbif.pt",
        "local_path": "ai_service_identification/models/class_text_features_gbif.pt",
    },
    {
        "repo_path": "ai_service_identification/models/stageA_valid_final_best.pth",
        "local_path": "ai_service_identification/models/stageA_valid_final_best.pth",
    },

    # Confirmed uploaded under a metadata_extraction/ prefix (the staging mirror
    # folder got pushed to the HF repo as-is) -- local_path intentionally differs,
    # it belongs under digitisation_pipeline/, not metadata_extraction/.
    {
        "repo_path": "metadata_extraction/models/glm-ocr/chat_template.jinja",
        "local_path": "digitisation_pipeline/models/glm-ocr/chat_template.jinja",
    },
    {
        "repo_path": "metadata_extraction/models/glm-ocr/config.json",
        "local_path": "digitisation_pipeline/models/glm-ocr/config.json",
    },
    {
        "repo_path": "metadata_extraction/models/glm-ocr/generation_config.json",
        "local_path": "digitisation_pipeline/models/glm-ocr/generation_config.json",
    },
    {
        "repo_path": "metadata_extraction/models/glm-ocr/model.safetensors",
        "local_path": "digitisation_pipeline/models/glm-ocr/model.safetensors",
    },
    {
        "repo_path": "metadata_extraction/models/glm-ocr/processor_config.json",
        "local_path": "digitisation_pipeline/models/glm-ocr/processor_config.json",
    },
    {
        "repo_path": "metadata_extraction/models/glm-ocr/tokenizer.json",
        "local_path": "digitisation_pipeline/models/glm-ocr/tokenizer.json",
    },
    {
        "repo_path": "metadata_extraction/models/glm-ocr/tokenizer_config.json",
        "local_path": "digitisation_pipeline/models/glm-ocr/tokenizer_config.json",
    },
    {
        "repo_path": "metadata_extraction/models/glm-ocr-adapter/adapter_config.json",
        "local_path": "digitisation_pipeline/models/glm-ocr-adapter/adapter_config.json",
    },
    {
        "repo_path": "metadata_extraction/models/glm-ocr-adapter/adapter_model.safetensors",
        "local_path": "digitisation_pipeline/models/glm-ocr-adapter/adapter_model.safetensors",
    },

    # Lives at colour_correction/herbarium_region.pt on the HF repo (no "weights/"
    # segment in the repo path -- confirmed via the tree API, 281,439,845 bytes).
    # local_path keeps "weights/" since that's where CC_WEIGHTS_PATH expects it.
    {
        "repo_path": "colour_correction/herbarium_region.pt",
        "local_path": "colour_correction/weights/herbarium_region.pt",
    },

    # Label PDF the /labels page fills in (49 KB; the page disables download without it).
    {
        "repo_path": "templates/herbarium_label_template.pdf",
        "local_path": "herbarium_digitisation/public/templates/herbarium_label_template.pdf",
    },

    # qwen2.5:7b-instruct (ollama service) is NOT fetched here -- the ollama
    # container pulls its own Modelfile + Q4_K_M GGUF straight from the same HF
    # repo at boot (see docker/ollama/entrypoint.sh). Revisit later if we want
    # this script to be the one single place every weight comes through.
]

# HerbaScan's own measurement pipeline -- a sibling repo that always lives at
# ../HerBioScan-Segmentation relative to this project root (the two repos are developed side by
# side on purpose). Opt-in via --herbascan: unlike MANIFEST above, these weights
# belong to a different project entirely, so they shouldn't download by default on
# every plain `python fetch_models.py` run. Uploaded under the measurement_pipeline/
# prefix on the same HF repo. This is the full inference set (the same files as
# HerbaScan's herbascan/io/model_manager.py weight sets); the training .pt
# checkpoints next to the ONNX files and everything under archive/ are skipped.
HERBASCAN_MANIFEST = [
    {
        "repo_path": "measurement_pipeline/acd/best.onnx",
        "local_path": "../HerBioScan-Segmentation/weights/acd/best.onnx",
    },
    {
        "repo_path": "measurement_pipeline/pcd/best.onnx",
        "local_path": "../HerBioScan-Segmentation/weights/pcd/best.onnx",
    },
    {
        "repo_path": "measurement_pipeline/pcd/LeafPriority.onnx",
        "local_path": "../HerBioScan-Segmentation/weights/pcd/LeafPriority.onnx",
    },
    {
        "repo_path": "measurement_pipeline/pcd/best_new.onnx",
        "local_path": "../HerBioScan-Segmentation/weights/pcd/best_new.onnx",
    },
    {
        "repo_path": "measurement_pipeline/landmarks/best.onnx",
        "local_path": "../HerBioScan-Segmentation/weights/landmarks/best.onnx",
    },
    {
        "repo_path": "measurement_pipeline/ruler_classifier/ruler_classifier_38classes_v-1.pt",
        "local_path": "../HerBioScan-Segmentation/weights/ruler_classifier/ruler_classifier_38classes_v-1.pt",
    },
    {
        "repo_path": "measurement_pipeline/ruler_classifier/ruler_classes.txt",
        "local_path": "../HerBioScan-Segmentation/weights/ruler_classifier/ruler_classes.txt",
    },
    {
        "repo_path": "measurement_pipeline/ruler_classifier/binary_classes.txt",
        "local_path": "../HerBioScan-Segmentation/weights/ruler_classifier/binary_classes.txt",
    },
    {
        "repo_path": "measurement_pipeline/binarizer/small_256_8__epoch-10.pt",
        "local_path": "../HerBioScan-Segmentation/weights/binarizer/small_256_8__epoch-10.pt",
    },
    {
        "repo_path": "measurement_pipeline/segmentation/model_final.pth",
        "local_path": "../HerBioScan-Segmentation/weights/segmentation/model_final.pth",
    },
    {
        "repo_path": "measurement_pipeline/segmentation/config.yaml",
        "local_path": "../HerBioScan-Segmentation/weights/segmentation/config.yaml",
    },
    {
        "repo_path": "measurement_pipeline/segmentation/metadata.json",
        "local_path": "../HerBioScan-Segmentation/weights/segmentation/metadata.json",
    },
    {
        "repo_path": "measurement_pipeline/samhq/sam_hq_vit_l.pth",
        "local_path": "../HerBioScan-Segmentation/weights/samhq/sam_hq_vit_l.pth",
    },
    {
        "repo_path": "measurement_pipeline/herbarium_rulers/clip/clip_image_features.h5",
        "local_path": "../HerBioScan-Segmentation/weights/herbarium_rulers/clip/clip_image_features.h5",
    },
    {
        "repo_path": "measurement_pipeline/herbarium_rulers/clip/open_clip_model.safetensors",
        "local_path": "../HerBioScan-Segmentation/weights/herbarium_rulers/clip/open_clip_model.safetensors",
    },
    {
        "repo_path": "measurement_pipeline/herbarium_rulers/lightglue/superpoint_v1.pth",
        "local_path": "../HerBioScan-Segmentation/weights/herbarium_rulers/lightglue/superpoint_v1.pth",
    },
    {
        "repo_path": "measurement_pipeline/herbarium_rulers/lightglue/superpoint_lightglue_v0-1_arxiv.pth",
        "local_path": "../HerBioScan-Segmentation/weights/herbarium_rulers/lightglue/superpoint_lightglue_v0-1_arxiv.pth",
    },
    {
        "repo_path": "measurement_pipeline/poly_regressor.joblib",
        "local_path": "../HerBioScan-Segmentation/weights/poly_regressor.joblib",
    },
    {
        "repo_path": "measurement_pipeline/rf_classifier.joblib",
        "local_path": "../HerBioScan-Segmentation/weights/rf_classifier.joblib",
    },
]

# Whole directories (too many files to list one by one). Fetched with snapshot_download;
# "present" means the local directory exists and is non-empty. Also HerbaScan-only,
# opt-in via --herbascan, same reasoning as HERBASCAN_MANIFEST above.
HERBASCAN_DIR_MANIFEST = [
    {
        # ~980 reference crops the HerbaScan ruler matcher compares against.
        "repo_dir": "measurement_pipeline/herbarium_rulers/ruler_crops_normalized",
        "local_dir": "../HerBioScan-Segmentation/weights/herbarium_rulers/ruler_crops_normalized",
    },
]

# Zip archives of data (not weights), fetched only with --images. The zip is
# extracted into local_dir; "present" means check_dir exists and is non-empty.
ZIP_MANIFEST = [
    {
        # Seeded sheet/field images (README_MASTER.md section 5). The zips already
        # contain herbarium-sheets/originals/ and field-photos/originals/.
        "group": "images",
        "repo_path": "herbarium-sheets.zip",
        "local_dir": "herbarium_digitisation/storage/app/public",
        "check_dir": "herbarium_digitisation/storage/app/public/herbarium-sheets/originals",
    },
    {
        "group": "images",
        "repo_path": "field-photos.zip",
        "local_dir": "herbarium_digitisation/storage/app/public",
        "check_dir": "herbarium_digitisation/storage/app/public/field-photos/originals",
    },
    {
        # Real digitisation-job images for RealDigitisationJobSeeder (output of
        # `php artisan digitisation:export-seed`). Entries are relative to
        # herbarium_digitisation/: uploads/<stored_path> (originals, read from the
        # local uploads root) and storage/app/public/digitisation/... (thumbnails,
        # corrected, artifacts -- pushed to S3 by the SEED_DATA flow's
        # storage:migrate-to-s3, before db:seed).
        "group": "digitisation-samples",
        "repo_path": "dataset30-seed.zip",
        "local_dir": "herbarium_digitisation",
        "check_dir": "herbarium_digitisation/storage/app/public/digitisation/thumbnails/dataset30_complex_layout_0f97e893_0223f922-8944-4e23-b72a-192393acb2be",
    },
    {
        # Images of the three "figure-" jobs in jobs.json (the paper figure's
        # Dipterocarpus sheets, ~2.5 GB; sources in figure-seed-ATTRIBUTION.txt on
        # the HF repo). Same layout as the zip above.
        "group": "digitisation-samples",
        "repo_path": "figure-seed.zip",
        "local_dir": "herbarium_digitisation",
        "check_dir": "herbarium_digitisation/storage/app/public/digitisation/thumbnails/figure_conf_3d483206-8790-48cd-93aa-49ece581face",
    },
    {
        # Sheet images FigureSpeciesSheetsSeeder links to (seeder_image_mapping.csv
        # lists them). Licences differ per image, some non-commercial: see the
        # attribution folder inside the zip. That folder is also the "present" check,
        # because herbarium-sheets/originals/ already exists after --images.
        "group": "figure-sheets",
        "repo_path": "herbarium-sheets-figure.zip",
        "local_dir": "herbarium_digitisation/storage/app/public",
        "check_dir": "herbarium_digitisation/storage/app/public/herbarium-sheets/figure-species-attribution",
    },
]

# Directories of data (not weights), fetched only with --sdm. Unlike ZIP_MANIFEST,
# these are plain directory trees on the HF repo (snapshot_download, not a zip to
# extract) -- "present" means local_dir exists and is non-empty.
DATA_DIR_MANIFEST = [
    {
        # SDM pipeline outputs (README.md "Species Distribution Models"), one folder
        # per species. Used to be a single outputs.zip -- that file no longer exists
        # on the HF repo (confirmed via the tree API 2026-10-28); it's now uploaded as
        # a real directory tree at this same repo_dir, same ~14.7GB/459 files as
        # before, just not zipped. Afterwards run `php artisan sdm:publish` to load it
        # into storage and the DB. local_dir is created automatically if missing
        # (sdm_pipeline/outputs is gitignored, so it won't exist on a fresh clone).
        "group": "sdm",
        "repo_dir": "sdm_pipeline/outputs",
        "local_dir": "sdm_pipeline/outputs",
    },
]

# Environmental predictor raster stack (sdm_pipeline/README.md), fetched only with
# --sdm alongside the outputs above. Produced once by stage 03
# (R/03_fetch_environmental_data.R) and then reused read-only by 03b/04/05,
# query_env_point.R (the /species-distribution map-click feature), and the web-export
# scripts -- regenerating it from scratch means re-running stage 03 against external
# data sources, so shipping the finished file is much faster for anyone who doesn't
# need to redo the environmental-data fetch itself.
SDM_DATA_MANIFEST = [
    {
        "repo_path": "sdm_pipeline/data/env/predictors_full.tif",
        "local_path": "sdm_pipeline/data/env/predictors_full.tif",
    },
]


# WFO plant list (README_MASTER.md 7.1b), fetched only with --wfo. Only the three TSVs
# `wfo:import` reads (plus metadata.json); reference.tsv and typematerial.tsv are skipped.
# Lands in storage/app, which is bind-mounted into the Laravel containers as
# /var/www/html/storage/app, so the admin page or `php artisan wfo:import
# storage/app/wfo_plantlist_2026-06` can read it from inside Docker.
WFO_MANIFEST = [
    {
        "repo_path": f"wfo_plantlist_2026-06/{name}",
        "local_path": f"herbarium_digitisation/storage/app/wfo_plantlist_2026-06/{name}",
    }
    for name in ("name.tsv", "taxon.tsv", "synonym.tsv", "metadata.json")
]


# Each fetch_* function returns one of "ok" / "missing" (--check-only only),
# "skip" (already present), "fetch" (newly downloaded) -- never raises for an
# expected "not present yet" case, only for a genuine error (network, 404, disk
# full, ...). main() is responsible for catching those and continuing.
#
# `progress` is just an "[i/N] " counter prefix so a long run (dozens of entries,
# some multi-GB) shows overall position at a glance -- per-file byte progress
# (percent, speed, ETA) comes for free from huggingface_hub's own tqdm bars below
# each line, as long as they aren't disabled (HF_HUB_DISABLE_PROGRESS_BARS unset).

def fetch_zip(entry: dict, check_only: bool, progress: str = "") -> str:
    check_dir = ROOT / entry["check_dir"]
    present = check_dir.is_dir() and any(check_dir.iterdir())

    if check_only:
        print(f"{progress}[{'OK' if present else 'MISSING'}] {entry['check_dir']}/ (from {entry['repo_path']})")
        return "ok" if present else "missing"

    if present:
        print(f"{progress}[skip] {entry['check_dir']}/ already present")
        return "skip"

    print(f"{progress}[fetch] {entry['repo_path']} -> {entry['local_dir']}/ (downloading, then extracting...)")
    downloaded = hf_hub_download(repo_id=HF_REPO_ID, filename=entry["repo_path"])
    print(f"{progress}[extract] {entry['repo_path']} -> {entry['local_dir']}/")
    with zipfile.ZipFile(downloaded) as z:
        z.extractall(ROOT / entry["local_dir"])
    return "fetch"


def fetch_dir(entry: dict, check_only: bool, progress: str = "") -> str:
    local_dir = ROOT / entry["local_dir"]
    present = local_dir.is_dir() and any(local_dir.iterdir())

    if check_only:
        print(f"{progress}[{'OK' if present else 'MISSING'}] {entry['local_dir']}/")
        return "ok" if present else "missing"

    if present:
        print(f"{progress}[skip] {entry['local_dir']}/ already present")
        return "skip"

    print(f"{progress}[fetch] {entry['repo_dir']}/ -> {entry['local_dir']}/ "
          f"(many files -- huggingface_hub will report each one below)")
    with tempfile.TemporaryDirectory() as tmp:
        snapshot_download(repo_id=HF_REPO_ID, allow_patterns=[f"{entry['repo_dir']}/*"], local_dir=tmp)
        shutil.copytree(Path(tmp) / entry["repo_dir"], local_dir, dirs_exist_ok=True)
    return "fetch"


def fetch(entry: dict, check_only: bool, progress: str = "") -> str:
    local_path = ROOT / entry["local_path"]

    if check_only:
        print(f"{progress}[{'OK' if local_path.exists() else 'MISSING'}] {entry['local_path']}")
        return "ok" if local_path.exists() else "missing"

    if local_path.exists():
        print(f"{progress}[skip] {entry['local_path']} already present")
        return "skip"

    print(f"{progress}[fetch] {entry['repo_path']} -> {entry['local_path']}")
    downloaded = hf_hub_download(repo_id=HF_REPO_ID, filename=entry["repo_path"])
    local_path.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(downloaded, local_path)
    return "fetch"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check-only", action="store_true", help="Report what's missing, download nothing.")
    parser.add_argument("--images", action="store_true", help="Also fetch the seeded sheet/field images (~2.1 GB).")
    parser.add_argument("--digitisation-samples", action="store_true", help="Also fetch the real digitisation-job images the seeder links to.")
    parser.add_argument("--figure-sheets", action="store_true", help="Also fetch the figure-species sheet images (~4.3 GB).")
    parser.add_argument("--sdm", action="store_true", help="Also fetch the SDM outputs (~13.6 GB zip).")
    parser.add_argument("--wfo", action="store_true", help="Also fetch the WFO plant list (~600 MB).")
    parser.add_argument("--herbascan", action="store_true", help="Also fetch the sibling HerbaScan repo's weights (~18 GB).")
    args = parser.parse_args()

    counts = {"ok": 0, "missing": 0, "skip": 0, "fetch": 0, "fail": 0}

    # Build the full job list up front (nothing is fetched yet) so the total count
    # is known before the first download starts, for an "[i/N]" progress prefix.
    jobs: list[tuple[str, object, dict]] = [(e["local_path"], fetch, e) for e in MANIFEST]

    # --herbascan group: a separate sibling repo, so unlike everything else here it
    # does NOT run on a plain `python fetch_models.py` -- only --check-only (to
    # report it) or --herbascan (to actually fetch it) trigger it.
    if args.check_only or args.herbascan:
        jobs += [(e["local_path"], fetch, e) for e in HERBASCAN_MANIFEST]
        jobs += [(e["local_dir"], fetch_dir, e) for e in HERBASCAN_DIR_MANIFEST]

    groups = {g for g, on in (("images", args.images), ("digitisation-samples", args.digitisation_samples),
                              ("figure-sheets", args.figure_sheets), ("sdm", args.sdm)) if on}
    # --check-only reports every zip/data-dir so a missing one is visible without the flag.
    jobs += [(e["check_dir"], fetch_zip, e) for e in ZIP_MANIFEST
             if args.check_only or e["group"] in groups]
    jobs += [(e["local_dir"], fetch_dir, e) for e in DATA_DIR_MANIFEST
             if args.check_only or e["group"] in groups]
    if args.check_only or args.sdm:
        jobs += [(e["local_path"], fetch, e) for e in SDM_DATA_MANIFEST]
    if args.check_only or args.wfo:
        jobs += [(e["local_path"], fetch, e) for e in WFO_MANIFEST]

    total = len(jobs)
    for i, (label, fn, entry) in enumerate(jobs, start=1):
        progress = f"[{i}/{total}] "
        try:
            status = fn(entry, args.check_only, progress)
        except Exception as exc:  # one bad entry must never stop the rest
            print(f"{progress}[FAIL] {label}: {exc}")
            counts["fail"] += 1
            continue
        counts[status] += 1

    if args.check_only:
        print(f"\nChecked: {counts['ok']} OK, {counts['missing']} MISSING, {counts['fail']} error(s)")
    else:
        print(
            f"\nDone: {counts['fetch']} fetched, {counts['skip']} already present, "
            f"{counts['fail']} failed"
        )
        if counts["fail"]:
            print("Some entries failed -- re-run the same command to retry just those "
                  "(already-fetched files are skipped).")
            sys.exit(1)


if __name__ == "__main__":
    main()
