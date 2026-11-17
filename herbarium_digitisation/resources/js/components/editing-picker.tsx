import { router } from '@inertiajs/react';
import { Check, FilePenLine, ImageOff, Leaf, ScanSearch, Search, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import styled from 'styled-components';
import { withFrom } from '@/lib/backNavigation';
import { useTranslation } from '@/lib/i18n';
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
    sheet_id: number;
    scientific_name: string | null;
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

const SidePanel = styled(Panel)`
    position: sticky;
    top: 1rem;

    @media (max-width: 1000px) {
        position: static;
    }
`;

const Steps = styled.ol`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.25rem;
    list-style: none;
    margin: 0;
    padding: 0;
`;

const Step = styled.li<{ $state: 'done' | 'now' | 'todo' }>`
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    color: ${(p) => (p.$state === 'todo' ? p.theme.mutedText : p.theme.text)};

    .dot {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 1.5rem;
        height: 1.5rem;
        border-radius: 50%;
        font-size: 0.75rem;
        color: ${(p) => (p.$state === 'todo' ? p.theme.mutedText : 'white')};
        background: ${(p) => (p.$state === 'todo' ? 'transparent' : p.$state === 'done' ? p.theme.secondaryGreen : p.theme.accent)};
        border: 1px solid ${(p) => (p.$state === 'todo' ? `${p.theme.mutedText}60` : 'transparent')};
    }
`;

const Label = styled.h2`
    font-size: ${typography.sizes.small};
    font-weight: 900;
    color: ${(p) => p.theme.mutedText};
    text-transform: uppercase;
    letter-spacing: 0.08em;
    margin: 0 0 0.6rem;
`;

const SearchWrap = styled.div`
    position: relative;

    .search-icon {
        position: absolute;
        top: 50%;
        left: 1rem;
        transform: translateY(-50%);
        color: ${(p) => p.theme.mutedText};
    }
`;

const SearchInput = styled.input`
    width: 100%;
    box-sizing: border-box;
    padding: 0.85rem 2.5rem 0.85rem 2.8rem;
    border-radius: 0.9rem;
    border: 1px solid ${(p) => p.theme.mutedText}30;
    background: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    font-size: ${typography.sizes.medium};

    &:focus {
        outline: none;
        border-color: ${(p) => p.theme.accent};
        box-shadow: 0 0 0 3px ${(p) => p.theme.accent}25;
    }
`;

const Chips = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.9rem;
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

const SheetGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
    gap: 0.9rem;
    max-height: 30rem;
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
    border-radius: 0.9rem;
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
        aspect-ratio: 3 / 4;
        width: 100%;
        object-fit: cover;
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

type Recent = { added: SheetOption[]; edited: SheetOption[] };

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString() : '—');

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
    return (
        <SheetCard type="button" $on={on} aria-pressed={on} onClick={onSelect}>
            {sheet.thumbnail_url ? (
                <img className="thumb" src={sheet.thumbnail_url} alt="" loading="lazy" />
            ) : (
                <div className="thumb">
                    <ImageOff size={28} />
                </div>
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
export function EditingPicker() {
    const { t } = useTranslation();
    const [query, setQuery] = useState('');
    const [options, setOptions] = useState<SpeciesOption[]>([]);
    const [open, setOpen] = useState(false);
    const [species, setSpecies] = useState<SpeciesOption | null>(null);
    const [sheets, setSheets] = useState<SheetOption[] | null>(null);
    const [selected, setSelected] = useState<SheetOption | null>(null);
    const [recent, setRecent] = useState<Recent | null>(null);
    const [failed, setFailed] = useState(false);
    // The first page of species, kept for the "browse" chips shown before anything is typed.
    const [browse, setBrowse] = useState<SpeciesOption[]>([]);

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

    const pick = (option: SpeciesOption) => {
        setOpen(false);
        setSpecies(option);
        setQuery(option.scientific_name);
        setSheets(null);
        setSelected(null);
        getJson<SheetOption[]>(`/api/editing/species/${option.plant_id}/sheets`)
            .then((list) => {
                setSheets(list);
                setFailed(false);
                if (list.length === 1) setSelected(list[0]);
            })
            .catch(() => setFailed(true));
    };

    const clear = () => {
        setQuery('');
        setSpecies(null);
        setSheets(null);
        setSelected(null);
    };

    const chosen = selected;
    const hasRecent = (recent?.added.length ?? 0) + (recent?.edited.length ?? 0) > 0;
    const stepState = (n: 1 | 2 | 3) => {
        const at = chosen ? 3 : species ? 2 : 1;
        return n < at ? 'done' : n === at ? 'now' : 'todo';
    };

    return (
        <>
            <Steps aria-label={t('annotate.picker.stepsLabel')}>
                {([1, 2, 3] as const).map((n) => (
                    <Step key={n} $state={stepState(n)}>
                        <span className="dot">{stepState(n) === 'done' ? <Check size={14} /> : n}</span>
                        {t(`annotate.picker.step${n}` as 'annotate.picker.step1')}
                    </Step>
                ))}
            </Steps>

            <Layout>
                <Panel>
                    <div>
                        <Label>{t('annotate.picker.title')}</Label>
                        <SearchWrap>
                            <Search size={18} className="search-icon" />
                            <SearchInput
                                type="text"
                                placeholder={t('annotate.picker.searchPlaceholder')}
                                value={query}
                                onFocus={() => setOpen(true)}
                                onChange={(e) => {
                                    setQuery(e.target.value);
                                    setOpen(true);
                                }}
                                onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
                            />
                            {query && (
                                <SearchClearButton type="button" aria-label={t('annotate.picker.clear')} onClick={clear}>
                                    <X size={14} />
                                </SearchClearButton>
                            )}
                            {open && (
                                <SearchSuggestionList>
                                    {options.length === 0 && (
                                        <SearchSuggestionItem style={{ cursor: 'default' }}>
                                            <SearchSuggestionMeta>{t('annotate.picker.noSpecies')}</SearchSuggestionMeta>
                                        </SearchSuggestionItem>
                                    )}
                                    {options.map((o) => (
                                        <SearchSuggestionItem key={o.plant_id} onClick={() => pick(o)}>
                                            <SearchSuggestionName>{o.scientific_name}</SearchSuggestionName>
                                            <SearchSuggestionMeta className="suggestion-meta">
                                                {t('annotate.picker.sheetsCount', { n: o.sheets_count })}
                                            </SearchSuggestionMeta>
                                        </SearchSuggestionItem>
                                    ))}
                                </SearchSuggestionList>
                            )}
                        </SearchWrap>

                        {!species && browse.length > 0 && (
                            <Chips aria-label={t('annotate.picker.browse')}>
                                {browse.slice(0, 8).map((o) => (
                                    <Chip key={o.plant_id} type="button" onClick={() => pick(o)}>
                                        {o.scientific_name}
                                        <span>{o.sheets_count}</span>
                                    </Chip>
                                ))}
                            </Chips>
                        )}
                    </div>

                    {failed && <Muted role="alert">{t('annotate.picker.loadFailed')}</Muted>}

                    {!species && hasRecent && recent && (
                        <>
                            {recent.added.length > 0 && (
                                <div>
                                    <Label>{t('annotate.picker.recentAdded')}</Label>
                                    <SheetGrid style={{ maxHeight: 'none', gridTemplateColumns: 'repeat(auto-fill, minmax(7rem, 1fr))' }}>
                                        {recent.added.map((s) => (
                                            <SheetCardView
                                                key={s.sheet_id}
                                                sheet={s}
                                                on={s.sheet_id === selected?.sheet_id}
                                                onSelect={() => setSelected(s)}
                                                title={s.scientific_name ?? t('common.unknown')}
                                                lines={[t('annotate.picker.addedOn', { date: date(s.created_at) })]}
                                            />
                                        ))}
                                    </SheetGrid>
                                </div>
                            )}
                            {recent.edited.length > 0 && (
                                <div>
                                    <Label>{t('annotate.picker.recentEdited')}</Label>
                                    <SheetGrid style={{ maxHeight: 'none', gridTemplateColumns: 'repeat(auto-fill, minmax(7rem, 1fr))' }}>
                                        {recent.edited.map((s) => (
                                            <SheetCardView
                                                key={s.sheet_id}
                                                sheet={s}
                                                on={s.sheet_id === selected?.sheet_id}
                                                onSelect={() => setSelected(s)}
                                                title={s.scientific_name ?? t('common.unknown')}
                                                lines={[
                                                    s.last_annotated_by_name ? t('annotate.picker.editedBy', { name: s.last_annotated_by_name }) : '',
                                                    date(s.last_annotated_at),
                                                ].filter(Boolean)}
                                            />
                                        ))}
                                    </SheetGrid>
                                </div>
                            )}
                        </>
                    )}

                    {!species && !hasRecent && (
                        <Placeholder>
                            <Leaf size={36} />
                            <strong>{t('annotate.picker.emptyTitle')}</strong>
                            <p>{t('annotate.picker.emptyHint')}</p>
                        </Placeholder>
                    )}

                    {species && !sheets && <Muted>{t('annotate.picker.loading')}</Muted>}

                    {species && sheets && (
                        <div>
                            <Label>{t('annotate.picker.sheetsHeading', { name: species.scientific_name })}</Label>
                            {sheets.length === 0 ? (
                                <Muted>{t('annotate.picker.noSheets')}</Muted>
                            ) : (
                                <SheetGrid>
                                    {sheets.map((s) => (
                                        <SheetCardView
                                            key={s.sheet_id}
                                            sheet={s}
                                            on={s.sheet_id === selected?.sheet_id}
                                            onSelect={() => setSelected(s)}
                                            title={s.collector_name ?? t('common.unknown')}
                                            lines={[[s.locality, s.country].filter(Boolean).join(', ') || '—', date(s.collection_date)]}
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
                                {chosen.thumbnail_url ? <img src={chosen.thumbnail_url} alt="" /> : <div className="thumb" />}
                                <div>
                                    <div className="name">{chosen.scientific_name ?? t('common.unknown')}</div>
                                    <div className="meta">{chosen.collector_name ?? '—'}</div>
                                    <div className="meta">{[chosen.locality, chosen.country].filter(Boolean).join(', ') || '—'}</div>
                                </div>
                            </Selected>

                            <ActionCard>
                                <div className="head">
                                    <span className="icon">
                                        <FilePenLine size={18} />
                                    </span>
                                    {t('annotate.picker.metadataExtraction')}
                                </div>
                                <p>{t('annotate.picker.metadataDesc')}</p>
                                <PrimaryButton type="button" onClick={() => router.visit(withFrom(`/manual-annotation?sheet_id=${chosen.sheet_id}`))}>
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
                        <Placeholder>
                            <FilePenLine size={32} />
                            <p>{t('annotate.picker.selectPrompt')}</p>
                        </Placeholder>
                    )}
                </SidePanel>
            </Layout>
        </>
    );
}
