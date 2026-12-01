import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { useTranslation } from '@/lib/i18n';
import {
    SearchClearButton,
    SearchSuggestionItem,
    SearchSuggestionList,
    SearchSuggestionName,
} from '@/styles/shared';

// A searchable combobox for herbarium_sheets.plant_id, constrained to the
// plant_species catalog - same idea as CountryPicker, but the catalog is
// large and grows over time, so matches come from the server
// (/api/species/search) instead of a bundled list. Committing only happens
// by picking a suggestion, never by typing arbitrary text: unlike the old
// free-text species field, this always links the sheet to a real catalog
// row by id rather than a name that merely looks right (see
// HerbariumSheetIngestionService::resolveSpeciesById() and
// AnnotationController::syncToHerbariumSheet() for why that id, not the
// text, is what actually determines which species a sheet is grouped
// under).
const Wrap = styled.div`
    position: relative;
`;

type SpeciesOption = {
    plant_id: number;
    scientific_name: string;
};

export type SpeciesPickerProps = {
    value: string;
    /** Fired only on a real pick (or Clear) - plantId is null exactly when value is '' (cleared). */
    onChange: (value: string, plantId: number | null) => void;
    idPrefix?: string;
    disabled?: boolean;
};

export function SpeciesPicker({
    value,
    onChange,
    idPrefix,
    disabled,
}: SpeciesPickerProps) {
    const { t } = useTranslation();
    // `query` only matters while open (it's what's being typed/searched);
    // closed, the input just shows the real `value` - derived at render time
    // instead of synced via an effect, so switching images/sheets updates it
    // immediately with no "stale until the next render" window.
    const [query, setQuery] = useState(value);
    const [open, setOpen] = useState(false);
    const [suggestions, setSuggestions] = useState<SpeciesOption[]>([]);
    const [failed, setFailed] = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);
    const displayValue = open ? query : value;

    // Click or focus outside closes the dropdown - same pattern as
    // CountryPicker / the species search box in editing-picker.tsx.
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

    useEffect(() => {
        if (!open) return;

        // Debounced, not aborted on a stale response - same tradeoff
        // editing-picker.tsx's own species search makes (a slow earlier
        // request can overwrite a later one's list, but that's rare enough
        // not to be worth an AbortController here).
        const timer = window.setTimeout(() => {
            fetch(`/api/species/search?q=${encodeURIComponent(query.trim())}`, {
                headers: { Accept: 'application/json' },
                credentials: 'same-origin',
            })
                .then((response) => {
                    if (!response.ok) throw new Error(String(response.status));
                    return response.json() as Promise<SpeciesOption[]>;
                })
                .then((list) => {
                    setSuggestions(list);
                    setFailed(false);
                })
                .catch(() => setFailed(true));
        }, 250);

        return () => window.clearTimeout(timer);
    }, [query, open]);

    const commit = (species: SpeciesOption) => {
        onChange(species.scientific_name, species.plant_id);
        setQuery(species.scientific_name);
        setOpen(false);
    };

    const clear = () => {
        onChange('', null);
        setQuery('');
        setOpen(false);
    };

    return (
        <Wrap ref={wrapRef}>
            <input
                id={idPrefix}
                type="text"
                autoComplete="off"
                placeholder={t('ocrResults.speciesSearchPlaceholder')}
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
                    aria-label={t('ocrResults.speciesClear')}
                    onClick={clear}
                >
                    <X size={14} />
                </SearchClearButton>
            )}
            {open && suggestions.length > 0 && (
                <SearchSuggestionList>
                    {suggestions.map((species) => (
                        <SearchSuggestionItem
                            key={species.plant_id}
                            onClick={() => commit(species)}
                        >
                            <SearchSuggestionName>
                                {species.scientific_name}
                            </SearchSuggestionName>
                        </SearchSuggestionItem>
                    ))}
                </SearchSuggestionList>
            )}
            {open && suggestions.length === 0 && (
                <SearchSuggestionList>
                    <SearchSuggestionItem
                        as="div"
                        style={{ cursor: 'default' }}
                    >
                        <SearchSuggestionName>
                            {t(
                                failed
                                    ? 'ocrResults.speciesSearchFailed'
                                    : 'ocrResults.speciesNoMatch',
                            )}
                        </SearchSuggestionName>
                    </SearchSuggestionItem>
                </SearchSuggestionList>
            )}
        </Wrap>
    );
}

export default SpeciesPicker;
