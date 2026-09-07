# model.loader.py #

import os
import torch
import torch.nn as nn
import open_clip
import pandas as pd
from torchvision import models
from .utils import get_metadata_map

MODEL_PATH = "./models/bioclip2_latest.pth"
TEXT_FEATURES_PATH = "./models/class_text_features_gbif.pt"
# MODEL_NAME = "hf-hub:imageomics/bioclip-2"
WEIGHTS_PATH = "./models/open_clip_pytorch_model.bin"
SPECIES_CSV = "./data/species_label_gbif.csv"
CLASS_METADATA_CSV = "./data/class_statistics_gbif.csv"

STAGE_A_MODEL_PATH = "./models/stageA_valid_final_best.pth"
STAGE_A_THRESHOLD = float(os.environ.get("STAGE_A_THRESHOLD", "0.7"))

if torch.cuda.is_available():
    device = torch.device("cuda")
    print(f" GPU Detected: {torch.cuda.get_device_name(0)}")
else:
    device = torch.device("cpu")
    print(" GPU not detected or not compatible. Falling back to CPU.")


def load_bioclip_state_dict(path, device):
    """Unwrap a training-checkpoint dict (model_state_dict/state_dict) or a raw
    state dict, stripping common wrapper prefixes."""
    loaded = torch.load(path, map_location=device)

    if isinstance(loaded, dict):
        state_dict = loaded.get("model_state_dict") or loaded.get("state_dict") or loaded
    else:
        state_dict = loaded

    clean_sd = {}
    for k, v in state_dict.items():
        new_k = k
        for prefix in ("module.", "model.", "backbone."):
            if new_k.startswith(prefix):
                new_k = new_k[len(prefix):]
                break
        clean_sd[new_k] = v
    return clean_sd


def load_stage_a_model():
    """Load EfficientNet-B0 checkpoint for valid/invalid classification."""
    if not os.path.isfile(STAGE_A_MODEL_PATH):
        print(f"Stage A model not found at {STAGE_A_MODEL_PATH}. Stage A will be skipped.")
        return None

    try:
        loaded = torch.load(STAGE_A_MODEL_PATH, map_location=device)

        if not isinstance(loaded, dict):
            loaded.to(device).eval()
            print("Stage A model loaded successfully.")
            return loaded

        state_dict = loaded.get("model_state_dict") or loaded.get("state_dict") or loaded

        # Strip common checkpoint prefixes
        clean_sd = {}
        for k, v in state_dict.items():
            new_k = k
            for prefix in ("module.", "model.", "backbone."):
                if new_k.startswith(prefix):
                    new_k = new_k[len(prefix):]
                    break
            clean_sd[new_k] = v

        m = models.efficientnet_b0(weights=None)
        m.classifier[1] = nn.Linear(m.classifier[1].in_features, 2)

        try:
            m.load_state_dict(clean_sd, strict=True)
        except Exception:
            m.load_state_dict(clean_sd, strict=False)

        m.to(device).eval()
        print("Stage A model loaded successfully.")
        return m
    except Exception as e:
        print(f"Failed to load Stage A model: {e}")
        return None


def load_everything():

    species_df = pd.read_csv(SPECIES_CSV)
    unique_labels = sorted(species_df["train label"].unique())

    model, _, preprocess = open_clip.create_model_and_transforms(
        model_name="ViT-L-14",
        pretrained=WEIGHTS_PATH
    )
    state_dict = load_bioclip_state_dict(MODEL_PATH, device)
    try:
        model.load_state_dict(state_dict, strict=True)
    except Exception as e:
        print(f"Strict load failed ({e}); retrying with strict=False")
        model.load_state_dict(state_dict, strict=False)
    model = model.to(device)
    model.eval()

    data = torch.load(TEXT_FEATURES_PATH, map_location=device, weights_only=False)
    class_text_features = data["text_features"].to(device)

    meta_map = get_metadata_map(SPECIES_CSV, CLASS_METADATA_CSV)

    stage_a_model = load_stage_a_model()

    return model, preprocess, class_text_features, unique_labels, meta_map, stage_a_model