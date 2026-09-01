"""
Filter a World Flora Online (WFO) Backbone data dump down to a single genus.

Usage:
    python filter_wfo_by_genus.py --input-dir "C:\\path\\to\\full\\WFO_Backbone" --genus Dipterocarpus

Expects name.tsv, taxon.tsv, synonym.tsv, reference.tsv, typematerial.tsv
in --input-dir (same schema as the trimmed samples).
"""

import argparse
from pathlib import Path

import pandas as pd


def load(input_dir: Path, table: str) -> pd.DataFrame:
    return pd.read_csv(
        input_dir / f"{table}.tsv",
        sep="\t",
        dtype=str,
        keep_default_na=False,
        na_values=[],
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-dir", type=Path, required=True, help="Folder containing the full WFO tsv files")
    parser.add_argument("--output-dir", type=Path, default=None, help="Where to write filtered tsv files")
    parser.add_argument("--genus", type=str, default="Dipterocarpus", help="Genus name to filter on")
    args = parser.parse_args()

    input_dir: Path = args.input_dir
    output_dir: Path = args.output_dir or (input_dir / f"filtered_{args.genus}")
    genus = args.genus

    output_dir.mkdir(parents=True, exist_ok=True)

    name_df = load(input_dir, "name")
    taxon_df = load(input_dir, "taxon")
    synonym_df = load(input_dir, "synonym")
    reference_df = load(input_dir, "reference")
    typematerial_df = load(input_dir, "typematerial")

    # 1. Names directly assigned to the target genus (covers species, subspecies, varieties, etc.)
    genus_names = name_df[name_df["genus"] == genus].copy()
    name_ids = set(genus_names["ID"])

    # 2. Accepted taxon records for those names
    genus_taxa = taxon_df[taxon_df["nameID"].isin(name_ids)].copy()
    taxon_ids = set(genus_taxa["ID"])

    # 3. Synonyms: either the synonym's own name is in the genus, or it points
    #    (via taxonID) to an accepted taxon we've already identified as the genus
    genus_synonyms = synonym_df[
        synonym_df["nameID"].isin(name_ids) | synonym_df["taxonID"].isin(taxon_ids)
    ].copy()

    # Pull in synonym name records whose genus field didn't match directly
    # (e.g. a basionym originally described under a different genus)
    extra_name_ids = set(genus_synonyms["nameID"]) - name_ids
    if extra_name_ids:
        extra_names = name_df[name_df["ID"].isin(extra_name_ids)]
        genus_names = pd.concat([genus_names, extra_names], ignore_index=True)
        name_ids |= extra_name_ids

    # 4. Type material for every relevant name (accepted + synonyms)
    genus_typematerial = typematerial_df[typematerial_df["nameID"].isin(name_ids)].copy()

    # 5. References cited by any of the rows collected above
    ref_ids = set()
    for df in (genus_names, genus_taxa, genus_synonyms):
        if "referenceID" in df.columns:
            ref_ids |= set(df["referenceID"]) - {""}
    genus_references = reference_df[reference_df["ID"].isin(ref_ids)].copy()

    genus_names.to_csv(output_dir / "name.tsv", sep="\t", index=False)
    genus_taxa.to_csv(output_dir / "taxon.tsv", sep="\t", index=False)
    genus_synonyms.to_csv(output_dir / "synonym.tsv", sep="\t", index=False)
    genus_typematerial.to_csv(output_dir / "typematerial.tsv", sep="\t", index=False)
    genus_references.to_csv(output_dir / "reference.tsv", sep="\t", index=False)

    print(f"Genus: {genus}")
    print(f"  names:         {len(genus_names)}")
    print(f"  taxa:          {len(genus_taxa)}")
    print(f"  synonyms:      {len(genus_synonyms)}")
    print(f"  type material: {len(genus_typematerial)}")
    print(f"  references:    {len(genus_references)}")
    print(f"Written to: {output_dir}")


if __name__ == "__main__":
    main()
