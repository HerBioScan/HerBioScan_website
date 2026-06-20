import csv
import json
import os
import re
import unicodedata
from collections import defaultdict
from datetime import datetime, timezone

# =====================================================
# CONFIGURATION
# =====================================================

DWC_FOLDER = "0068426-260226173443078"
OCCURRENCE_FILE = os.path.join(DWC_FOLDER, "occurrence.txt")
MULTIMEDIA_FILE = os.path.join(DWC_FOLDER, "multimedia.txt")

MAPPING_FOLDER = "code_mappings_output"
COUNTRY_MAPPING_FILE = os.path.join(MAPPING_FOLDER, "country_code_mapping.json")
INSTITUTION_MAPPING_FILE = os.path.join(MAPPING_FOLDER, "institution_code_mapping.json")
INSTITUTION_ADDRESS_FILE = os.path.join(MAPPING_FOLDER, "institution_address_mapping.json")
GID_COORD_FILE = os.path.join(MAPPING_FOLDER, "gid_coordinates.json")
NAME_COORD_FILE = os.path.join(MAPPING_FOLDER, "name_coordinates.json")

OUTPUT_FOLDER = "preserved_specimen_mock_data"
os.makedirs(OUTPUT_FOLDER, exist_ok=True)

MAX_RECORDS = None

# =====================================================
# LOGGING
# =====================================================

print("\n========== STARTING DWC CONVERSION ==========\n")

stats = {
    "total_records": 0,
    "skipped_no_species": 0,
    "skipped_unknown_institution": 0,
    "species_created": 0,
    "institutions_created": 0,
    "institutions_missing_address": 0,
    "coordinate_fallback_gid": 0,
    "coordinate_fallback_name": 0,
    "coordinate_fallback_locality": 0,
    "coordinate_fallback_country": 0
}

# =====================================================
# HELPERS
# =====================================================

def safe(row, field):
    return (row.get(field) or "").strip()

def first_non_empty(*values):
    for v in values:
        if v and str(v).strip():
            return str(v).strip()
    return None

def combine_unique(*values):
    cleaned = []
    for v in values:
        if v and v.strip() and v.strip() not in cleaned:
            cleaned.append(v.strip())
    return ", ".join(cleaned) if cleaned else None

def to_float(value):
    try:
        return float(value)
    except:
        return None

