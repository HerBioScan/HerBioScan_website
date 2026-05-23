import csv
import json
import os
import requests
import pycountry
from time import sleep
from tqdm import tqdm

# =========================================================
# CONFIG
# =========================================================

DWC_FOLDER = "0068426-260226173443078"
OCCURRENCE_FILE = os.path.join(DWC_FOLDER, "occurrence.txt")

OUTPUT_FOLDER = "code_mappings_output"
os.makedirs(OUTPUT_FOLDER, exist_ok=True)

COUNTRY_OUTPUT = os.path.join(OUTPUT_FOLDER, "country_code_mapping.json")
INSTITUTION_OUTPUT = os.path.join(OUTPUT_FOLDER, "institution_code_mapping.json")

GBIF_INSTITUTION_SEARCH_API = "https://api.gbif.org/v1/grscicoll/institution"
GBIF_COLLECTION_SEARCH_API = "https://api.gbif.org/v1/grscicoll/collection"

REQUEST_TIMEOUT = 10
REQUEST_DELAY = 0.2
GBIF_PAGE_LIMIT = 100

# Manual overrides for ambiguous institution codes where GBIF API search
# commonly resolves to unrelated entities with the same short code.
INSTITUTION_OVERRIDES = {
    "AU": "Aarhus University",
    "BISH": "Bernice Pauahi Bishop Museum",
    "GZU": "University of Graz",
    "H. Balslev": "Herbarium of the University of Aarhus",
    "JBRJ": "Jardim Botânico do Rio de Janeiro",
    "MeiseBG": "Meise Botanic Garden",
    "M-VascularPlants": "SNSB-Botanische Staatssammlung München",
    "MA": "Real Jardín Botánico (CSIC)",
    "MU": "W.S. Turrell Herbarium (MU)",
    "POM": "California Botanic Garden",
    "SCAU": "Chinese Academy of Sciences (CAS)",
    "UM": "Université de Montpellier",
    "USP-IB": "Universidade de São Paulo",
    "UNESP-FCA": "Universidade Estadual Paulista",
}

# =========================================================
# HELPERS
# =========================================================

def safe(row, field):
    return (row.get(field) or "").strip()


def save_json(path, data):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=4, ensure_ascii=False)


def fetch_paged_results(url, code):
    results = []
    offset = 0

    while True:
        response = requests.get(
            url,
            params={"code": code, "limit": GBIF_PAGE_LIMIT, "offset": offset},
            timeout=REQUEST_TIMEOUT
        )

        if response.status_code != 200:
            return []

        payload = response.json()
        batch = payload.get("results", [])

        if not batch:
            break

        results.extend(batch)

        if payload.get("endOfRecords", True):
            break

        offset += len(batch)
        sleep(REQUEST_DELAY)

    return results


def fetch_institution_candidates(code):
    return fetch_paged_results(GBIF_INSTITUTION_SEARCH_API, code)


def fetch_collection_candidates(code):
    return fetch_paged_results(GBIF_COLLECTION_SEARCH_API, code)


def has_alternative_code(inst, code):
    target = code.strip().lower()

    for alt in inst.get("alternativeCodes") or []:
        if isinstance(alt, dict):
            value = (alt.get("code") or alt.get("value") or "").strip()
        else:
            value = str(alt).strip()

        if value.lower() == target:
            return True

    return False


def choose_best_institution(code, candidates):
    target = code.strip().lower()
    scored = []

    for inst in candidates:
        inst_code = (inst.get("code") or "").strip()
        name = (inst.get("name") or inst.get("displayName") or "").strip()

        score = (
            1 if inst_code == code else 0,
            1 if inst_code.lower() == target else 0,
            1 if has_alternative_code(inst, code) else 0,
            1 if inst.get("active") else 0,
            int(inst.get("occurrenceCount") or 0),
            1 if name else 0,
        )

        scored.append((score, inst))

    if not scored:
        return None

    scored.sort(reverse=True, key=lambda item: item[0])
    return scored[0][1]


