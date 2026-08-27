# generate_gbif_assets.py #
#
# One-off script to build the GBIF-scoped species assets that model_loader.py
# expects, mirroring the shape of the old PlantCLEF2021 files:
#
#   data/species_label_gbif.csv     <- train label,class id,species
#   data/class_statistics_gbif.csv  <- class_id,species_name,category,total_images,herbarium_images,field_images
#   models/class_text_features_gbif.pt <- {"text_features": tensor[N, D]}
#
# Class order is the row order of gbif_dataset.csv (0-based). That order MUST
# stay identical between species_label_gbif.csv and the text-feature tensor,
# since predictions are matched purely by index at inference time.
#
# Usage:
#   python -m scripts.generate_gbif_assets
#
# The text-feature step needs the new GBIF-trained model weights in
# models/bioclip2_latest.pth. If that file isn't present yet, this script
# still writes the two CSVs and skips the embedding step with a warning -
# rerun once the weights are in place.

import os
import sys

import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

GBIF_SOURCE_CSV = os.path.join(
    "..", "herbarium_digitisation", "database", "data", "gbif_dataset.csv"
)
SPECIES_LABEL_OUT = "./data/species_label_gbif.csv"
CLASS_STATS_OUT = "./data/class_statistics_gbif.csv"

GBIF_MODEL_PATH = "./models/bioclip2_latest.pth"
TEXT_FEATURES_OUT = "./models/class_text_features_gbif.pt"

def load_gbif_source(path):
    df = pd.read_csv(path)
    df.columns = [c.strip() for c in df.columns]
    df = df.rename(
        columns={
            "Unique Species": "species",
            "Category": "category",
            "Herabrium Image Count": "herbarium_images",
            "Field Images Count": "field_images",
        }
    )
    df["species"] = df["species"].str.strip()
    df = df.reset_index(drop=True)
    df.insert(0, "class_id", df.index)
    return df


def write_species_label_csv(df, out_path):
    out = pd.DataFrame(
        {
            "train label": df["class_id"],
            "class id": df["class_id"],
            "species": df["species"],
        }
    )
    out.to_csv(out_path, index=False)
    print(f"Wrote {out_path} ({len(out)} species)")


def write_class_statistics_csv(df, out_path):
    out = pd.DataFrame(
        {
            "class_id": df["class_id"],
            "species_name": df["species"],
            "category": df["category"],
            "total_images": df["herbarium_images"] + df["field_images"],
            "herbarium_images": df["herbarium_images"],
            "field_images": df["field_images"],
        }
    )
    out.to_csv(out_path, index=False)
    print(f"Wrote {out_path} ({len(out)} species)")


def write_class_text_features(species_names, out_path):
    if not os.path.isfile(GBIF_MODEL_PATH):
        print(
            f"Skipping text-feature generation: {GBIF_MODEL_PATH} not found. "
            "Drop the GBIF-trained checkpoint there and rerun this script."
        )
        return

    import torch
    import open_clip
    from app.inference import build_class_text_embeddings
    from app.model_loader import load_bioclip_state_dict

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    model, _, _ = open_clip.create_model_and_transforms(
        model_name='ViT-L-14'
    )
    state_dict = load_bioclip_state_dict(GBIF_MODEL_PATH, device)
    try:
        model.load_state_dict(state_dict, strict=True)
    except Exception as e:
        print(f"Strict load failed ({e}); retrying with strict=False")
        model.load_state_dict(state_dict, strict=False)
    model = model.to(device)
    model.eval()

    text_features = build_class_text_embeddings(model, species_names, device)
    torch.save({"text_features": text_features.cpu()}, out_path)
    print(f"Wrote {out_path} ({text_features.shape[0]} classes, dim={text_features.shape[1]})")


def main():
    df = load_gbif_source(GBIF_SOURCE_CSV)
    write_species_label_csv(df, SPECIES_LABEL_OUT)
    write_class_statistics_csv(df, CLASS_STATS_OUT)
    write_class_text_features(df["species"].tolist(), TEXT_FEATURES_OUT)


if __name__ == "__main__":
    main()
