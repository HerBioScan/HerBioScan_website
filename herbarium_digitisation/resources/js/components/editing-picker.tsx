import { router } from '@inertiajs/react';
import { Check, ChevronLeft, ChevronRight, FilePenLine, Leaf, ScanSearch, Search, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { LoadingIndicator } from '@/components/loading-indicator';
import { WorkflowStepper } from '@/components/workflow-stepper';
import { withFrom } from '@/lib/backNavigation';
import { formatScientificName } from '@/lib/formatScientificName';
import { useTranslation } from '@/lib/i18n';
import { imageNotFoundPlaceholder } from '@/lib/utils';
import type { WorkflowStep } from '@/lib/workflow-progress';
import {
    GlassCard,
    PrimaryButton,
    SearchClearButton,
    SearchSuggestionItem,
    SearchSuggestionList,
    SearchSuggestionMeta,
    SearchSuggestionName,
    typography,
} from '@/styles/shared';

type SpeciesOption = { plant_id: number; scientific_name: string; sheets_count: number };

type SheetOption = {
    // null: an accepted sheet of an In review job whose metadata is not saved to the catalogue yet.
    sheet_id: number | null;
    saved: boolean;
    image_id: number | null;
    job_id: string | null;
    filename?: string;
    job_name: string | null;
    scientific_name: string | null;
    genus: string | null;
    collector_name: string | null;
    locality: string | null;
    country: string | null;
    collection_date: string | null;
    created_at: string | null;
    last_annotated_at: string | null;
    last_annotated_by_name: string | null;
    thumbnail_url: string | null;
    segmentation_url: string | null;
};

const Layout = styled.div`
    display: grid;
    grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr);
    gap: 1.5rem;
    align-items: start;

    @media (max-width: 1000px) {
        grid-template-columns: minmax(0, 1fr);
    }
`;

const Panel = styled(GlassCard)`
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
`;

// Stretch to the grid row so it ends level with the species card.
const SidePanel = styled(Panel)`
    align-self: stretch;
`;

const Label = styled.h2`
    font-size: ${typography.sizes.small};
    font-weight: 900;
    color: ${(p) => p.theme.mutedText};
    text-transform: uppercase;
    letter-spacing: 0.08em;
    margin: 0 0 0.6rem;
`;

// The search box looks and behaves like the species catalogue's (pages/user/species.tsx).
const SearchWrap = styled.div`
    position: relative;

    .search-icon {
        position: absolute;
        top: 50%;
        left: 0.9rem;
        transform: translateY(-50%);
        color: ${(p) => p.theme.mutedText};
    }
`;

const SearchInput = styled.input`
    width: 100%;
    box-sizing: border-box;
    padding: 0.65rem 2.25rem 0.65rem 2.5rem;
    border-radius: 0.75rem;
    border: 1px solid ${(p) => p.theme.mutedText}30;
    background: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    font-size: ${typography.sizes.medium};

    &:focus {
        outline: none;
        border-color: ${(p) => p.theme.accent};
    }
`;

// Opened up to every species, a long list scrolls inside the panel rather than pushing the page down.
const Chips = styled.div<{ $open?: boolean }>`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.9rem;
    max-height: ${(p) => (p.$open ? '14rem' : 'none')};
    overflow-y: ${(p) => (p.$open ? 'auto' : 'visible')};
`;

const Chip = styled.button`
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.4rem 0.8rem;
    border-radius: 999px;
    border: 1px solid ${(p) => p.theme.mutedText}30;
    background: transparent;
    color: ${(p) => p.theme.text};
    font-size: ${typography.sizes.small};
    font-style: italic;
    cursor: pointer;

    span {
        font-style: normal;
        color: ${(p) => p.theme.mutedText};
        font-size: 0.75rem;
    }

    &:hover {
        border-color: ${(p) => p.theme.accent};
        color: ${(p) => p.theme.accent};
    }
`;

const ChipsToggle = styled(Chip)`
    font-style: normal;
    font-weight: 700;
    border-style: dashed;
`;

// The Catalogue / Pending review switch.
const ViewTab = styled(Chip)<{ $on: boolean }>`
    font-style: normal;
    font-weight: 700;
    background: ${(p) => (p.$on ? p.theme.accent : 'transparent')};
    border-color: ${(p) => (p.$on ? p.theme.accent : `${p.theme.mutedText}30`)};
    color: ${(p) => (p.$on ? '#fff' : p.theme.text)};

    &:hover {
        color: ${(p) => (p.$on ? '#fff' : p.theme.accent)};
    }
`;

const CHIPS_COLLAPSED = 8; // species chips shown before "Show all"

const SheetGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
    gap: 1.5rem;
    max-height: 36rem;
    overflow-y: auto;
    padding: 0.25rem;
`;

const SheetCard = styled.button<{ $on: boolean }>`
    position: relative;
    display: flex;
    flex-direction: column;
    text-align: left;
    padding: 0;
    overflow: hidden;
    border-radius: 1.5rem;
    cursor: pointer;
    color: ${(p) => p.theme.text};
    background: ${(p) => p.theme.cardBg};
    border: 2px solid ${(p) => (p.$on ? p.theme.accent : `${p.theme.mutedText}25`)};
    box-shadow: ${(p) => (p.$on ? `0 0 0 3px ${p.theme.accent}25` : 'none')};
    transition: border-color 0.15s, transform 0.15s;

    &:hover {
        border-color: ${(p) => p.theme.accent};
        transform: translateY(-2px);
    }

    &:focus-visible {
        outline: 2px solid ${(p) => p.theme.accent};
        outline-offset: 2px;
    }

    .thumb {
        /* same image area as the species catalogue cards */
        height: 220px;
        width: 100%;
        object-fit: contain;
        background: ${(p) => p.theme.background};
        display: flex;
        align-items: center;
        justify-content: center;
        color: ${(p) => p.theme.mutedText};
    }

    .body {
        padding: 0.6rem 0.75rem 0.75rem;
        display: flex;
        flex-direction: column;
        gap: 0.15rem;
    }

    .name {
        font-weight: 700;
        font-size: ${typography.sizes.small};
        overflow: hidden;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        word-break: break-word;
    }

    .meta {
        font-size: 0.75rem;
        color: ${(p) => p.theme.mutedText};
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .tick {
        position: absolute;
        top: 0.5rem;
        right: 0.5rem;
        width: 1.5rem;
        height: 1.5rem;
        border-radius: 50%;
        background: ${(p) => p.theme.accent};
        color: white;
        display: flex;
        align-items: center;
        justify-content: center;
    }
`;

const Badge = styled.span<{ $on: boolean }>`
    align-self: flex-start;
    margin-top: 0.3rem;
    padding: 0.1rem 0.5rem;
    border-radius: 999px;
    font-size: 0.68rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: ${(p) => (p.$on ? p.theme.secondaryGreen : p.theme.mutedText)};
    background: ${(p) => (p.$on ? `${p.theme.secondaryGreen}1f` : `${p.theme.mutedText}18`)};
`;

const Placeholder = styled.div`
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.6rem;
    padding: 2.5rem 1rem;
    text-align: center;
    color: ${(p) => p.theme.mutedText};
    border: 1px dashed ${(p) => p.theme.mutedText}40;
    border-radius: 1rem;

    strong {
        color: ${(p) => p.theme.text};
    }

    p {
        margin: 0;
        font-size: ${typography.sizes.small};
        max-width: 24rem;
        line-height: 1.5;
    }
`;

const Selected = styled.div`
    display: flex;
    gap: 0.9rem;
    align-items: center;

    img,
    .thumb {
        width: 4rem;
        height: 5.3rem;
        border-radius: 0.5rem;
        object-fit: cover;
        background: ${(p) => p.theme.background};
        flex-shrink: 0;
    }

    .name {
        font-weight: 800;
        font-style: italic;
    }

    .meta {
        font-size: ${typography.sizes.small};
        color: ${(p) => p.theme.mutedText};
    }
`;

const ActionCard = styled.div<{ $off?: boolean }>`
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    padding: 1rem;
    border-radius: 0.9rem;
    border: 1px solid ${(p) => p.theme.mutedText}25;
    opacity: ${(p) => (p.$off ? 0.75 : 1)};
    /* Share the side panel's spare height; button pinned to the bottom. */
    flex: 1;

    & > button:last-child {
        margin-top: auto;
    }

    .head {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        font-weight: 800;
        color: ${(p) => p.theme.text};
    }

    .icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 2.2rem;
        height: 2.2rem;
        border-radius: 0.6rem;
        background: ${(p) => p.theme.accent}18;
        color: ${(p) => p.theme.accent};
    }

    p {
        margin: 0;
        font-size: ${typography.sizes.small};
        color: ${(p) => p.theme.mutedText};
        line-height: 1.5;
    }
`;

const Muted = styled.p`
    margin: 0;
    font-size: ${typography.sizes.small};
    color: ${(p) => p.theme.mutedText};
`;

// The recent rows show one row of cards, as many as fit the width, paged with ‹ › (styled like the
// catalogue's pagination buttons) instead of wrapping onto more rows.
const RailHead = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 0.6rem;

    h2 {
        margin: 0;
    }
`;

const RailButtons = styled.div`
    display: flex;
    gap: 0.4rem;
`;

const RailButton = styled.button`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2.25rem;
    height: 2.25rem;
    border-radius: 8px;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    background: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    cursor: pointer;

    &:hover:not(:disabled) {
        border-color: ${(p) => p.theme.accent};
        color: ${(p) => p.theme.accent};
    }

    &:disabled {
        opacity: 0.35;
        cursor: default;
    }
`;

// Equal columns: a last page with fewer cards keeps the same card width as the others.
const RailGrid = styled.div<{ $n: number }>`
    display: grid;
    grid-template-columns: repeat(${(p) => p.$n}, minmax(0, 1fr));
    gap: 1.5rem;
    padding: 0.25rem;
`;

const RAIL_CARD_MIN = 250; // px: the narrowest a card gets (as in the species catalogue), which decides how many fit
const RAIL_GAP = 24; // px: the grid's 1.5rem gap
const RAIL_PADDING = 8; // px: the grid's 0.25rem padding on both sides

type Recent = { added: SheetOption[]; edited: SheetOption[] };

// A card's identity: saved sheets by sheet_id, unsaved ones by image (negative, so the two never clash).
const keyOf = (s: SheetOption) => s.sheet_id ?? -(s.image_id ?? 0);

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : '—');

