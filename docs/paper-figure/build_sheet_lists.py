"""Builds the sheet lists of the paper figure (docs/paper-figure/panel_B_sheets.csv, panel_C_sheets.csv).

Panel B  D. oblongifolius, Peninsular Malaysia vs Sarawak
Panel C  D. oblongifolius (the Panel B sheets) vs D. confertus

Only Harvard (A) images are used: they are 50 megapixel scans with a ruler and colour chart, where the
other hosts serve about 2 MP. Cultivated or arboretum material is left out (judged from the locality,
habitat and remarks of both the mock-data row and the GBIF record), and so is a second sheet of the
same gathering (same collector and collection number, or same collector, date and locality).

Run from the repository root:
    python docs/paper-figure/build_sheet_lists.py [--cache gbif_cache.json]

It asks the public GBIF API about each candidate sheet (the GBIF occurrence id, collection number,
habitat and remarks are not in database/data/mock_data/herbarium_sheets.json) and HEADs its image for the
file size. The answers are kept in --cache, so a rerun needs no network. The region and approximate-
coordinate rules mirror app/Support/SheetLocation.php; tests/Unit/SheetLocationTest.php pins them.
"""
import argparse
import csv
import json
import re
import sys
import urllib.request
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'herbarium_digitisation' / 'database' / 'data'
MIN_SHARED = 8  # SheetLocation::MIN_SHARED
TOLERANCE = 0.5  # SheetLocation::TOLERANCE_DEGREES
CENTROIDS = [(p[0], p[1]) for p in json.loads((DATA / 'centroids' / 'countryref_centroids.json').read_text(encoding='utf-8'))['points']]

COUNTRY_CENTROIDS = {
    (3.995139, 102.06181), (4.533421, 114.528851), (0.111569, 113.319607), (13.039578, 101.700169),
    (7.68951, 125.236765), (19.25876, 95.926998), (7.877223, 80.639027), (15.974666, 107.863748),
    (12.547441, 105.132707), (31.291245, 79.08375), (1.345266, 103.823853),
}
TEXT_REGIONS = {
    'Malaysia': {
        'Sabah': r'\bSabah\b|North Borneo|Sandakan|Tawau|Sipitang|Beaufort|Tenom|Kinabalu|Sepilok|Kinabatangan|Lahad Datu|Keningau',
        'Sarawak': r'\bSarawak\b|Kuching|Bintulu|\bMiri\b|\bKapit\b|Limbang|Lundu|Belaga|\bBaram\b',
        'Peninsular Malaysia': r'Pahang|Selangor|Kelantan|Johor|Perak|Tre?ngganu|Kedah|Negeri Sembilan|Malacca|Melaka|Penang|Pulau Pinang|Perlis|Semenanjung|Malay Peninsula|Kepong|Kuala Lumpur|Kuantan|Seremban|Ipoh|Taman Negara|Cameron Highlands',
    },
    'Indonesia': {
        'Kalimantan': r'Kalimantan|\bBorneo\b|Ko?etai|Kutai|Berau|Kapuas|Sambas|Ketapang',
        'Sumatra': r'Sumatra|Sumatera|Aceh|Atjeh|\bRiau\b|Jambi|Palembang|\bBang?ka\b|Lampung|Bengkulu|Simaloer',
        'Java': r'\bJava\b|\bJawa\b|Bogor|Buitenzorg',
    },
}
# not a place a wild tree grows: a garden, an arboretum, a planting, a nursery, the Kepong research station
CULTIVATED = re.compile(r'arboret|garden|\bcult\b|\bcult\.|cultivat|\bplanted\b|plantation|nursery|hortus|\bhort\b|botanic|Kepong|\bFRI\b|Forest Research Institute|Semengoh|Semenggoh|\bU\. ?Malaya|Universit|campus', re.I)
# a place that cannot be told from the label: no use as a natural locality
UNREADABLE = re.compile(r'illegible', re.I)
# what GBIF's stateProvince says, as one of our regions
GBIF_STATES = {'Sabah': 'Sabah', 'Sarawak': 'Sarawak', **{state: 'Peninsular Malaysia' for state in (
    'Pahang', 'Selangor', 'Kelantan', 'Johor', 'Johore', 'Perak', 'Terengganu', 'Trengganu', 'Kedah', 'Negeri Sembilan', 'Melaka', 'Malacca',
    'Pulau Pinang', 'Penang', 'Perlis', 'Kuala Lumpur')}}


