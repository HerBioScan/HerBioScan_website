import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { ASIA_COUNTRIES } from '@/lib/asiaCountries';
import { useTranslation } from '@/lib/i18n';
import {
    SearchClearButton,
    SearchSuggestionItem,
    SearchSuggestionList,
    SearchSuggestionName,
} from '@/styles/shared';

// A searchable combobox for herbarium_sheets.country, constrained to
// ASIA_COUNTRIES - every sheet in this collection is from Asia, and a plain
// free-text input (what this replaces) has nothing stopping "Malaysia" /
// "MALAYSIA" / "Malasia" from all ending up as different values. Committing
// only happens by picking a suggestion, never by typing arbitrary text, so
// the column stays a closed, mergeable set of values.
const Wrap = styled.div`
    position: relative;
`;

export type CountryPickerProps = {
    value: string;
    onChange: (value: string) => void;
    idPrefix?: string;
    disabled?: boolean;
};

export function CountryPicker({
    value,
    onChange,
    idPrefix,
    disabled,
}: CountryPickerProps) {
    const { t } = useTranslation();
    // `query` only matters while open (it's what's being typed/searched);
    // closed, the input just shows the real `value` - derived at render time
    // instead of synced via an effect, so switching images/sheets updates it
    // immediately with no "stale until the next render" window.
    const [query, setQuery] = useState(value);
    const [open, setOpen] = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);
    const displayValue = open ? query : value;

    // Click or focus outside closes the dropdown - same pattern as the
    // species search box in editing-picker.tsx.
    useEffect(() => {
        if (!open) return;
        const close = (e: Event) => {
            if (!wrapRef.current?.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', close);
        document.addEventListener('focusin', close);
        return () => {
            document.removeEventListener('mousedown', close);
            document.removeEventListener('focusin', close);
        };
    }, [open]);

    const needle = query.trim().toLowerCase();
    const suggestions = needle
        ? ASIA_COUNTRIES.filter((c) => c.toLowerCase().includes(needle))
        : ASIA_COUNTRIES;

    const commit = (country: string) => {
        onChange(country);
        setQuery(country);
        setOpen(false);
    };

    const clear = () => {
        onChange('');
        setQuery('');
        setOpen(false);
    };

    return (
        <Wrap ref={wrapRef}>
            <input
                id={idPrefix}
                type="text"
                autoComplete="off"
                placeholder={t('ocrResults.countrySearchPlaceholder')}
                value={displayValue}
                disabled={disabled}
                style={displayValue ? { paddingRight: '1.75rem' } : undefined}
                onFocus={() => {
                    setQuery(value);
                    setOpen(true);
                }}
                onChange={(e) => {
                    setQuery(e.target.value);
                    setOpen(true);
                }}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        if (suggestions.length > 0) commit(suggestions[0]);
                    } else if (e.key === 'Escape') {
                        setOpen(false);
                    }
                }}
            />
            {displayValue && !disabled && (
                <SearchClearButton
                    type="button"
                    aria-label={t('ocrResults.countryClear')}
                    onClick={clear}
                >
                    <X size={14} />
                </SearchClearButton>
            )}
            {open && suggestions.length > 0 && (
                <SearchSuggestionList>
                    {suggestions.map((c) => (
                        <SearchSuggestionItem
                            key={c}
                            onClick={() => commit(c)}
                        >
                            <SearchSuggestionName>{c}</SearchSuggestionName>
                        </SearchSuggestionItem>
                    ))}
                </SearchSuggestionList>
            )}
            {open && needle && suggestions.length === 0 && (
                <SearchSuggestionList>
                    <SearchSuggestionItem
                        as="div"
                        style={{ cursor: 'default' }}
                    >
                        <SearchSuggestionName>
                            {t('ocrResults.countryNoMatch')}
                        </SearchSuggestionName>
                    </SearchSuggestionItem>
                </SearchSuggestionList>
            )}
        </Wrap>
    );
}

export default CountryPicker;
