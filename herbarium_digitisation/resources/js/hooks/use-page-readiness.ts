import { useCallback, useRef, useState } from 'react';

/**
 * Page readiness: one place that says when everything a page needs for its first
 * view has actually finished, so the page-level loading indicator does not go
 * away because one request finished first.
 *
 * Declare the essential resources by name (`['models', 'distribution', 'raster']`).
 * Each one reports `pending`, `ready` or `failed`, either with `set` (a map layer
 * calling back when it has drawn) or by wrapping a request in `run`. A failure
 * counts as settled, so the page moves to its error/fallback state and the
 * indicator never stays up for ever; an empty result is simply `ready`.
 *
 *  - `ready`   becomes true the first time every resource has settled and stays
 *              true (use it for the page-level indicator).
 *  - `settled` is true whenever nothing is pending right now (use `ready && !settled`
 *              for the section/map-level indicator while a later interaction reloads).
 *
 * `run` ignores the result of a request that has since been superseded for the
 * same name, so a slow stale response cannot flip the state of a newer one.
 */
export type ReadinessStatus = 'pending' | 'ready' | 'failed';

export function usePageReadiness(keys: readonly string[]) {
    const [status, setStatus] = useState<Record<string, ReadinessStatus>>(() =>
        Object.fromEntries(keys.map((key) => [key, 'pending' as const])),
    );
    const [ready, setReady] = useState(false);
    const latest = useRef<Record<string, number>>({});

    const set = useCallback((key: string, next: ReadinessStatus) => {
        setStatus((prev) => (prev[key] === next ? prev : { ...prev, [key]: next }));
    }, []);

    const run = useCallback(
        async <T,>(key: string, work: () => Promise<T>): Promise<T> => {
            const mine = (latest.current[key] = (latest.current[key] ?? 0) + 1);
            set(key, 'pending');
            try {
                const value = await work();
                if (latest.current[key] === mine) set(key, 'ready');
                return value;
            } catch (error) {
                if (latest.current[key] === mine) set(key, 'failed');
                throw error;
            }
        },
        [set],
    );

    const settled = keys.every((key) => status[key] === 'ready' || status[key] === 'failed');
    // Latch the first time everything settles (derived during render, no effect needed).
    if (settled && !ready) setReady(true);

    return {
        status,
        set,
        run,
        settled,
        ready,
        pending: keys.filter((key) => status[key] === 'pending'),
        failed: keys.filter((key) => status[key] === 'failed'),
    };
}
