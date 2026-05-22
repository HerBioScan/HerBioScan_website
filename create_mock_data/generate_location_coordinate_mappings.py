import csv
import json
import os
import time
from collections import defaultdict
from collections import Counter
from urllib.error import URLError, HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from tqdm import tqdm

# =====================================================
# CONFIGURATION
# =====================================================

DWC_FOLDER = "0068426-260226173443078"
OCCURRENCE_FILE = os.path.join(DWC_FOLDER, "occurrence.txt")

OUTPUT_FOLDER = "code_mappings_output"
os.makedirs(OUTPUT_FOLDER, exist_ok=True)

GID_OUTPUT_FILE = os.path.join(OUTPUT_FOLDER, "gid_coordinates.json")
NAME_OUTPUT_FILE = os.path.join(OUTPUT_FOLDER, "name_coordinates.json")
GEOCODE_CACHE_FILE = os.path.join(OUTPUT_FOLDER, "name_geocode_cache.json")

NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
USER_AGENT = "create_mock_data_geocoder/1.0 (local-script)"
REQUEST_DELAY_SECONDS = 1.1


# =====================================================
# HELPERS
# =====================================================

def safe(row, field):
    return (row.get(field) or "").strip()


def to_float(value):
    try:
        return float(value)
    except:
        return None


def count_data_rows(file_path):
    with open(file_path, encoding="utf-8") as f:
        # Subtract one line for header.
        return max(sum(1 for _ in f) - 1, 0)


def compute_centroid(coord_list):
    """
    Compute average lat/lng for a list of coordinates.
    """
    if not coord_list:
        return None

    lat_sum = sum(c[0] for c in coord_list)
    lng_sum = sum(c[1] for c in coord_list)
    count = len(coord_list)

    return {
        "lat": round(lat_sum / count, 6),
        "lng": round(lng_sum / count, 6),
        "count": count
    }


def query_nominatim(query, cache):
    if query in cache:
        return cache[query]

    params = urlencode({
        "q": query,
        "format": "jsonv2",
        "limit": 1
    })
    url = f"{NOMINATIM_URL}?{params}"
    request = Request(url, headers={"User-Agent": USER_AGENT})

    try:
        with urlopen(request, timeout=20) as response:
            data = json.loads(response.read().decode("utf-8"))
            if data:
                result = {
                    "lat": round(float(data[0]["lat"]), 6),
                    "lng": round(float(data[0]["lon"]), 6)
                }
            else:
                result = None
    except (URLError, HTTPError, TimeoutError, ValueError):
        result = None

    cache[query] = result
    time.sleep(REQUEST_DELAY_SECONDS)
    return result


def geocode_name(name, country, cache):
    queries = []
    if country and country.lower() != name.lower():
        queries.append(f"{name}, {country}")
    queries.append(name)

    for query in queries:
        result = query_nominatim(query, cache)
        if result:
            return result, query

    return None, None


# =====================================================
# MAIN PROCESS
# =====================================================

gid_groups = defaultdict(list)
gid_name_context = defaultdict(Counter)
name_countries = defaultdict(Counter)

if os.path.exists(GEOCODE_CACHE_FILE):
    with open(GEOCODE_CACHE_FILE, encoding="utf-8") as f:
        geocode_cache = json.load(f)
else:
    geocode_cache = {}

print("Reading occurrence file...")

with open(OCCURRENCE_FILE, encoding="utf-8") as f:
    reader = csv.DictReader(f, delimiter="\t")

    for row in tqdm(reader, total=count_data_rows(OCCURRENCE_FILE), desc="Reading rows", unit="row"):

        country_name = safe(row, "level0Name")

        for field in ["level0Name", "level1Name", "level2Name", "level3Name"]:
            name = safe(row, field)
            if name:
                if country_name:
                    name_countries[name][country_name] += 1
                else:
                    name_countries[name][""] += 1

        lat = to_float(safe(row, "decimalLatitude"))
        lng = to_float(safe(row, "decimalLongitude"))

        if lat is None or lng is None:
            continue

        coord = (lat, lng)

        # ==========================
        # GID LEVELS
        # ==========================

        for gid_field, name_field in [
            ("level1Gid", "level1Name"),
            ("level2Gid", "level2Name"),
            ("level3Gid", "level3Name"),
        ]:
            gid = safe(row, gid_field)
            if gid:
                place_name = safe(row, name_field)
                gid_name_context[gid][(place_name, country_name)] += 1

                if lat is not None and lng is not None:
                    gid_groups[gid].append(coord)


print("Geocoding GIDs with name context...")

gid_coordinates = {}
for gid, context_counter in tqdm(gid_name_context.items(), desc="Geocoding GIDs", unit="gid"):
    top_name, top_country = context_counter.most_common(1)[0][0]

    geocoded = None
    matched_query = None
    if top_name:
        geocoded, matched_query = geocode_name(top_name, top_country, geocode_cache)

    if geocoded:
        gid_coordinates[gid] = {
            "lat": geocoded["lat"],
            "lng": geocoded["lng"],
            "count": len(gid_groups.get(gid, [])),
            "source": "nominatim",
            "query": matched_query,
            "name": top_name,
            "country": top_country
        }
        continue

    centroid = compute_centroid(gid_groups.get(gid, []))
    if centroid:
        centroid["source"] = "centroid_fallback"
        centroid["name"] = top_name
        centroid["country"] = top_country
        gid_coordinates[gid] = centroid

name_coordinates = {}
print("Geocoding names with Nominatim...")

for name, country_counter in tqdm(name_countries.items(), desc="Geocoding names", unit="name"):
    best_country = ""
    if country_counter:
        best_country = country_counter.most_common(1)[0][0]

    geocoded, matched_query = geocode_name(name, best_country, geocode_cache)
    if not geocoded:
        continue

    name_coordinates[name] = {
        "lat": geocoded["lat"],
        "lng": geocoded["lng"],
        "count": sum(country_counter.values()),
        "source": "nominatim",
        "query": matched_query
    }


# =====================================================
# SAVE FILES
# =====================================================

with open(GID_OUTPUT_FILE, "w", encoding="utf-8") as f:
    json.dump(gid_coordinates, f, indent=4, ensure_ascii=False)

with open(NAME_OUTPUT_FILE, "w", encoding="utf-8") as f:
    json.dump(name_coordinates, f, indent=4, ensure_ascii=False)

with open(GEOCODE_CACHE_FILE, "w", encoding="utf-8") as f:
    json.dump(geocode_cache, f, indent=2, ensure_ascii=False)

print("\nLocation coordinate mappings generated successfully.")
print(f"GID entries: {len(gid_coordinates)}")
print(f"Name entries: {len(name_coordinates)}")