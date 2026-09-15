import { useCallback, useSyncExternalStore } from 'react';

export type Locale = 'en' | 'zh' | 'ms';

export const SUPPORTED_LOCALES: Locale[] = ['en', 'zh', 'ms'];

export type UseLocaleReturn = {
    readonly locale: Locale;
    readonly updateLocale: (locale: Locale) => void;
};

const listeners = new Set<() => void>();
let currentLocale: Locale = 'en';

const isLocale = (value: unknown): value is Locale =>
    SUPPORTED_LOCALES.includes(value as Locale);

const setCookie = (name: string, value: string, days = 365): void => {
    if (typeof document === 'undefined') return;
    const maxAge = days * 24 * 60 * 60;
    document.cookie = `${name}=${value};path=/;max-age=${maxAge};SameSite=Lax`;
};

const getStoredLocale = (): Locale | null => {
    if (typeof window === 'undefined') return null;

    const stored = localStorage.getItem('locale');
    return isLocale(stored) ? stored : null;
};

const subscribe = (callback: () => void) => {
    listeners.add(callback);

    return () => listeners.delete(callback);
};

const notify = (): void => listeners.forEach((listener) => listener());

const persist = (locale: Locale): void => {
    if (typeof window === 'undefined') return;
    localStorage.setItem('locale', locale);
    setCookie('locale', locale);
};

/**
 * Bootstraps the client-side locale store. `serverLocale` (the logged-in
 * user's saved preference) wins over a stale localStorage value so the
 * account setting stays authoritative across devices/sessions.
 */
export function initializeLocale(serverLocale?: string | null): void {
    const resolved = isLocale(serverLocale) ? serverLocale : getStoredLocale();

    currentLocale = resolved ?? 'en';
    persist(currentLocale);
}

/**
 * Re-applies the account's saved locale on every subsequent Inertia
 * navigation (login, save, etc.), so the DB value stays authoritative even
 * though SPA transitions don't re-run `initializeLocale`. No-ops for guest
 * pages (`serverLocale` is null) so localStorage keeps driving pre-login UI.
 */
export function syncServerLocale(serverLocale?: string | null): void {
    if (!isLocale(serverLocale) || serverLocale === currentLocale) return;

    currentLocale = serverLocale;
    persist(currentLocale);
    notify();
}

export function useLocale(): UseLocaleReturn {
    const locale: Locale = useSyncExternalStore(
        subscribe,
        () => currentLocale,
        () => 'en',
    );

    const updateLocale = useCallback((next: Locale): void => {
        currentLocale = next;
        persist(next);
        notify();
    }, []);

    return { locale, updateLocale } as const;
}
