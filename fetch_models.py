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
"""
import argparse
import shutil
from pathlib import Path

from huggingface_hub import hf_hub_download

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
    # relative to this project root -- flattened, no more nested HerbaScan/HerbaScan).
    # Uploaded under the measurement_pipeline/ prefix on the same HF repo.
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
        "repo_path": "measurement_pipeline/segmentation/model_final.pth",
        "local_path": "../HerbaScan/weights/segmentation/model_final.pth",
    },
    {
        "repo_path": "measurement_pipeline/segmentation/config.yaml",
        "local_path": "../HerbaScan/weights/segmentation/config.yaml",
    },
]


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
    args = parser.parse_args()

    for entry in MANIFEST:
        fetch(entry, args.check_only)


if __name__ == "__main__":
    main()