def choose_best_collection(code, candidates):
    target = code.strip().lower()
    scored = []

    for coll in candidates:
        coll_code = (coll.get("code") or "").strip()

        score = (
            1 if coll_code == code else 0,
            1 if coll_code.lower() == target else 0,
            1 if coll.get("active") else 0,
            int(coll.get("occurrenceCount") or 0),
            1 if coll.get("institutionKey") else 0,
        )

        scored.append((score, coll))

    if not scored:
        return None

    scored.sort(reverse=True, key=lambda item: item[0])
    return scored[0][1]


def fetch_institution_by_key(institution_key, cache):
    if not institution_key:
        return None

    if institution_key in cache:
        return cache[institution_key]

    response = requests.get(
        f"{GBIF_INSTITUTION_SEARCH_API}/{institution_key}",
        timeout=REQUEST_TIMEOUT
    )

    if response.status_code != 200:
        cache[institution_key] = None
        return None

    institution = response.json()
    cache[institution_key] = institution
    return institution


# =========================================================
# STEP 1 — SCAN UNIQUE VALUES
# =========================================================

print("Scanning occurrence.txt...")

country_codes = set()
institution_codes = set()

with open(OCCURRENCE_FILE, encoding="utf-8") as f:
    reader = csv.DictReader(f, delimiter="\t")

    for row in reader:
        country = safe(row, "countryCode")
        inst = safe(row, "institutionCode")

        if country:
            country_codes.add(country)

        if inst:
            institution_codes.add(inst)

print(f"Found {len(country_codes)} country codes")
print(f"Found {len(institution_codes)} institution codes")

# =========================================================
# STEP 2 — COUNTRY MAPPING (GBIF + ISO)
# =========================================================

print("\nBuilding country mapping...")

country_mapping = {}

for code in tqdm(sorted(country_codes), desc="Countries"):

    if code == "ZZ":
        country_mapping[code] = "unknown or invalid"
        continue

    if code == "TW":
        country_mapping[code] = "Chinese Taipei"
        continue

    country = pycountry.countries.get(alpha_2=code)
    country_mapping[code] = country.name if country else "unknown or invalid"

save_json(COUNTRY_OUTPUT, country_mapping)

print("Country mapping saved.")

# =========================================================
# STEP 3 — INSTITUTION MAPPING
# =========================================================

print("\nResolving institution full names from GBIF...")

institution_mapping = {}
institution_cache = {}
override_hits = 0
direct_hits = 0
collection_hits = 0
fallback_hits = 0

for code in tqdm(sorted(institution_codes), desc="Institutions"):

    if code in INSTITUTION_OVERRIDES:
        institution_mapping[code] = INSTITUTION_OVERRIDES[code]
        override_hits += 1
        continue

    try:
        results = fetch_institution_candidates(code)
        best = choose_best_institution(code, results)

        if best:
            full_name = (
                best.get("name") or
                best.get("displayName") or
                best.get("code")
            )

            institution_mapping[code] = full_name or code
            direct_hits += 1
            sleep(REQUEST_DELAY)
            continue

        collection_results = fetch_collection_candidates(code)
        best_collection = choose_best_collection(code, collection_results)

        if best_collection:
            institution_key = best_collection.get("institutionKey")
            institution = fetch_institution_by_key(institution_key, institution_cache)

            if institution:
                full_name = (
                    institution.get("name") or
                    institution.get("displayName") or
                    institution.get("code")
                )

                if full_name:
                    institution_mapping[code] = full_name
                    collection_hits += 1
                    sleep(REQUEST_DELAY)
                    continue

            collection_name = best_collection.get("name") or best_collection.get("code")
            if collection_name:
                institution_mapping[code] = collection_name
                collection_hits += 1
                sleep(REQUEST_DELAY)
                continue

        institution_mapping[code] = code
        fallback_hits += 1

    except requests.RequestException:
        institution_mapping[code] = code
        fallback_hits += 1

save_json(INSTITUTION_OUTPUT, institution_mapping)

print("Institution mapping saved.")
print(
    "Institution mapping stats: "
    f"overrides={override_hits}, "
    f"direct={direct_hits}, "
    f"collection_fallback={collection_hits}, "
    f"unresolved={fallback_hits}"
)

# =========================================================
# DONE
# =========================================================

print("\nDONE")
print("Country file:", COUNTRY_OUTPUT)
print("Institution file:", INSTITUTION_OUTPUT)