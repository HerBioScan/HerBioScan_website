// Parses the "lat, lng" decimal-degrees string CoordinatePicker writes back
// (e.g. "3.13900, 101.68690") - returns null for anything else, including
// legacy DMS-style OCR'd coordinate text ("6°10'N 100°20'E"), so an existing
// free-text value just doesn't show a pin rather than erroring.
//
// Deliberately kept in its own tiny, dependency-free module rather than
// alongside the CoordinatePicker component itself: this needs to be called
// synchronously while laying out the structured-fields form (to decide
// whether a pin should show), but the component import is lazy (it pulls in
// leaflet + the bundled world-atlas basemap data, ~450KB gzip) - splitting
// this out means that cost stays deferred until the map actually renders,
// instead of being forced eager just to read a field's current value.
export function parseDecimalCoordinates(
    value: string,
): { lat: number; lng: number } | null {
    const match = value
        .trim()
        .match(/^(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/);
    if (!match) return null;

    const lat = parseFloat(match[1]);
    const lng = parseFloat(match[2]);
    if (
        Number.isNaN(lat) ||
        Number.isNaN(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180
    ) {
        return null;
    }

    return { lat, lng };
}
