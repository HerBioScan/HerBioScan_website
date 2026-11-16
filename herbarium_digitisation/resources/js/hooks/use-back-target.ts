import { usePage } from '@inertiajs/react';
import { safeFrom } from '@/lib/backNavigation';
import { useTranslation } from '@/lib/i18n';

export type BackTarget = { href: string; label: string };

/**
 * Where a detail page's back link goes: the page the user came from (the
 * `from` query parameter), named so the label can say "Back to {page}".
 * Falls back to `fallback` (default: the home page) when there is no known origin.
 */
export function useBackTarget(fallback?: { href: string; label: string }): BackTarget {
    const { t } = useTranslation();
    const { url } = usePage();

    const query = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
    const from = safeFrom(new URLSearchParams(query).get('from'));

    const home: BackTarget = fallback ?? {
        href: '/',
        label: t('common.backTo', { page: t('nav.home') }),
    };
    if (!from) return home;

    const path = from.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
    const names: Array<[RegExp, string]> = [
        [/^\/$/, t('nav.home')],
        [/^\/species$/, t('nav.species')],
        [/^\/species\/[^/]+$/, t('common.speciesDetails')],
        [/^\/plant-details$/, t('common.specimenDetails')],
        [/^\/map$/, t('nav.map')],
        [/^\/species-distribution$/, t('nav.speciesDistribution')],
        [/^\/history$/, t('nav.history')],
        [/^\/stats$/, t('nav.statistics')],
        [/^\/manual-annotation$/, t('nav.manualAnnotation')],
        [/^\/job$/, t('job.title')],
        [/^\/identification$/, t('nav.identification')],
        [/^\/identification\/[^/]+$/, t('common.identificationResult')],
        [/^\/labels$/, t('nav.labels')],
    ];
    const match = names.find(([re]) => re.test(path));

    return match ? { href: from, label: t('common.backTo', { page: match[1] }) } : home;
}