def region(country, lat, lon, locality):
    country = (country or '').strip()
    if country == 'Unknown or Invalid':
        return None
    if country == '':  # OCR often leaves the country empty; the Malaysian state names stand on their own
        named = [name for name, pattern in TEXT_REGIONS['Malaysia'].items() if re.search(pattern, locality or '', re.I)]
        return named[0] if len(named) == 1 else None
    if country == 'Brunei Darussalam':
        return 'Brunei'
    texts = TEXT_REGIONS.get(country)
    if texts is None:
        return country
    named = [name for name, pattern in texts.items() if re.search(pattern, locality or '', re.I)]
    if len(named) == 1:
        return named[0]
    if lat is None or lon is None or (round(lat, 6), round(lon, 6)) in COUNTRY_CENTROIDS:
        return None
    if country == 'Malaysia':
        if lon < 105:
            return 'Peninsular Malaysia'
        return 'Sabah' if lon >= 115.6 or (lon >= 115.0 and lat > 4.9) else 'Sarawak'
    if 108 <= lon < 119 and -4.5 < lat < 7.5:
        return 'Kalimantan'
    if lon <= 106.5 and -6.5 < lat < 6:
        return 'Sumatra'
    if 105 <= lon <= 115 and lat < -5.5:
        return 'Java'
    return 'Indonesia'


def is_approximate(lat, lon, shared):
    """Shared by MIN_SHARED or more sheets and within TOLERANCE degrees of a country or state/province centroid
    (CoordinateCleaner countryref), as SheetLocation::centroidKeys and isApproximate."""
    return (lat is not None and lon is not None and shared[(lat, lon)] >= MIN_SHARED
            and any(abs(c[0] - lat) <= TOLERANCE and abs(c[1] - lon) <= TOLERANCE for c in CENTROIDS))


def http(url, headers=None, method='GET', timeout=40):
    request = urllib.request.Request(url, method=method, headers={'User-Agent': 'herbarium-figure-lists/1.0', **(headers or {})})
    return urllib.request.urlopen(request, timeout=timeout)


def gbif_record(sheet, cache):
    """The GBIF occurrence behind a Harvard sheet: found by the barcode in its image URL."""
    url = sheet['sheet_image_path']
    if url in cache and 'gbif' in cache[url]:
        return cache[url]['gbif']
    barcode = re.search(r'/(\d+)\.jpg$', url).group(1)
    hits = json.load(http(f'https://api.gbif.org/v1/occurrence/search?mediaType=StillImage&limit=20&q={barcode}'))['results']
    record = next((hit for hit in hits if any(m.get('identifier') == url for m in hit.get('media', []))), None)
    cache.setdefault(url, {})['gbif'] = record
    return record


def image_bytes(url, cache):
    entry = cache.setdefault(url, {})
    if 'bytes' not in entry:
        try:
            with http(url, {'Range': 'bytes=0-0'}) as response:
                entry['bytes'] = int(response.headers['Content-Range'].split('/')[-1])
        except Exception as error:  # an unreachable image is not usable
            entry['bytes'] = None
            entry['error'] = str(error)[:80]
    return entry['bytes']


def seeded_db_ids(sheets, species):
    """sheet_id -> herbarium_sheets.sheet_id in a database seeded by HerbariumSheetsSeeder (SelectsQualityRecords)."""
    eligible = []
    for s in sheets:
        if not s['collection_date'] or not s['modified_date'] or s['collection_date'] == s['modified_date']:
            continue
        if any(not s[f] for f in ('family_name', 'scientific_name', 'identified_as', 'locality', 'sheet_image_path')):
            continue
        score = sum(1 for f in ('country', 'collector_name', 'habitat', 'plant_description', 'latitude', 'longitude') if s[f])
        eligible.append((score, s))
    eligible.sort(key=lambda e: (-e[0], e[1]['sheet_id']))
    best = {}
    for _, s in eligible:
        best.setdefault(s['plant_id'], s)
    chosen = {}
    for plant in (p['plant_id'] for p in species):
        if plant in best:
            chosen[best[plant]['sheet_id']] = best[plant]
    for _, s in eligible:
        if len(chosen) >= 500:
            break
        chosen.setdefault(s['sheet_id'], s)
    return {sheet_id: i + 1 for i, sheet_id in enumerate(sorted(chosen)[:500])}


