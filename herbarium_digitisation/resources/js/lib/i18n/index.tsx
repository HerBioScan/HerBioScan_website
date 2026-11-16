import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useLocale, type Locale } from '@/hooks/use-locale';
import { en, type Dictionary } from './locales/en';
import { zh } from './locales/zh';
import { ms } from './locales/ms';

const dictionaries: Record<Locale, Dictionary> = { en, zh, ms };

type DotPaths<T, Prefix extends string = ''> = {
    [K in keyof T & string]: T[K] extends string
        ? `${Prefix}${K}`
        : DotPaths<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type TranslationKey = DotPaths<Dictionary>;

export type TranslateFn = (key: TranslationKey, vars?: Record<string, string | number>) => string;

const lookup = (dictionary: Dictionary, key: string): string | undefined => {
    return key
        .split('.')
        .reduce<unknown>(
            (node, segment) =>
                node && typeof node === 'object' ? (node as Record<string, unknown>)[segment] : undefined,
            dictionary,
        ) as string | undefined;
};

const interpolate = (text: string, vars?: Record<string, string | number>): string => {
    if (!vars) return text;
    return text.replace(/\{\{(\w+)\}\}/g, (match, name) =>
        name in vars ? String(vars[name]) : match,
    );
};

const I18nContext = createContext<{ locale: Locale; t: TranslateFn } | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
    const { locale } = useLocale();

    const t = useCallback<TranslateFn>(
        (key, vars) => {
            const text =
                lookup(dictionaries[locale], key) ?? lookup(en, key) ?? key;
            return interpolate(text, vars);
        },
        [locale],
    );

    const value = useMemo(() => ({ locale, t }), [locale, t]);

    return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useTranslation(): { locale: Locale; t: TranslateFn } {
    const ctx = useContext(I18nContext);
    if (!ctx) {
        throw new Error('useTranslation must be used within an I18nProvider');
    }
    return ctx;
}
