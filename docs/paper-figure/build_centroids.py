"""Writes herbarium_digitisation/database/data/centroids/countryref_centroids.json.

The list of country and first-level administrative (state / province) centroids behind the
"approximate coordinates" flag of herbarium sheets. It is the `countryref` table of the R package
CoordinateCleaner (Zizka et al. 2019, Methods in Ecology and Evolution 10:744-751), the table its
`cc_cen()` test uses to flag records that sit on a country or province centroid. Its province rows are
the Natural Earth admin-1 (states and provinces) label points, its country rows Natural Earth / GeoLocate
centroids. The file is pinned to a commit, so the list is reproducible:

    pip install pyreadr
    python docs/paper-figure/build_centroids.py

Output rows: [latitude, longitude, "country" | "province", iso3, name]. No other source is mixed in.
"""
import json
import urllib.request
from pathlib import Path

import pyreadr

COMMIT = '98273e9602df76110a335f35d93cd6b345c552c0'  # last commit that touched data/countryref.rda (2020-08-19)
URL = f'https://raw.githubusercontent.com/ropensci/CoordinateCleaner/{COMMIT}/data/countryref.rda'
OUT = Path(__file__).resolve().parents[2] / 'herbarium_digitisation' / 'database' / 'data' / 'centroids' / 'countryref_centroids.json'


def main():
    rda = OUT.parent / 'countryref.rda.tmp'
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(URL, timeout=120) as response:
        rda.write_bytes(response.read())
    frame = next(iter(pyreadr.read_r(str(rda)).values()))
    rda.unlink()

    points, seen = [], set()
    for lat, lon, kind, iso3, name in zip(frame['centroid.lat'], frame['centroid.lon'], frame['type'], frame['iso3'], frame['name']):
        if lon != lon or lat != lat:  # NaN
            continue
        key = (round(float(lat), 6), round(float(lon), 6), kind)
        if key in seen:
            continue
        seen.add(key)
        points.append([key[0], key[1], kind, iso3, name if isinstance(name, str) else ''])

    OUT.write_text(json.dumps({
        'source': 'CoordinateCleaner::countryref',
        'source_url': URL,
        'source_commit': COMMIT,
        'package_version': '3.0.1',
        'reference': 'Zizka A. et al. (2019) CoordinateCleaner: standardized cleaning of occurrence records from biological collection databases. Methods in Ecology and Evolution 10: 744-751',
        'columns': ['latitude', 'longitude', 'type', 'iso3', 'name'],
        'points': points,
    }, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{len(points)} centroids -> {OUT}')


if __name__ == '__main__':
    main()
