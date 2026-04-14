# utils.py
import pandas as pd

def get_metadata_map(SPECIES_CSV,CLASS_METADATA_CSV):
    label_df = pd.read_csv(SPECIES_CSV)
    class_df = pd.read_csv(CLASS_METADATA_CSV)
    meta = pd.merge(label_df, class_df, left_on="class id", right_on="class_id")

    def get_freq_bin(count):
        if count <= 100: return "3. Less-seen (<=100)"
        if count <= 1000: return "2. Moderately-seen (<=1000)"
        return "1. Most-seen (>1000)"

    meta['Frequency_Bin'] = meta['total_images'].apply(get_freq_bin)
    return meta.set_index('train label').to_dict('index')