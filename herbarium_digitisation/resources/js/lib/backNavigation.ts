// Detail pages (specimen, species) are reachable from several places, so their
// back link returns to wherever the user came from. The origin travels in a
// `from` query parameter (a same-site path + query, so the page and filters
// they were on are restored). With no valid `from`, the back link falls back to
// the home page.

/** The page the user is on right now, as a same-site path + query. */
export function currentLocation(): string {
    if (typeof window === 'undefined') return '/';
    return window.location.pathname + window.location.search;
}

/** `path` with this page recorded as its origin. */
export function withFrom(path: string): string {
    return `${path}${path.includes('?') ? '&' : '?'}from=${encodeURIComponent(currentLocation())}`;
}

/** Only same-site paths are accepted, so `from` can't be used as an open redirect. */
export function safeFrom(raw: string | null): string | null {
    if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return null;
    return raw;
}
