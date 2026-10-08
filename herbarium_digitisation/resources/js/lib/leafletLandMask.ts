import L from 'leaflet';
import { feature } from 'topojson-client';
import worldLand from 'world-atlas/land-50m.json';

// Shared world-atlas land outline -- same data speciesdistribution.tsx's
// LocalBasemap renders as the vector coastline, imported here so the raster
// mask and the visible basemap are always drawing from the exact same
// shape, not two independently-loaded copies that could drift apart.
export const landGeoJSON = feature(
    worldLand as any,
    (worldLand as any).objects.land,
) as any;

type Ring = [number, number][]; // [lng, lat] pairs
type BBox = [number, number, number, number]; // [minLng, minLat, maxLng, maxLat]

interface RingEntry {
    ring: Ring;
    bbox: BBox;
}

function ringBBox(ring: Ring): BBox {
    let minLng = Infinity;
    let minLat = Infinity;
    let maxLng = -Infinity;
    let maxLat = -Infinity;
    for (const [lng, lat] of ring) {
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
    }
    return [minLng, minLat, maxLng, maxLat];
}

// Flattened once at module load: every ring from every land polygon, each
// with its own precomputed bounding box so per-tile masking only has to
// test rings that can possibly intersect that tile, instead of walking the
// entire world coastline for every tile.
const allRings: RingEntry[] = (() => {
    const entries: RingEntry[] = [];
    const features =
        landGeoJSON.type === 'FeatureCollection'
            ? landGeoJSON.features
            : [landGeoJSON];
    for (const f of features) {
        const geom = f?.geometry;
        if (!geom) continue;
        const polys: Ring[][] =
            geom.type === 'Polygon'
                ? [geom.coordinates]
                : geom.type === 'MultiPolygon'
                  ? geom.coordinates
                  : [];
        for (const poly of polys) {
            for (const ring of poly) {
                entries.push({ ring, bbox: ringBBox(ring) });
            }
        }
    }
    return entries;
})();

function bboxesIntersect(a: BBox, b: BBox): boolean {
    return !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
}

const TILE_SIZE = 256;

// Masks one already-drawn raster tile canvas down to the land shape, using
// native Canvas2D geometry (fill + destination-in) rather than a CSS
// clip-path -- clip-path rasterizes to a fixed-resolution mask texture that
// visibly staircases once the clipped element spans many screen pixels at
// deep zoom. A single raster tile is always small (256x256), so a vector
// fill against it is pixel-precise at any zoom level.
function maskTile(
    tile: HTMLCanvasElement,
    coords: { x: number; y: number; z: number },
    map: L.Map,
) {
    const ctx = tile.getContext('2d');
    if (!ctx) return;

    const zoom = coords.z;

    // georaster-layer-for-leaflet doesn't draw a full TILE_SIZE canvas per
    // grid cell -- it crops the canvas down to just the part that overlaps
    // the raster's own extent/pixel grid, and shifts that smaller canvas
    // into place with CSS margin-left/margin-top (see its _tileOnLoad /
    // _tileOnDraw, which set tile.width/height to the "inner tile" size and
    // tile.style.marginLeft/marginTop separately). So this tile's true
    // world-pixel origin is the grid cell's origin *plus* that margin, and
    // its true size is its own (possibly cropped) width/height -- not a
    // fixed 256x256 square at the grid origin. Using the wrong origin here
    // silently mislocates the mask polygon within the canvas, which is
    // invisible at low zoom (margin sub-pixel) but grows into a visible
    // offset at deep zoom (margin covers many screen pixels there).
    const marginLeft = parseFloat(tile.style.marginLeft) || 0;
    const marginTop = parseFloat(tile.style.marginTop) || 0;
    const originX = coords.x * TILE_SIZE + marginLeft;
    const originY = coords.y * TILE_SIZE + marginTop;
    const width = tile.width;
    const height = tile.height;

    // This tile's own geographic bounds, used to filter which coastline
    // rings can possibly matter here. map.project/unproject give *world*
    // pixel coordinates at a given zoom, independent of the map's current
    // pan position -- unlike latLngToLayerPoint, which is relative to the
    // current view and wouldn't match these absolute tile-grid coordinates.
    const nw = map.unproject([originX, originY], zoom);
    const se = map.unproject([originX + width, originY + height], zoom);
    const tileBBox: BBox = [nw.lng, se.lat, se.lng, nw.lat];

    ctx.save();
    ctx.beginPath();
    let any = false;
    for (const { ring, bbox } of allRings) {
        if (!bboxesIntersect(bbox, tileBBox)) continue;
        any = true;
        ring.forEach(([lng, lat], i) => {
            const p = map.project([lat, lng], zoom);
            const x = p.x - originX;
            const y = p.y - originY;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        ctx.closePath();
    }

    if (any) {
        ctx.globalCompositeOperation = 'destination-in';
        ctx.fill();
    } else {
        // No land anywhere near this tile -- it's entirely open ocean.
        ctx.clearRect(0, 0, tile.width, tile.height);
    }
    ctx.restore();
}

// Attaches the per-tile land mask to a GeoRasterLayer (or any other
// L.GridLayer-based raster layer). Safe to call once right after
// layer.addTo(map); each tile is masked as it finishes loading, and newly
// loaded tiles (on pan/zoom, or a fresh layer swapped in for a different
// species/scenario) are masked the same way automatically.
export function attachLandMask(layer: L.GridLayer, map: L.Map) {
    layer.on('tileload', (e: L.TileEvent) => {
        const tile = e.tile as unknown as HTMLElement;
        if (tile instanceof HTMLCanvasElement) {
            maskTile(tile, e.coords, map);
        }
    });
}
