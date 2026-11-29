"""Downloads the sheet images of the paper figure to a folder outside the repository.

Each image is saved as <barcode>.jpg (the name figure:link-sheets matches on), so the folder can be
uploaded to the app as it is. A file that is already there with the right size is skipped, so the
script can be stopped and run again. Every download is checked: its size must equal both the size the
server announces and the size recorded in the sheet list (image_bytes), and it must be a complete JPEG.

    python docs/paper-figure/download_images.py                       # both lists, into ~/herbarium_figure_images
    python docs/paper-figure/download_images.py --out D:/figure_images
    python docs/paper-figure/download_images.py --csv docs/paper-figure/panel_B_sheets.csv

About 40 MB per image (1.3 GB for the 32 distinct sheets of Panels B and C).
Needs only the Python standard library.
"""
import argparse
import csv
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_LISTS = [ROOT / 'docs' / 'paper-figure' / 'panel_B_sheets.csv', ROOT / 'docs' / 'paper-figure' / 'panel_C_sheets.csv']
DEFAULT_OUT = Path.home() / 'herbarium_figure_images'
CHUNK = 1 << 20


def read_lists(paths):
    """barcode -> (url, expected size or None), each barcode once (Panel C repeats Panel B's sheets)."""
    sheets = {}
    for path in paths:
        with open(path, newline='', encoding='utf-8') as f:
            for row in csv.DictReader(f):
                expected = int(row['image_bytes']) if row.get('image_bytes') else None
                sheets.setdefault(row['barcode'], (row['image_url'], expected))
    return sheets


def is_complete_jpeg(path):
    with open(path, 'rb') as f:
        head = f.read(2)
        f.seek(-2, 2)
        tail = f.read(2)
    return head == b'\xff\xd8' and tail == b'\xff\xd9'


def fetch(url, dest, expected):
    """Downloads url to dest; returns an error message, or None when the file is there and verified."""
    part = dest.with_name(dest.name + '.part')
    request = urllib.request.Request(url, headers={'User-Agent': 'herbarium-figure-images/1.0'})
    with urllib.request.urlopen(request, timeout=120) as response, open(part, 'wb') as out:
        announced = int(response.headers.get('Content-Length') or 0) or None
        while chunk := response.read(CHUNK):
            out.write(chunk)
    size = part.stat().st_size
    if announced is not None and size != announced:
        return f'got {size} bytes, the server announced {announced}'
    if expected is not None and size != expected:
        return f'got {size} bytes, the sheet list says {expected}'
    if not is_complete_jpeg(part):
        return 'not a complete JPEG'
    part.replace(dest)
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--csv', nargs='+', type=Path, default=DEFAULT_LISTS, help='sheet list(s) (default: Panels B and C)')
    parser.add_argument('--out', type=Path, default=DEFAULT_OUT, help=f'folder for the images (default: {DEFAULT_OUT})')
    parser.add_argument('--retries', type=int, default=3)
    args = parser.parse_args()

    out = args.out.expanduser().resolve()
    if ROOT in out.parents or out == ROOT:
        sys.exit(f'{out} is inside the repository; pick a folder outside it with --out')
    out.mkdir(parents=True, exist_ok=True)

    sheets = read_lists(args.csv)
    done = skipped = 0
    failed = []
    for number, (barcode, (url, expected)) in enumerate(sorted(sheets.items()), 1):
        dest = out / f'{barcode}.jpg'
        label = f'[{number}/{len(sheets)}] {barcode}.jpg'
        if dest.exists() and (expected is None or dest.stat().st_size == expected) and is_complete_jpeg(dest):
            print(f'{label}: already there ({dest.stat().st_size / 1e6:.1f} MB)')
            skipped += 1
            continue
        error = 'no attempt made'
        for attempt in range(1, args.retries + 1):
            try:
                error = fetch(url, dest, expected)
            except Exception as exc:  # network trouble: try again
                error = str(exc)
            if error is None:
                break
            time.sleep(2 * attempt)
        if error is None:
            print(f'{label}: downloaded ({dest.stat().st_size / 1e6:.1f} MB)')
            done += 1
        else:
            print(f'{label}: FAILED - {error}', file=sys.stderr)
            failed.append(barcode)

    print(f'\n{done} downloaded, {skipped} already there, {len(failed)} failed -> {out}')
    if failed:
        print('failed: ' + ', '.join(failed), file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    main()
