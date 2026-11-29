import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { usePageReadiness } from '@/hooks/use-page-readiness';

const KEYS = ['models', 'distribution', 'raster'] as const;

function deferred<T = void>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

describe('usePageReadiness', () => {
    it('is not ready until every essential resource has finished', () => {
        const { result } = renderHook(() => usePageReadiness(KEYS));
        expect(result.current.ready).toBe(false);
        expect(result.current.pending).toEqual(['models', 'distribution', 'raster']);
    });

    it('stays not-ready when one resource finishes first (the occurrence-points case)', () => {
        const { result } = renderHook(() => usePageReadiness(KEYS));
        act(() => {
            result.current.set('models', 'ready');
            result.current.set('distribution', 'ready'); // data and occurrence points are in...
        });
        expect(result.current.ready).toBe(false); // ...but the raster is not drawn yet
        expect(result.current.pending).toEqual(['raster']);

        act(() => result.current.set('raster', 'ready'));
        expect(result.current.ready).toBe(true);
    });

    it('does not depend on the order the resources finish in', () => {
        for (const order of [
            ['raster', 'distribution', 'models'],
            ['distribution', 'raster', 'models'],
            ['models', 'raster', 'distribution'],
        ]) {
            const { result } = renderHook(() => usePageReadiness(KEYS));
            order.forEach((key, i) => {
                expect(result.current.ready).toBe(false);
                act(() => result.current.set(key, 'ready'));
                expect(result.current.ready).toBe(i === order.length - 1);
            });
        }
    });

    it('treats a failure as settled so the indicator cannot stay up for ever', () => {
        const { result } = renderHook(() => usePageReadiness(KEYS));
        act(() => {
            result.current.set('models', 'ready');
            result.current.set('distribution', 'failed');
            result.current.set('raster', 'ready');
        });
        expect(result.current.ready).toBe(true);
        expect(result.current.failed).toEqual(['distribution']);
    });

    it('run(): ready on success, failed on error, and rethrows', async () => {
        const { result } = renderHook(() => usePageReadiness(['a', 'b']));
        await act(async () => {
            await result.current.run('a', async () => 'value');
        });
        expect(result.current.status.a).toBe('ready');

        await act(async () => {
            await expect(result.current.run('b', async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
        });
        expect(result.current.status.b).toBe('failed');
        expect(result.current.ready).toBe(true);
    });

    it('run(): an empty result is a finished state', async () => {
        const { result } = renderHook(() => usePageReadiness(['list']));
        await act(async () => {
            await result.current.run('list', async () => []);
        });
        expect(result.current.ready).toBe(true);
    });

    it('run(): a slow stale request cannot change the state of a newer one', async () => {
        const { result } = renderHook(() => usePageReadiness(['data']));
        const first = deferred();
        const second = deferred();
        let firstDone!: Promise<void>;
        let secondDone!: Promise<void>;
        act(() => {
            firstDone = result.current.run('data', () => first.promise);
            secondDone = result.current.run('data', () => second.promise);
        });
        expect(result.current.status.data).toBe('pending');

        // the newer request is still going when the older one finishes
        await act(async () => {
            first.resolve();
            await firstDone;
        });
        expect(result.current.status.data).toBe('pending');

        await act(async () => {
            second.resolve();
            await secondDone;
        });
        expect(result.current.status.data).toBe('ready');
    });

    it('a stale failure cannot fail a newer request', async () => {
        const { result } = renderHook(() => usePageReadiness(['data']));
        const first = deferred();
        const second = deferred();
        let firstDone!: Promise<void>;
        let secondDone!: Promise<void>;
        act(() => {
            firstDone = result.current.run('data', () => first.promise).catch(() => undefined);
            secondDone = result.current.run('data', () => second.promise);
        });
        await act(async () => {
            first.reject(new Error('old'));
            await firstDone;
        });
        expect(result.current.status.data).toBe('pending');
        await act(async () => {
            second.resolve();
            await secondDone;
        });
        expect(result.current.status.data).toBe('ready');
    });

    it('once ready, a later reload makes it unsettled but page-level ready stays true', () => {
        const { result } = renderHook(() => usePageReadiness(KEYS));
        act(() => KEYS.forEach((key) => result.current.set(key, 'ready')));
        expect(result.current.ready).toBe(true);

        act(() => result.current.set('raster', 'pending')); // user changed the scenario
        expect(result.current.ready).toBe(true); // no full-page indicator again
        expect(result.current.settled).toBe(false); // but the map-level one shows
        act(() => result.current.set('raster', 'ready'));
        expect(result.current.settled).toBe(true);
    });
});
