import { router, usePage } from '@inertiajs/react';
import axios from 'axios';
import styled from 'styled-components';
import { SUPPORTED_LOCALES, useLocale } from '@/hooks/use-locale';
import type { Locale } from '@/hooks/use-locale';
import { typography } from '@/styles/shared';
import { useTranslation } from '@/lib/i18n';

export const LOCALE_LABELS: Record<Locale, string> = {
    en: 'EN',
    zh: '中文',
    ms: 'BM',
};

const Toggle = styled.div`
    display: inline-flex;
    flex-shrink: 0;
    gap: 4px;
    padding: 4px;
    border-radius: 999px;
    background: ${(props) => props.theme.cardBg};
    border: 1px solid ${(props) => props.theme.background};
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
`;

const Option = styled.button<{ $active: boolean }>`
    padding: 0.3rem 0.75rem;
    border-radius: 999px;
    border: none;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    cursor: pointer;
    background: ${(props) =>
        props.$active ? props.theme.accent : 'transparent'};
    color: ${(props) => (props.$active ? 'white' : props.theme.mutedText)};
    transition:
        background 0.2s,
        color 0.2s;

    &:hover {
        color: ${(props) => (props.$active ? 'white' : props.theme.accent)};
    }
`;

/**
 * Applies a locale immediately and, for logged-in users, saves it to their
 * account so it survives navigation and refreshes.
 */
export function useChangeLocale() {
    const { locale, updateLocale } = useLocale();
    const { auth } = usePage().props as any;

    const changeLocale = async (next: Locale) => {
        if (next === locale) return;

        const previous = locale;
        updateLocale(next);

        // Guests only keep the choice locally; logged-in users persist it so
        // syncServerLocale doesn't revert it on the next navigation.
        if (!auth?.user) return;

        try {
            await axios.patch('/profile/locale', { locale: next });
            router.reload({ only: ['auth'] });
        } catch (error) {
            console.error('Failed to save language preference:', error);
            updateLocale(previous);
        }
    };

    return { locale, changeLocale };
}

export function LanguageSwitcher() {
    const { locale, changeLocale } = useChangeLocale();
    const { t } = useTranslation();

    return (
        <Toggle role="group" aria-label={t('nav.language')}>
            {SUPPORTED_LOCALES.map((code) => (
                <Option
                    key={code}
                    type="button"
                    $active={locale === code}
                    aria-pressed={locale === code}
                    onClick={() => changeLocale(code)}
                >
                    {LOCALE_LABELS[code]}
                </Option>
            ))}
        </Toggle>
    );
}
