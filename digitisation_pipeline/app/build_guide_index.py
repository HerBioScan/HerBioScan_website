"""
Rebuilds the categorization guide's Chroma index from the YAML files under
resources/categorization_guide/{rules,examples}/. Re-run this after adding
or editing guide content.

Usage:
    python build_guide_index.py
"""
from categorization_guide import CategorizationGuide, DEFAULT_GUIDE_DIR


def main():
    guide = CategorizationGuide()
    count = guide.index(DEFAULT_GUIDE_DIR)
    print(f"Indexed {count} guide entries from {DEFAULT_GUIDE_DIR}")
    print(f"Collection now has {guide.collection.count()} entries total.")


if __name__ == "__main__":
    main()
