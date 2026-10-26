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
    python fetch_models.py --images       # also the seeded sheet/field images (~2.1 GB)
    python fetch_models.py --sdm          # also the SDM outputs (~13.6 GB zip, ~14.7 GB extracted)
    python fetch_models.py --wfo          # also the WFO plant list (~600 MB, species-name checks)

--images/--sdm/--wfo are opt-in: they are data, not weights, and --sdm is large. Each zip is
downloaded into the Hugging Face cache and then extracted, so budget about twice the
zip size in free disk while it runs.
"""
import argparse
import shutil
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

    # Mirrors the ai_service_identification entries above (same repo_path/local_path
    # convention). NOT YET uploaded as of this writing (confirmed via list_repo_files --
    # no colour_correction/ prefix exists on the HF repo yet) -- will 404 until it's
    # pushed there under this same path.
    {
        "repo_path": "colour_correction/weights/herbarium_region.pt",
        "local_path": "colour_correction/weights/herbarium_region.pt",
    },

    # qwen2.5:7b-instruct (ollama service) is NOT fetched here -- the ollama
    # container pulls its own Modelfile + Q4_K_M GGUF straight from the same HF
    # repo at boot (see docker/ollama/entrypoint.sh). Revisit later if we want
    # this script to be the one single place every weight comes through.

    # HerbaScan's own measurement pipeline (sibling repo, lives at ../HerbaScan
    # relative to this project root). Uploaded under the measurement_pipeline/ prefix
    # on the same HF repo. This is the full inference set (the same files as
    # HerbaScan's herbascan/io/model_manager.py weight sets); the training .pt
    # checkpoints next to the ONNX files and everything under archive/ are skipped.
    {
        "repo_path": "measurement_pipeline/acd/best.onnx",
        "local_path": "../HerbaScan/weights/acd/best.onnx",
    },
    {
        "repo_path": "measurement_pipeline/pcd/best.onnx",
        "local_path": "../HerbaScan/weights/pcd/best.onnx",
    },
    {
        "repo_path": "measurement_pipeline/pcd/LeafPriority.onnx",
        "local_path": "../HerbaScan/weights/pcd/LeafPriority.onnx",
    },
    {
        "repo_path": "measurement_pipeline/landmarks/best.onnx",
        "local_path": "../HerbaScan/weights/landmarks/best.onnx",
    },
    {
        "repo_path": "measurement_pipeline/ruler_classifier/ruler_classifier_38classes_v-1.pt",
        "local_path": "../HerbaScan/weights/ruler_classifier/ruler_classifier_38classes_v-1.pt",
    },
    {
        "repo_path": "measurement_pipeline/ruler_classifier/ruler_classes.txt",
        "local_path": "../HerbaScan/weights/ruler_classifier/ruler_classes.txt",
    },
    {
        "repo_path": "measurement_pipeline/ruler_classifier/binary_classes.txt",
        "local_path": "../HerbaScan/weights/ruler_classifier/binary_classes.txt",
    },
    {
        "repo_path": "measurement_pipeline/binarizer/small_256_8__epoch-10.pt",
        "local_path": "../HerbaScan/weights/binarizer/small_256_8__epoch-10.pt",
    },
    {
        "repo_path": "measurement_pipeline/segmentation/model_final.pth",
        "local_path": "../HerbaScan/weights/segmentation/model_final.pth",
    },
    {
        "repo_path": "measurement_pipeline/segmentation/config.yaml",
        "local_path": "../HerbaScan/weights/segmentation/config.yaml",
    },
    {
        "repo_path": "measurement_pipeline/segmentation/metadata.json",
        "local_path": "../HerbaScan/weights/segmentation/metadata.json",
    },
    {
        "repo_path": "measurement_pipeline/samhq/sam_hq_vit_l.pth",
        "local_path": "../HerbaScan/weights/samhq/sam_hq_vit_l.pth",
    },
    {
        "repo_path": "measurement_pipeline/herbarium_rulers/clip/clip_image_features.h5",
        "local_path": "../HerbaScan/weights/herbarium_rulers/clip/clip_image_features.h5",
    },
    {
        "repo_path": "measurement_pipeline/herbarium_rulers/clip/open_clip_model.safetensors",
        "local_path": "../HerbaScan/weights/herbarium_rulers/clip/open_clip_model.safetensors",
    },
    {
        "repo_path": "measurement_pipeline/herbarium_rulers/lightglue/superpoint_v1.pth",
        "local_path": "../HerbaScan/weights/herbarium_rulers/lightglue/superpoint_v1.pth",
    },
    {
        "repo_path": "measurement_pipeline/herbarium_rulers/lightglue/superpoint_lightglue_v0-1_arxiv.pth",
        "local_path": "../HerbaScan/weights/herbarium_rulers/lightglue/superpoint_lightglue_v0-1_arxiv.pth",
    },
    {
        "repo_path": "measurement_pipeline/poly_regressor.joblib",
        "local_path": "../HerbaScan/weights/poly_regressor.joblib",
    },
    {
        "repo_path": "measurement_pipeline/rf_classifier.joblib",
        "local_path": "../HerbaScan/weights/rf_classifier.joblib",
    },
]

# Whole directories (too many files to list one by one). Fetched with snapshot_download;
# "present" means the local directory exists and is non-empty.
DIR_MANIFEST = [
    {
        # ~980 reference crops the HerbaScan ruler matcher compares against.
        "repo_dir": "measurement_pipeline/herbarium_rulers/ruler_crops_normalized",
        "local_dir": "../HerbaScan/weights/herbarium_rulers/ruler_crops_normalized",
    },
]

# Zip archives of data (not weights), fetched only with --images / --sdm. The zip is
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
        # SDM pipeline outputs (README.md "Species Distribution Models"). The zip holds
        # one folder per species at its root, so it goes straight into outputs/.
        # Afterwards run `php artisan sdm:publish` to load it into storage and the DB.
        "group": "sdm",
        "repo_path": "outputs.zip",
        "local_dir": "sdm_pipeline/outputs",
        "check_dir": "sdm_pipeline/outputs",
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


def fetch_zip(entry: dict, check_only: bool) -> None:
    check_dir = ROOT / entry["check_dir"]
    present = check_dir.is_dir() and any(check_dir.iterdir())

    if check_only:
        print(f"[{'OK' if present else 'MISSING'}] {entry['check_dir']}/ (from {entry['repo_path']})")
        return

    if present:
        print(f"[skip] {entry['check_dir']}/ already present")
        return

    print(f"[fetch] {entry['repo_path']} -> {entry['local_dir']}/")
    downloaded = hf_hub_download(repo_id=HF_REPO_ID, filename=entry["repo_path"])
    with zipfile.ZipFile(downloaded) as z:
        z.extractall(ROOT / entry["local_dir"])


def fetch_dir(entry: dict, check_only: bool) -> None:
    local_dir = ROOT / entry["local_dir"]
    present = local_dir.is_dir() and any(local_dir.iterdir())

    if check_only:
        print(f"[{'OK' if present else 'MISSING'}] {entry['local_dir']}/")
        return

    if present:
        print(f"[skip] {entry['local_dir']}/ already present")
        return

    print(f"[fetch] {entry['repo_dir']}/ -> {entry['local_dir']}/")
    with tempfile.TemporaryDirectory() as tmp:
        snapshot_download(repo_id=HF_REPO_ID, allow_patterns=[f"{entry['repo_dir']}/*"], local_dir=tmp)
        shutil.copytree(Path(tmp) / entry["repo_dir"], local_dir, dirs_exist_ok=True)


def fetch(entry: dict, check_only: bool) -> None:
    local_path = ROOT / entry["local_path"]

    if check_only:
        print(f"[{'OK' if local_path.exists() else 'MISSING'}] {entry['local_path']}")
        return

    if local_path.exists():
        print(f"[skip] {entry['local_path']} already present")
        return

    print(f"[fetch] {entry['repo_path']} -> {entry['local_path']}")
    downloaded = hf_hub_download(repo_id=HF_REPO_ID, filename=entry["repo_path"])
    local_path.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(downloaded, local_path)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check-only", action="store_true", help="Report what's missing, download nothing.")
    parser.add_argument("--images", action="store_true", help="Also fetch the seeded sheet/field images (~2.1 GB).")
    parser.add_argument("--sdm", action="store_true", help="Also fetch the SDM outputs (~13.6 GB zip).")
    parser.add_argument("--wfo", action="store_true", help="Also fetch the WFO plant list (~600 MB).")
    args = parser.parse_args()

    for entry in MANIFEST:
        fetch(entry, args.check_only)
    for entry in DIR_MANIFEST:
        fetch_dir(entry, args.check_only)
    groups = {g for g, on in (("images", args.images), ("sdm", args.sdm)) if on}
    for entry in ZIP_MANIFEST:
        # --check-only reports every zip so a missing one is visible without the flag.
        if args.check_only or entry["group"] in groups:
            fetch_zip(entry, args.check_only)
    if args.check_only or args.wfo:
        for entry in WFO_MANIFEST:
            fetch(entry, args.check_only)


if __name__ == "__main__":
    main()
