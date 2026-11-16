import { router } from '@inertiajs/react';

// A page's view state (filters, selection, map position...) is kept in its URL
// query, so leaving for a detail page and coming back (the back link returns to
// the exact URL) restores it. Written as an Inertia client-side replace: no
// request, no remount, and the browser's own Back button gets the same URL.

/** The current URL's query, for reading a page's initial state. */
export function readQuery(): URLSearchParams {
    return new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
}

/** Sets (or, for null/empty, removes) query keys on the current URL. */
export function replaceQuery(updates: Record<string, string | null | undefined>): void {
    if (typeof window === 'undefined') return;

    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === undefined || value === '') url.searchParams.delete(key);
        else url.searchParams.set(key, value);
    }

    const next = url.pathname + url.search + url.hash;
    if (next === window.location.pathname + window.location.search + window.location.hash) return;

    router.replace({ url: next, preserveScroll: true, preserveState: true });
}

/** A finite number from a query value, otherwise null. */
export function queryNumber(params: URLSearchParams, key: string): number | null {
    const raw = params.get(key);
    if (raw === null || raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
}