def norm(text):
    return re.sub(r'[^a-z0-9]+', ' ', (text or '').lower()).strip()


def flag_same_tree(rows):
    """Marks sheets that may come from the same tree: the same collector and collection number, the same
    collector in the same place in the same year, or a GBIF remark that says so. Nothing is removed."""
    groups = {}
    for row in rows:
        g = row['_gbif']
        by = norm(g.get('recordedBy') or row['collector'])
        if g.get('recordNumber'):
            groups.setdefault(('number', by, norm(g['recordNumber'])), []).append(row)
        groups.setdefault(('site', by, row['year'], norm(row['locality'])[:30]), []).append(row)
    for key, members in groups.items():
        if len(members) > 1:
            kind = 'same collection number' if key[0] == 'number' else 'same collector, place and year'
            for row in members:
                others = ', '.join(m['barcode'] for m in members if m is not row)
                row['notes'] = '; '.join(filter(None, [row['notes'], f'{kind} as {others}']))
    for row in rows:
        remark = ' '.join(str(row['_gbif'].get(k) or '') for k in ('occurrenceRemarks', 'fieldNotes'))
        if re.search(r'same (tree|collection)|duplicate of|tree no', remark, re.I):
            row['notes'] = '; '.join(filter(None, [row['notes'], 'GBIF remark: ' + remark.strip()[:80]]))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache', default='gbif_cache.json', help='file keeping the GBIF and image answers (default: ./gbif_cache.json)')
    parser.add_argument('--out', default=str(ROOT / 'docs' / 'paper-figure'))
    args = parser.parse_args()

    cache_path = Path(args.cache)
    cache = json.loads(cache_path.read_text(encoding='utf-8')) if cache_path.exists() else {}

    sheets = json.loads((DATA / 'mock_data' / 'herbarium_sheets.json').read_text(encoding='utf-8'))
    species = json.loads((DATA / 'mock_data' / 'plant_species.json').read_text(encoding='utf-8'))
    shared = Counter((s['latitude'], s['longitude']) for s in sheets if s['latitude'] is not None)
    db_ids = seeded_db_ids(sheets, species)

    def candidates(name, wanted_region):
        out, dropped = [], []
        for s in sheets:
            if s['scientific_name'] != name or not s['sheet_image_path'] or 'huhspecimenimages' not in s['sheet_image_path']:
                continue
            s_region = region(s['country'], s['latitude'], s['longitude'], s['locality'])
            if s_region not in (wanted_region, None):
                continue
            gbif = gbif_record(s, cache)
            if gbif is None:
                if s_region is not None:
                    dropped.append((s, 'no GBIF record found for the image'))
                continue
            state_region = GBIF_STATES.get(gbif.get('stateProvince'))
            if s_region is None and state_region != wanted_region:
                continue  # the row names no region and GBIF's state is not this one
            if s_region is not None and state_region not in (None, wanted_region):
                dropped.append((s, f'GBIF says {gbif.get("stateProvince")}, the locality says {s_region}'))
                continue
            if UNREADABLE.search(s['locality'] or ''):
                dropped.append((s, 'locality unreadable'))
                continue
            blob = ' | '.join(str(gbif.get(k) or '') for k in ('locality', 'verbatimLocality', 'habitat', 'occurrenceRemarks', 'fieldNotes', 'establishmentMeans', 'stateProvince')) + ' | ' + (s['locality'] or '') + ' | ' + (s['habitat'] or '')
            if CULTIVATED.search(blob):
                dropped.append((s, 'cultivated / arboretum: ' + CULTIVATED.search(blob).group(0)))
                continue
            if not image_bytes(s['sheet_image_path'], cache):
                dropped.append((s, 'image not reachable'))
                continue
            out.append((s, gbif))
        cache_path.write_text(json.dumps(cache), encoding='utf-8')
        return out, dropped

    def pick(pool, n):
        """First n sheets, one per gathering; the rest are the flagged duplicates."""
        pool = sorted(pool, key=lambda p: (shared[(p[0]['latitude'], p[0]['longitude'])] >= MIN_SHARED, p[0]['locality'] or '', p[0]['sheet_id']))
        chosen, duplicates, seen_number, seen_gathering = [], [], {}, {}
        for s, g in pool:
            by = norm(g.get('recordedBy') or s['collector_name'])
            number = norm(g.get('recordNumber'))
            gathering = (by, g.get('eventDate') or s['collection_date'], norm(g.get('locality') or s['locality'])[:30])
            twin = seen_number.get((by, number)) if number else None
            twin = twin or seen_gathering.get(gathering)
            if twin is not None:
                duplicates.append((s, g, twin))
                continue
            if number:
                seen_number[(by, number)] = s
            seen_gathering[gathering] = s
            chosen.append((s, g))
        return chosen[:n], duplicates, chosen[n:]

    rows_b, rows_c, report = [], [], []
    plan = [('B', 'Dipterocarpus oblongifolius', 'Peninsular Malaysia', 12), ('B', 'Dipterocarpus oblongifolius', 'Sarawak', 12),
            # D. confertus has no Harvard sheet from Peninsular Malaysia, so the Borneo states have to carry it
            ('C', 'Dipterocarpus confertus', 'Sarawak', 4), ('C', 'Dipterocarpus confertus', 'Kalimantan', 1), ('C', 'Dipterocarpus confertus', 'Sabah', 7)]
    for panel, name, wanted_region, n in plan:
        pool, dropped = candidates(name, wanted_region)
        chosen, duplicates, spare = pick(pool, n)
        report.append((name, wanted_region, len(pool) + len(dropped), len(dropped), len(duplicates), len(chosen)))
        for s, why in dropped:
            print(f'  excluded {s["sheet_id"]} ({name}, {wanted_region}): {why} - {s["locality"][:60]}', file=sys.stderr)
        for s, g, twin in duplicates:
            print(f'  same gathering {s["sheet_id"]} as {twin["sheet_id"]} ({name}, {wanted_region}): {g.get("recordedBy")} {g.get("recordNumber")}', file=sys.stderr)
        for s, g in chosen:
            row = {
                'barcode': re.search(r'/(\d+)\.jpg$', s['sheet_image_path']).group(1),
                'gbif_id': g['gbifID'], 'species': name, 'country': s['country'], 'region': wanted_region,
                'locality': s['locality'], 'year': (s['collection_date'] or '')[:4], 'collector': s['collector_name'],
                'image_url': s['sheet_image_path'], 'json_id': s['sheet_id'], 'db_id': db_ids.get(s['sheet_id'], ''),
                'latitude': s['latitude'], 'longitude': s['longitude'],
                'coordinates_approximate': int(is_approximate(s['latitude'], s['longitude'], shared)),
                'image_bytes': cache[s['sheet_image_path']]['bytes'],
                'gbif_record_number': g.get('recordNumber') or '',
                'notes': '',
                '_gbif': g,
            }
            (rows_b if panel == 'B' else rows_c).append(row)
    # Panel C compares the Panel B oblongifolius sheets with the confertus ones
    rows_c = [dict(r, notes='Panel B sheet, reused') for r in rows_b] + rows_c
    flag_same_tree(rows_b + rows_c[len(rows_b):])
    for rows in (rows_b, rows_c):
        for row in rows:
            row.pop('_gbif', None)
    flags = {r['barcode']: r['notes'] for r in rows_b + rows_c if r['notes'] and r['notes'] != 'Panel B sheet, reused'}
    for row in rows_c[:len(rows_b)]:  # the reused Panel B rows carry the same flags
        row['notes'] = '; '.join(filter(None, ['Panel B sheet, reused', flags.get(row['barcode'])]))

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    for name, rows in (('panel_B_sheets.csv', rows_b), ('panel_C_sheets.csv', rows_c)):
        with (out / name).open('w', newline='', encoding='utf-8') as f:
            writer = csv.DictWriter(f, fieldnames=list(rows[0]))
            writer.writeheader()
            writer.writerows(rows)
        print(f'{out / name}: {len(rows)} sheets')
    for line in report:
        print('  pool %-28s %-20s candidates %3d  excluded %3d  duplicate gatherings %2d  listed %2d' % line)


if __name__ == '__main__':
    main()