def normalize_text(value):
    if not value:
        return ""
    value = str(value).strip().lower()
    value = unicodedata.normalize("NFKD", value)
    value = "".join(ch for ch in value if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", value)

def parse_date(value):
    if not value:
        return None

    raw_value = value.strip()
    value = raw_value.replace("Z", "+00:00")

    try:
        dt = datetime.fromisoformat(value)
        return dt.strftime("%Y-%m-%d %H:%M:%S")
    except:
        pass

    match = re.search(r"(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2}:\d{2})", raw_value)
    if match:
        return f"{match.group(1)} {match.group(2)}"

    match = re.search(r"(\d{4}-\d{2}-\d{2})", raw_value)
    if match:
        return f"{match.group(1)} 00:00:00"

    return None

def parse_collection_date(row):
    year = safe(row, "year")
    month = safe(row, "month") or "1"
    day = safe(row, "day") or "1"

    if year:
        try:
            return f"{int(year):04d}-{int(month):02d}-{int(day):02d} 00:00:00"
        except:
            pass

    for field in ["eventDate", "verbatimEventDate", "modified", "lastInterpreted"]:
        parsed = parse_date(safe(row, field))
        if parsed:
            return parsed

    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")

def parse_modified_date(row):
    for field in ["modified", "lastInterpreted"]:
        parsed = parse_date(safe(row, field))
        if parsed:
            return parsed
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")

# =====================================================
# LOAD MAPPINGS
# =====================================================

with open(COUNTRY_MAPPING_FILE, encoding="utf-8") as f:
    COUNTRY_MAP = json.load(f)

with open(INSTITUTION_MAPPING_FILE, encoding="utf-8") as f:
    INSTITUTION_MAP = json.load(f)

if os.path.exists(INSTITUTION_ADDRESS_FILE):
    with open(INSTITUTION_ADDRESS_FILE, encoding="utf-8") as f:
        _address_map_raw = json.load(f)
    INSTITUTION_ADDRESS_MAP = {
        normalize_text(k): v for k, v in _address_map_raw.items()
    }
else:
    INSTITUTION_ADDRESS_MAP = {}

with open(GID_COORD_FILE, encoding="utf-8") as f:
    GID_COORDS = json.load(f)

with open(NAME_COORD_FILE, encoding="utf-8") as f:
    NAME_COORDS = json.load(f)

NAME_COORDS_NORMALIZED = {
    normalize_text(k): v for k, v in NAME_COORDS.items()
}

COUNTRY_NAME_ALIASES = {
    "viet nam": "vietnam",
    "lao people's democratic republic": "laos",
    "lao peoples democratic republic": "laos",
    "brunei darussalam": "brunei",
    "chinese taipei": "taiwan",
}

# Minimal manual country centroids when country name is valid but absent from name_coordinates.json.
COUNTRY_CENTROIDS = {
    "taiwan": {"lat": 23.6978, "lng": 120.9605},
    "pakistan": {"lat": 30.3753, "lng": 69.3451},
}

def country_to_coordinates(country_name):
    if not country_name:
        return None, None

    normalized = normalize_text(country_name)
    if not normalized:
        return None, None

    normalized = COUNTRY_NAME_ALIASES.get(normalized, normalized)

    if normalized in NAME_COORDS_NORMALIZED:
        coord = NAME_COORDS_NORMALIZED[normalized]
        return coord["lat"], coord["lng"]

    if normalized in COUNTRY_CENTROIDS:
        coord = COUNTRY_CENTROIDS[normalized]
        return coord["lat"], coord["lng"]

    return None, None

def locality_to_coordinates(*values):
    candidates = []
    for value in values:
        if not value:
            continue
        text = str(value).strip()
        if not text:
            continue

        candidates.append(text)

        # Split long free-text locality into manageable location tokens.
        parts = re.split(r"[,;|()\[\]/]+", text)
        for part in parts:
            part = part.strip()
            if part:
                candidates.append(part)

    seen = set()
    for candidate in candidates:
        normalized = normalize_text(candidate)
        if not normalized or normalized in seen:
            continue
        seen.add(normalized)

        if normalized in NAME_COORDS_NORMALIZED:
            coord = NAME_COORDS_NORMALIZED[normalized]
            return coord["lat"], coord["lng"]

    return None, None

# =====================================================
# LOAD MULTIMEDIA
# =====================================================

multimedia_map = defaultdict(list)

if os.path.exists(MULTIMEDIA_FILE):
    with open(MULTIMEDIA_FILE, encoding="utf-8") as f:
        reader = csv.DictReader(f, delimiter="\t")
        for row in reader:
            gbif_id = safe(row, "gbifID")
            media_type = safe(row, "type")
            media_format = safe(row, "format")
            identifier = first_non_empty(
                safe(row, "identifier"),
                safe(row, "references"),
                safe(row, "source")
            )

            if (
                gbif_id
                and identifier
                and media_type == "StillImage"
                and media_format.startswith("image/")
            ):
                multimedia_map[gbif_id].append(identifier)

def select_best_image(images):
    if not images:
        return None
    unique = list(set(images))
    def score(url):
        s = 0
        if url.startswith("https"): s += 3
        if "1600" in url or "full" in url: s += 3
        if "300" in url: s -= 2
        if "thumb" in url.lower(): s -= 3
        return s
    unique.sort(key=score, reverse=True)
    return unique[0]

# =====================================================
# PROCESS DATA
# =====================================================

plant_species_dict = {}
institutions_dict = {}
herbarium_sheets = []

species_counter = 1
institution_counter = 1
sheet_counter = 1

with open(OCCURRENCE_FILE, encoding="utf-8") as f:
    reader = csv.DictReader(f, delimiter="\t")

    for row in reader:

        stats["total_records"] += 1

        if MAX_RECORDS and sheet_counter > MAX_RECORDS:
            break

        gbif_id = safe(row, "gbifID")

        # =====================================================
        # IMPROVED SPECIES NORMALISATION
        # =====================================================

        scientific_name = first_non_empty(
            safe(row, "acceptedScientificName"),
            safe(row, "scientificName"),
            safe(row, "verbatimScientificName"),
            safe(row, "species"),
            safe(row, "specificEpithet")
        )
        specific_epithet = safe(row, "specificEpithet")

        # Keep previous behavior: exclude genus-only or underspecified records.
        if not scientific_name or not specific_epithet:
            stats["skipped_no_species"] += 1
            continue

        # =====================================================
        # STRICT INSTITUTION GROUPING
        # =====================================================

        institution_code = safe(row, "institutionCode")

        institution_name = INSTITUTION_MAP.get(
            institution_code,
            institution_code or "Unknown Institution"
        )

        if normalize_text(institution_name) == "unknown institution":
            stats["skipped_unknown_institution"] += 1
            continue

        institution_key = institution_name.lower().strip()

        # Institution address must come from curated institution metadata,
        # never from specimen-level occurrence locality/country fields.
        institution_address = INSTITUTION_ADDRESS_MAP.get(
            normalize_text(institution_name)
        )

        if institution_key not in institutions_dict:
            institutions_dict[institution_key] = {
                "institution_id": institution_counter,
                "institution_name": institution_name,
                "address": institution_address
            }

            stats["institutions_created"] += 1
            if not institution_address:
                stats["institutions_missing_address"] += 1
            institution_counter += 1

        institution_id = institutions_dict[institution_key]["institution_id"]

        # =====================================================
        # PLANT SPECIES
        # =====================================================

        if scientific_name not in plant_species_dict:

            sample_image = select_best_image(multimedia_map.get(gbif_id, []))

            plant_species_dict[scientific_name] = {
                "plant_id": species_counter,
                "scientific_name": scientific_name,
                "sample_image_path": sample_image
            }

            stats["species_created"] += 1
            species_counter += 1

        plant_id = plant_species_dict[scientific_name]["plant_id"]

        # =====================================================
        # COORDINATES WITH FALLBACK
        # =====================================================

        latitude = to_float(safe(row, "decimalLatitude"))
        longitude = to_float(safe(row, "decimalLongitude"))

        if latitude is None or longitude is None:

            for field in ["level3Gid", "level2Gid", "level1Gid"]:
                gid = safe(row, field)
                if gid and gid in GID_COORDS:
                    latitude = GID_COORDS[gid]["lat"]
                    longitude = GID_COORDS[gid]["lng"]
                    stats["coordinate_fallback_gid"] += 1
                    break

        if latitude is None or longitude is None:
            for field in ["level3Name", "level2Name", "level1Name", "level0Name"]:
                name = safe(row, field)
                if name and name in NAME_COORDS:
                    latitude = NAME_COORDS[name]["lat"]
                    longitude = NAME_COORDS[name]["lng"]
                    stats["coordinate_fallback_name"] += 1
                    break

        if latitude is None or longitude is None:
            locality_lat, locality_lng = locality_to_coordinates(
                safe(row, "locality"),
                safe(row, "verbatimLocality"),
                safe(row, "higherGeography"),
                safe(row, "municipality"),
                safe(row, "county"),
                safe(row, "stateProvince")
            )
            if locality_lat is not None and locality_lng is not None:
                latitude = locality_lat
                longitude = locality_lng
                stats["coordinate_fallback_locality"] += 1

        if latitude is None or longitude is None:
            country_name = first_non_empty(
                safe(row, "level0Name"),
                COUNTRY_MAP.get(safe(row, "countryCode")),
                safe(row, "publishingCountry")
            )
            country_lat, country_lng = country_to_coordinates(country_name)
            if country_lat is not None and country_lng is not None:
                latitude = country_lat
                longitude = country_lng
                stats["coordinate_fallback_country"] += 1

        # =====================================================
        # HERBARIUM SHEET
        # =====================================================

        herbarium_sheets.append({
            "sheet_id": sheet_counter,
            "family_name": safe(row, "family"),
            "scientific_name": scientific_name,
            "collector_name": first_non_empty(
                safe(row, "recordedBy"),
                safe(row, "identifiedBy")
            ),
            "locality": combine_unique(
                safe(row, "locality"),
                safe(row, "municipality"),
                safe(row, "county"),
                safe(row, "stateProvince"),
                safe(row, "verbatimLocality")
            ),
            "country": COUNTRY_MAP.get(safe(row, "countryCode")),
            "habitat": safe(row, "habitat"),
            "plant_description": combine_unique(
                safe(row, "fieldNotes"),
                safe(row, "occurrenceRemarks"),
                safe(row, "eventRemarks")
            ),
            "sheet_image_path": select_best_image(multimedia_map.get(gbif_id, [])),
            "latitude": latitude,
            "longitude": longitude,
            "plant_id": plant_id,
            "institution_id": institution_id,
            "collection_date": parse_collection_date(row),
            "modified_date": parse_modified_date(row)
        })

        sheet_counter += 1

# =====================================================
# SAVE FILES
# =====================================================

with open(os.path.join(OUTPUT_FOLDER, "plant_species.json"), "w", encoding="utf-8") as f:
    json.dump(list(plant_species_dict.values()), f, indent=4, ensure_ascii=False)

with open(os.path.join(OUTPUT_FOLDER, "institutions.json"), "w", encoding="utf-8") as f:
    json.dump(list(institutions_dict.values()), f, indent=4, ensure_ascii=False)

with open(os.path.join(OUTPUT_FOLDER, "herbarium_sheets.json"), "w", encoding="utf-8") as f:
    json.dump(herbarium_sheets, f, indent=4, ensure_ascii=False)

# =====================================================
# FINAL LOG OUTPUT
# =====================================================

print("\n========== CONVERSION SUMMARY ==========")
for k, v in stats.items():
    print(f"{k}: {v}")

print("\nPlant species:", len(plant_species_dict))
print("Institutions:", len(institutions_dict))
print("Herbarium sheets:", len(herbarium_sheets))
print("\n========== DONE ==========\n")