type RailProps = {
    label: string;
    sheets: SheetOption[];
    selectedId: number | undefined;
    onSelect: (sheet: SheetOption) => void;
    lines: (sheet: SheetOption) => string[];
};

function CardRail({ label, sheets, selectedId, onSelect, lines }: RailProps) {
    const { t } = useTranslation();
    const gridRef = useRef<HTMLDivElement>(null);
    const [perPage, setPerPage] = useState(5);
    const [page, setPage] = useState(0);

    useEffect(() => {
        const el = gridRef.current;
        if (!el) return;
        const measure = () => setPerPage(Math.max(1, Math.floor((el.clientWidth - RAIL_PADDING + RAIL_GAP) / (RAIL_CARD_MIN + RAIL_GAP))));
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    const pages = Math.max(1, Math.ceil(sheets.length / perPage));
    // a wider window can leave the remembered page past the end: clamp rather than show nothing
    const at = Math.min(page, pages - 1);

    return (
        <div>
            <RailHead>
                <Label>{label}</Label>
                {pages > 1 && (
                    <RailButtons>
                        <RailButton type="button" aria-label={t('common.pagination.previous')} disabled={at <= 0} onClick={() => setPage(at - 1)}>
                            <ChevronLeft size={16} />
                        </RailButton>
                        <RailButton type="button" aria-label={t('common.pagination.next')} disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>
                            <ChevronRight size={16} />
                        </RailButton>
                    </RailButtons>
                )}
            </RailHead>
            <RailGrid ref={gridRef} $n={perPage}>
                {sheets.slice(at * perPage, (at + 1) * perPage).map((s) => (
                    <SheetCardView
                        key={keyOf(s)}
                        sheet={s}
                        on={keyOf(s) === selectedId}
                        onSelect={() => onSelect(s)}
                        title={s.scientific_name ?? t('common.unknown')}
                        lines={lines(s)}
                    />
                ))}
            </RailGrid>
        </div>
    );
}

type CardProps = {
    sheet: SheetOption;
    on: boolean;
    onSelect: () => void;
    title: string;
    lines: string[];
    badge?: React.ReactNode;
};

/** One selectable specimen card; the caller decides which lines to show. */
function SheetCardView({ sheet, on, onSelect, title, lines, badge }: CardProps) {
    // an image that fails to load falls back to the placeholder, as in the species catalogue
    const { t } = useTranslation();
    const [broken, setBroken] = useState(false);
    return (
        <SheetCard type="button" $on={on} aria-pressed={on} onClick={onSelect}>
            {sheet.thumbnail_url && !broken ? (
                <img className="thumb" src={sheet.thumbnail_url} alt="" loading="lazy" onError={() => setBroken(true)} />
            ) : (
                <img className="thumb" src={imageNotFoundPlaceholder(160, 120, t('common.noImage'))} alt={t('common.noImage')} />
            )}
            {on && (
                <span className="tick">
                    <Check size={14} />
                </span>
            )}
            <div className="body">
                <span className="name">{title}</span>
                {lines.map((line, i) => (
                    <span key={i} className="meta">
                        {line}
                    </span>
                ))}
                {badge}
            </div>
        </SheetCard>
    );
}

async function getJson<T>(url: string): Promise<T> {
    const response = await fetch(url, { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
    if (!response.ok) throw new Error(String(response.status));
    return (await response.json()) as T;
}

/** Species catalog search -> that species' specimen sheets -> edit the sheet's metadata or review its segmentation. */
const JOB_STAGE_KEY = {
    pending_start: 'job.status.pendingStart',
    in_progress: 'job.status.inProgress',
    in_review: 'job.status.inReview',
    completed: 'job.status.completed',
    failed: 'job.status.failed',
} as const;

export function EditingPicker({
    jobId,
    jobName,
    jobStage,
    initialView,
    preselect,
}: {
    jobId?: string | null;
    jobName?: string | null;
    jobStage?: keyof typeof JOB_STAGE_KEY | null;
    initialView?: 'catalogue' | 'pending';
    /** Open on this species with this sheet already selected (the plant detail page's Edit button). */
    preselect?: (SpeciesOption & { sheet_id: number }) | null;
}) {
    const { t } = useTranslation();
    const [query, setQuery] = useState('');
    const [options, setOptions] = useState<SpeciesOption[]>([]);
    const [open, setOpen] = useState(false);
    const searchRef = useRef<HTMLDivElement>(null);
    // Like the species catalogue: typing only fills the suggestion dropdown; the species shown below
    // change when the search is accepted (Enter) or cleared. null = nothing accepted, show the browse list.
    const [applied, setApplied] = useState<SpeciesOption[] | null>(null);
    // false: the first few species chips; true: all of them.
    const [showAllChips, setShowAllChips] = useState(false);
    const [species, setSpecies] = useState<SpeciesOption | null>(null);
    const [sheets, setSheets] = useState<SheetOption[] | null>(null);
    // With ?job_id= the picker opens on that digitisation job's saved sheets instead of the species step.
    const [jobSheets, setJobSheets] = useState<SheetOption[] | null>(null);
    // Browse the species catalogue, or list the sheets (saved or not) of jobs still In review. Opened for
    // one job (?job_id=), it is that job's sheets in the pending view.
    const [view, setView] = useState<'catalogue' | 'pending'>(jobId ? 'pending' : (initialView ?? 'catalogue'));
    const [pendingSheets, setPendingSheets] = useState<SheetOption[] | null>(null);
    const [selected, setSelected] = useState<SheetOption | null>(null);
    const [recent, setRecent] = useState<Recent | null>(null);
    const [failed, setFailed] = useState(false);
    // The first page of species, kept for the "browse" chips shown before anything is typed.
    const [browse, setBrowse] = useState<SpeciesOption[]>([]);

    // Close the suggestion list when a click or the keyboard focus lands outside the search box.
    useEffect(() => {
        if (!open) return;
        const close = (e: Event) => {
            if (!searchRef.current?.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener('mousedown', close);
        document.addEventListener('focusin', close);
        return () => {
            document.removeEventListener('mousedown', close);
            document.removeEventListener('focusin', close);
        };
    }, [open]);

    useEffect(() => {
        if (!jobId) return;
        getJson<SheetOption[]>(`/api/editing/jobs/${encodeURIComponent(jobId)}/sheets`)
            .then((list) => {
                setJobSheets(list);
                if (list.length === 1) setSelected(list[0]);
            })
            .catch(() => setFailed(true));
    }, [jobId]);

    useEffect(() => {
        if (view !== 'pending' || jobId || pendingSheets) return;
        getJson<SheetOption[]>('/api/editing/pending')
            .then(setPendingSheets)
            .catch(() => setFailed(true));
    }, [view, jobId, pendingSheets]);

    useEffect(() => {
        getJson<Recent>('/api/editing/recent')
            .then(setRecent)
            .catch(() => setRecent(null));
    }, []);

    useEffect(() => {
        // ponytail: no abort on stale responses; a slow earlier request can overwrite a later one's list
        const timer = window.setTimeout(() => {
            getJson<SpeciesOption[]>(`/api/editing/species?q=${encodeURIComponent(query.trim())}`)
                .then((list) => {
                    setOptions(list);
                    if (query.trim() === '') setBrowse(list);
                    setFailed(false);
                })
                .catch(() => setFailed(true));
        }, 250);
        return () => window.clearTimeout(timer);
    }, [query]);

    // Enter: show the species that match what was typed (an empty box goes back to the browse list).
    const submitSearch = () => {
        const q = query.trim();
        setOpen(false);
        setShowAllChips(false);
        if (q === '') {
            setApplied(null);
            return;
        }
        getJson<SpeciesOption[]>(`/api/editing/species?q=${encodeURIComponent(q)}`)
            .then((list) => {
                setApplied(list);
                setFailed(false);
            })
            .catch(() => setFailed(true));
    };

    const pick = (option: SpeciesOption, selectSheetId?: number) => {
        setOpen(false);
        setSpecies(option);
        setQuery(option.scientific_name);
        setSheets(null);
        setSelected(null);
        getJson<SheetOption[]>(`/api/editing/species/${option.plant_id}/sheets`)
            .then((list) => {
                setSheets(list);
                setFailed(false);
                const wanted = selectSheetId !== undefined ? list.find((s) => s.sheet_id === selectSheetId) : undefined;
                if (wanted) setSelected(wanted);
                else if (list.length === 1) setSelected(list[0]);
            })
            .catch(() => setFailed(true));
    };

    // Opened from a plant's detail page: go straight to its species with that sheet selected.
    useEffect(() => {
        if (!preselect) return;
        pick({ plant_id: preselect.plant_id, scientific_name: preselect.scientific_name, sheets_count: preselect.sheets_count }, preselect.sheet_id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const clear = () => {
        setQuery('');
        setOpen(false);
        setApplied(null);
        setShowAllChips(false);
        setSpecies(null);
        setSheets(null);
        setSelected(null);
    };

    const selectView = (next: 'catalogue' | 'pending') => {
        // The job filter lives in the URL, so leaving it is a visit; otherwise just switch the view.
        if (jobId) {
            router.visit(next === 'pending' ? '/manual-annotation?view=pending' : '/manual-annotation');
            return;
        }
        clear();
        setView(next);
    };

    const chosen = selected;
    const hasRecent = (recent?.added.length ?? 0) + (recent?.edited.length ?? 0) > 0;
    // The same stepper as the digitisation page, with this page's three steps.
    const pendingView = view === 'pending';
    const showSheets = species !== null || pendingView;
    const listed = species ? sheets : pendingView ? (jobId ? jobSheets : pendingSheets) : null;
    const at = chosen ? 3 : showSheets ? 2 : 1;
    const steps: WorkflowStep[] = ([1, 2, 3] as const).map((n) => ({
        id: n,
        label: t(`annotate.picker.step${n}` as 'annotate.picker.step1'),
        state: n < at ? 'completed' : n === at ? 'active' : 'pending',
    }));
    // The species chips: what the last accepted search found, else every species to browse; only the
    // first few show until "Show all".
    const chips = applied ?? browse;
    const shownChips = showAllChips ? chips : chips.slice(0, CHIPS_COLLAPSED);
    // Suggestions come from the server for the typed text; keep only those that still match it, as the
    // list can lag a keystroke behind.
    const needle = query.trim().toLowerCase();
    const suggestions = needle ? options.filter((o) => o.scientific_name.toLowerCase().includes(needle)).slice(0, 8) : [];

    return (
        <>
            <WorkflowStepper steps={steps} />

            <Layout>
                <Panel>
                    <div role="group" aria-label={t('annotate.picker.title')} style={{ display: 'flex', gap: '0.5rem' }}>
                        <ViewTab type="button" $on={!jobId && view === 'catalogue'} aria-pressed={!jobId && view === 'catalogue'} onClick={() => selectView('catalogue')}>
                            {t('annotate.picker.viewCatalogue')}
                        </ViewTab>
                        <ViewTab type="button" $on={!jobId && view === 'pending'} aria-pressed={!jobId && view === 'pending'} onClick={() => selectView('pending')}>
                            {t('annotate.picker.viewPending')}
                        </ViewTab>
                    </div>

                    {!pendingView && (
                    <div>
                        <Label>{t('annotate.picker.title')}</Label>
                        <SearchWrap ref={searchRef} role="search">
                            <Search size={16} className="search-icon" />
                            <SearchInput
                                type="text"
                                placeholder={t('annotate.picker.searchPlaceholder')}
                                value={query}
                                onFocus={() => setOpen(true)}
                                onChange={(e) => {
                                    setQuery(e.target.value);
                                    setOpen(true);
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') submitSearch();
                                    else if (e.key === 'Escape') setOpen(false);
                                }}
                            />
                            {query && (
                                <SearchClearButton type="button" aria-label={t('annotate.picker.clear')} onClick={clear}>
                                    <X size={14} />
                                </SearchClearButton>
                            )}
                            {open && suggestions.length > 0 && (
                                <SearchSuggestionList>
                                    {suggestions.map((o) => (
                                        <SearchSuggestionItem key={o.plant_id} onClick={() => pick(o)}>
                                            <SearchSuggestionName>{formatScientificName(o.scientific_name)}</SearchSuggestionName>
                                            <SearchSuggestionMeta className="suggestion-meta">
                                                {t('annotate.picker.sheetsCount', { n: o.sheets_count })}
                                            </SearchSuggestionMeta>
                                        </SearchSuggestionItem>
                                    ))}
                                </SearchSuggestionList>
                            )}
                        </SearchWrap>

                        {!showSheets && chips.length > 0 && (
                            <>
                                <Chips aria-label={t('annotate.picker.browse')} $open={showAllChips}>
                                    {shownChips.map((o) => (
                                        <Chip key={o.plant_id} type="button" onClick={() => pick(o)}>
                                            {o.scientific_name}
                                            <span>{o.sheets_count}</span>
                                        </Chip>
                                    ))}
                                </Chips>
                                {/* outside the scrolling list, so it is always in view */}
                                {chips.length > CHIPS_COLLAPSED && (
                                    <ChipsToggle type="button" style={{ marginTop: '0.6rem' }} onClick={() => setShowAllChips((on) => !on)}>
                                        {showAllChips ? t('annotate.picker.showFewer') : t('annotate.picker.showAll', { n: chips.length })}
                                    </ChipsToggle>
                                )}
                            </>
                        )}
                        {!showSheets && applied?.length === 0 && <Muted style={{ marginTop: '0.9rem' }}>{t('annotate.picker.noSpecies')}</Muted>}
                    </div>
                    )}

                    {failed && <Muted role="alert">{t('annotate.picker.loadFailed')}</Muted>}

                    {!showSheets && hasRecent && recent && (
                        <>
                            {recent.added.length > 0 && (
                                <CardRail
                                    label={t('annotate.picker.recentAdded')}
                                    sheets={recent.added}
                                    selectedId={selected ? keyOf(selected) : undefined}
                                    onSelect={setSelected}
                                    lines={(s) => [t('annotate.picker.addedOn', { date: date(s.created_at) })]}
                                />
                            )}
                            {recent.edited.length > 0 && (
                                <CardRail
                                    label={t('annotate.picker.recentEdited')}
                                    sheets={recent.edited}
                                    selectedId={selected ? keyOf(selected) : undefined}
                                    onSelect={setSelected}
                                    lines={(s) =>
                                        [s.last_annotated_by_name ? t('annotate.picker.editedBy', { name: s.last_annotated_by_name }) : '', date(s.last_annotated_at)].filter(Boolean)
                                    }
                                />
                            )}
                        </>
                    )}

                    {!showSheets && !hasRecent && (
                        <Placeholder>
                            <Leaf size={36} />
                            <strong>{t('annotate.picker.emptyTitle')}</strong>
                            <p>{t('annotate.picker.emptyHint')}</p>
                        </Placeholder>
                    )}

                    {showSheets && !listed && <LoadingIndicator label={t('annotate.picker.loading')} />}

                    {showSheets && listed && (
                        <div>
                            <Label>
                                {species
                                    ? t('annotate.picker.sheetsHeading', { name: species.scientific_name })
                                    : jobId
                                      ? t('annotate.picker.jobSheetsHeading')
                                      : t('annotate.picker.pendingHeading')}
                            </Label>
                            {!species && jobId && (
                                <ChipsToggle
                                    type="button"
                                    style={{ marginBottom: '0.6rem' }}
                                    title={t('annotate.picker.clearJob')}
                                    onClick={() => router.visit('/manual-annotation?view=pending')}
                                >
                                    {t('annotate.picker.jobChip', { name: jobName ?? jobId })}
                                    {jobStage && ` · ${t(JOB_STAGE_KEY[jobStage])}`}
                                    <X size={14} />
                                </ChipsToggle>
                            )}
                            {listed.length === 0 ? (
                                <Muted>
                                    {species ? t('annotate.picker.noSheets') : jobId ? t('annotate.picker.noJobSheets') : t('annotate.picker.noPending')}
                                </Muted>
                            ) : (
                                <SheetGrid>
                                    {listed.map((s) => (
                                        <SheetCardView
                                            key={keyOf(s)}
                                            sheet={s}
                                            on={selected !== null && keyOf(s) === keyOf(selected)}
                                            onSelect={() => setSelected(s)}
                                            title={s.saved ? (s.collector_name ?? t('common.unknown')) : (s.filename ?? t('common.unknown'))}
                                            lines={[
                                                ...(s.saved
                                                    ? [
                                                          s.genus ? t('annotate.picker.genusLine', { genus: s.genus }) : '',
                                                          [s.locality, s.country].filter(Boolean).join(', ') || '—',
                                                          date(s.collection_date),
                                                      ].filter(Boolean)
                                                    : [t('annotate.picker.notSaved')]),
                                                // in the all-jobs view, say which job a sheet belongs to
                                                ...(pendingView && !jobId && s.job_name ? [t('annotate.picker.jobChip', { name: s.job_name })] : []),
                                            ]}
                                            badge={
                                                <Badge $on={s.segmentation_url !== null}>
                                                    {s.segmentation_url !== null ? t('annotate.picker.hasSegmentation') : t('annotate.picker.noSegmentation')}
                                                </Badge>
                                            }
                                        />
                                    ))}
                                </SheetGrid>
                            )}
                        </div>
                    )}
                </Panel>

                <SidePanel>
                    <Label style={{ margin: 0 }}>{t('annotate.picker.selectedTitle')}</Label>
                    {chosen ? (
                        <>
                            <Selected>
                                {chosen.thumbnail_url ? <img src={chosen.thumbnail_url} alt="" /> : <img className="thumb" src={imageNotFoundPlaceholder(160, 120, t('common.noImage'))} alt={t('common.noImage')} />}
                                <div>
                                    <div className="name">{chosen.saved ? (chosen.scientific_name ?? t('common.unknown')) : (chosen.filename ?? t('common.unknown'))}</div>
                                    {chosen.saved ? (
                                        <>
                                            <div className="meta">{chosen.collector_name ?? '—'}</div>
                                            <div className="meta">{[chosen.locality, chosen.country].filter(Boolean).join(', ') || '—'}</div>
                                        </>
                                    ) : (
                                        <div className="meta">{t('annotate.picker.notSaved')}</div>
                                    )}
                                </div>
                            </Selected>

                            <ActionCard>
                                <div className="head">
                                    <span className="icon">
                                        <FilePenLine size={18} />
                                    </span>
                                    {t('annotate.picker.metadataExtraction')}
                                </div>
                                <p>{chosen.saved ? t('annotate.picker.metadataDesc') : t('annotate.picker.saveMetadataDesc')}</p>
                                <PrimaryButton
                                    type="button"
                                    disabled={!chosen.saved && chosen.image_id === null}
                                    onClick={() =>
                                        router.visit(
                                            withFrom(
                                                chosen.saved
                                                    ? `/manual-annotation?sheet_id=${chosen.sheet_id}`
                                                    : `/manual-annotation?image_id=${chosen.image_id}&job_id=${encodeURIComponent(chosen.job_id ?? '')}`,
                                            ),
                                        )
                                    }
                                >
                                    {t('annotate.picker.metadataExtraction')}
                                </PrimaryButton>
                            </ActionCard>

                            <ActionCard $off={chosen.segmentation_url === null}>
                                <div className="head">
                                    <span className="icon">
                                        <ScanSearch size={18} />
                                    </span>
                                    {t('annotate.picker.segmentationReview')}
                                </div>
                                <p>{chosen.segmentation_url === null ? t('annotate.picker.segmentationUnavailable') : t('annotate.picker.segmentationDesc')}</p>
                                <PrimaryButton
                                    type="button"
                                    disabled={chosen.segmentation_url === null}
                                    onClick={() => chosen.segmentation_url && router.visit(chosen.segmentation_url)}
                                >
                                    {t('annotate.picker.segmentationReview')}
                                </PrimaryButton>
                            </ActionCard>
                        </>
                    ) : (
                        <Placeholder style={{ flex: 1, justifyContent: 'center' }}>
                            <FilePenLine size={32} />
                            <p>{t('annotate.picker.selectPrompt')}</p>
                        </Placeholder>
                    )}
                </SidePanel>
            </Layout>
        </>
    );
}
