# populate_sample_images.py #
#
# Replaces herbarium_digitisation/public/sample/{class_id}/ (currently 997
# folders keyed by old PlantCLEF numeric class ids, none of which the GBIF
# model can ever predict again) with folders 0..63 keyed by the new GBIF
# class ids, each holding up to 3 herbarium-sheet images copied from a local
# training-image directory (one subfolder per species, spaces -> underscores).
#
# identification.tsx's getRefs(classId) builds
#   /sample/{classId}/1.jpg, /2.jpg, /3.jpg
# which Laravel serves directly as static files from public/sample/ - no
# route/controller involved. This script just needs to make those files exist.
#
# Usage:
#   python -m scripts.populate_sample_images

import os
import shutil

SPECIES_LABEL_CSV = "./data/species_label_gbif.csv"
SOURCE_ROOT = r"C:\Users\user\Downloads\gbif_images"
DEST_ROOT = os.path.join("..", "herbarium_digitisation", "public", "sample")
IMAGES_PER_SPECIES = 3
IMAGE_EXTS = (".jpg", ".jpeg", ".png")


def load_species():
    import csv

    with open(SPECIES_LABEL_CSV, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        return [(row["class id"], row["species"]) for row in reader]


def clear_dest_root():
    if os.path.isdir(DEST_ROOT):
        for entry in os.listdir(DEST_ROOT):
            path = os.path.join(DEST_ROOT, entry)
            if os.path.isdir(path):
                shutil.rmtree(path)
            else:
                os.remove(path)
        print(f"Cleared existing contents of {DEST_ROOT}")
    else:
        os.makedirs(DEST_ROOT, exist_ok=True)


def main():
    species = load_species()
    clear_dest_root()

    for class_id, name in species:
        folder_name = name.replace(" ", "_")
        src_dir = os.path.join(SOURCE_ROOT, folder_name, "herbarium_sheets")

        if not os.path.isdir(src_dir):
            print(f"WARNING: no herbarium_sheets folder for '{name}' ({src_dir})")
            continue

        files = sorted(
            f for f in os.listdir(src_dir) if f.lower().endswith(IMAGE_EXTS)
        )
        chosen = files[:IMAGES_PER_SPECIES]

        if not chosen:
            print(f"WARNING: no images found for '{name}' in {src_dir}")
            continue

        dest_dir = os.path.join(DEST_ROOT, str(class_id))
        os.makedirs(dest_dir, exist_ok=True)

        for i, fname in enumerate(chosen, start=1):
            shutil.copyfile(
                os.path.join(src_dir, fname), os.path.join(dest_dir, f"{i}.jpg")
            )

        print(f"Copied {len(chosen)} image(s) for class {class_id} ({name})")


if __name__ == "__main__":
    main()
