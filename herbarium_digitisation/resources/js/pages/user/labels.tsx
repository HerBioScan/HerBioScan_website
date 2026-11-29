import { usePage } from '@inertiajs/react';
import { Download, FilePlus2, FileSearch, FileWarning, History, PenLine, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import styled, { css } from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { LoadingIndicator } from '@/components/loading-indicator';
import { SheetFieldsForm } from '@/components/SheetFieldsForm';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCollectionDateForDisplay } from '@/lib/collectionDate';
import { resolveXsrfCookie } from '@/lib/csrf';
import { emptyFields, mmToPt } from '@/lib/herbariumFields';
import type { CanonicalFieldKey } from '@/lib/herbariumFields';
import { useTranslation } from '@/lib/i18n';
import { fillHerbariumLabel } from '@/lib/pdf/fillHerbariumLabel';
import { LABEL_COORDINATES } from '@/lib/pdf/labelTemplateCoordinates';
import type { LabelFieldKey } from '@/lib/pdf/labelTemplateCoordinates';
import {
    Card,
    CardTitle,
    EmptyStateText,
    FilterBar,
    FilterPill,
    MainContent,
    PageContainer,
    PageHeader as Header,
    PrimaryButton,
    SearchClearButton,
    SegmentButton,
    SegmentedControl,
    selectChevron,
    typography,
} from '@/styles/shared';

const TEMPLATE_URL = '/templates/herbarium_label_template.pdf';

// Fields present on the printed template but not editable here (see
// labelTemplateCoordinates.ts for why), plus the three canonical fields this
// template has no place for at all.
const LABEL_PAGE_EXCLUDED_FIELDS: CanonicalFieldKey[] = ['genus', 'region', 'country'];

const SpecimenRow = styled.div`
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    padding: 0.75rem 1rem;
    border-radius: 1rem;
    border: 1px solid ${(p) => p.theme.mutedText}30;
    background: ${(p) => p.theme.background};
`;

// Same look as the buttons used across the site: green for the main action,
// a white outlined one for secondary actions.
// FilterPill's idle border is the page background colour, which vanishes on a
// white card, so pills placed inside a card get a visible outline.
const CardPill = styled(FilterPill)`
    ${(p) =>
        !p.$active &&
        css`
            border-color: ${p.theme.mutedText}50;
        `}
`;

// Native <select> (same look as the collection-date dropdowns): the browser
// lists every option in full and flips upward near the bottom of the screen,
// which the custom Radix dropdown didn't do for a field this low on the page.
const SizeSelect = styled.select`
    width: 16rem;
    max-width: 100%;
    padding: 0.6rem 2rem 0.6rem 0.75rem;
    border-radius: 0.6rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    background-color: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    font-size: ${typography.sizes.small};
    outline: none;
    box-sizing: border-box;
    cursor: pointer;

    &:focus {
        border-color: ${(p) => p.theme.accent};
    }
    ${selectChevron}
`;

const SmallPrimaryButton = styled(PrimaryButton)`
    padding: 0.5rem 1rem;
    font-size: ${typography.sizes.small};
    white-space: nowrap;
`;

const SecondaryButton = styled.button`
    padding: 0.5rem 1rem;
    border-radius: 10px;
    border: 1px solid ${(p) => p.theme.mutedText}40;
    background: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    font-size: ${typography.sizes.small};
    font-weight: ${typography.weights.bold};
    white-space: nowrap;
    cursor: pointer;
    transition: all 0.18s ease;

    &:hover {
        border-color: ${(p) => p.theme.accent};
        color: ${(p) => p.theme.accent};
    }
`;

const ModalOverlay = styled.div`
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    backdrop-filter: blur(4px);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
`;

const ModalContent = styled.div`
    background: ${(p) => p.theme.cardBg};
    padding: 2rem;
    border-radius: 2rem;
    width: 90%;
    max-width: 48rem;
    position: relative;
    box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
    display: flex;
    flex-direction: column;
    gap: 1rem;
`;

const ModalClose = styled.button`
    position: absolute;
    top: 1.25rem;
    right: 1.25rem;
    background: ${(p) => p.theme.background};
    border: none;
    border-radius: 50%;
    padding: 0.5rem;
    cursor: pointer;
    color: ${(p) => p.theme.mutedText};
    transition: color 0.2s;

    &:hover {
        color: ${(p) => p.theme.text};
    }
`;

const SearchField = styled.div`
    position: relative;
    display: flex;
    align-items: center;

    svg {
        position: absolute;
        left: 0.9rem;
        color: ${(p) => p.theme.mutedText};
    }

    input {
        width: 100%;
        box-sizing: border-box;
        padding: 0.65rem 2.25rem 0.65rem 2.5rem;
        border-radius: 0.75rem;
        border: 1px solid ${(p) => p.theme.mutedText}30;
        background: ${(p) => p.theme.cardBg};
        color: ${(p) => p.theme.text};
        font-size: ${typography.sizes.medium};
    }

    input:focus {
        outline: none;
        border-color: ${(p) => p.theme.accent};
    }
`;

const PreviewFrame = styled.iframe`
    width: 100%;
    flex: 1;
    min-height: 32rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    border-radius: 0.6rem;
`;

const PreviewPlaceholder = styled.div`
    flex: 1;
    min-height: 32rem;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1.5px dashed ${(p) => p.theme.mutedText}40;
    border-radius: 0.6rem;
`;

const GenerateLayout = styled.div`
    display: grid;
    grid-template-columns: 1fr;
    align-items: stretch;
    gap: 1.5rem;

    margin-bottom: 1.5rem;

    @media (min-width: 1024px) {
        grid-template-columns: 1fr 1fr;
    }
`;

const FormColumn = styled.div`
    min-width: 0;
    display: flex;
    flex-direction: column;
`;

const PreviewColumn = styled.div`
    min-width: 0;
    display: flex;
    flex-direction: column;
`;

const HistoryTable = styled.table`
    width: 100%;
    border-collapse: collapse;
    font-size: ${typography.sizes.small};
`;

const HistoryTh = styled.th`
    text-align: left;
    padding: 0.6rem 0.75rem;
    border-bottom: 1.5px solid ${(p) => p.theme.mutedText}40;
    color: ${(p) => p.theme.mutedText};
    text-transform: uppercase;
    letter-spacing: 0.06em;
    font-size: ${typography.sizes.labelTiny};
`;

const HistoryTd = styled.td`
    padding: 0.6rem 0.75rem;
    border-bottom: 1px solid ${(p) => p.theme.mutedText}20;
`;

type View = 'generate' | 'history';
type Mode = 'existing' | 'manual';
type SizePreset = 'a6' | '4x6in' | 'custom';
type Unit = 'mm' | 'in';

const SIZE_PRESETS_MM: Record<Exclude<SizePreset, 'custom'>, { width: number; height: number }> = {
    a6: { width: 105, height: 148 },
    '4x6in': { width: 101.6, height: 152.4 },
};

interface SpecimenListItem {
    sheet_id: number;
    scientific_name: string | null;
    collector_name: string | null;
    locality: string | null;
    country: string | null;
    collection_date: string | null;
    thumbnail_url: string | null;
    uploaded_by_name: string | null;
    created_at: string | null;
}

interface LabelsPageProps {
    specimens: SpecimenListItem[];
    preselectedSheetId: number | null;
}

interface HistoryItem {
    id: number;
    sheetId: number | null;
    speciesName: string | null;
    generatedByName: string | null;
    generatedAt: string | null;
    sizePreset: string;
    outputWidthMm: number;
    outputHeightMm: number;
}

type ExtraFieldKey = Exclude<LabelFieldKey, CanonicalFieldKey>;

const EXTRA_FIELD_ORDER: ExtraFieldKey[] = ['habitat', 'notes'];

const emptyExtraFields = (): Record<ExtraFieldKey, string> => ({ habitat: '', notes: '' });

export default function LabelsPage() {
    const { specimens, preselectedSheetId } = usePage().props as unknown as LabelsPageProps;
    const { t } = useTranslation();

    const [view, setView] = useState<View>('generate');
    const [history, setHistory] = useState<HistoryItem[]>([]);
    const [isHistoryLoading, setIsHistoryLoading] = useState(false);

    const [mode, setMode] = useState<Mode>('existing');
    const [isPickerOpen, setIsPickerOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [selectedSheetId, setSelectedSheetId] = useState<number | null>(null);
    const [fields, setFields] = useState<Record<CanonicalFieldKey, string>>(emptyFields());
    const [extraFields, setExtraFields] = useState<Record<ExtraFieldKey, string>>(emptyExtraFields());
    const [isLoadingFields, setIsLoadingFields] = useState(false);

    const [sizePreset, setSizePreset] = useState<SizePreset>('a6');
    const [unit, setUnit] = useState<Unit>('mm');
    const [customWidth, setCustomWidth] = useState(105);
    const [customHeight, setCustomHeight] = useState(148);

    const [templateStatus, setTemplateStatus] = useState<'checking' | 'ready' | 'missing'>('checking');
    const [isGenerating, setIsGenerating] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const templateBytesRef = useRef<ArrayBuffer | null>(null);

    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [isPreviewLoading, setIsPreviewLoading] = useState(false);
    const previewUrlRef = useRef<string | null>(null);

    // Fetched once and reused for both the live preview and the final
    // download — it's a small static file, no reason to refetch it on every
    // keystroke.
    useEffect(() => {
        let cancelled = false;

        fetch(TEMPLATE_URL)
            .then(async (res) => {
                if (!res.ok) throw new Error('template-missing');
                const buf = await res.arrayBuffer();
                if (cancelled) return;
                templateBytesRef.current = buf;
                setTemplateStatus('ready');
            })
            .catch(() => {
                if (!cancelled) setTemplateStatus('missing');
            });

        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        return () => {
            if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
        };
    }, []);

    useEffect(() => {
        if (view !== 'history') return;

        let cancelled = false;

        const load = async () => {
            setIsHistoryLoading(true);
            try {
                const res = await fetch('/api/labels/history', {
                    headers: { Accept: 'application/json' },
                    credentials: 'same-origin',
                });
                const data = (await res.json()) as { history: HistoryItem[] };
                if (!cancelled) setHistory(data.history);
            } finally {
                if (!cancelled) setIsHistoryLoading(false);
            }
        };

        void load();

        return () => {
            cancelled = true;
        };
    }, [view]);

    useEffect(() => {
        if (!isPickerOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsPickerOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isPickerOpen]);

    const visibleSpecimens = useMemo(() => {
        const normalized = query.trim().toLowerCase();
        if (!normalized) return specimens;

        return specimens.filter(
            (s) =>
                (s.scientific_name ?? '').toLowerCase().includes(normalized) ||
                (s.collector_name ?? '').toLowerCase().includes(normalized) ||
                (s.locality ?? '').toLowerCase().includes(normalized) ||
                (s.country ?? '').toLowerCase().includes(normalized),
        );
    }, [specimens, query]);

    const handleModeChange = (value: string) => {
        if (value !== 'existing' && value !== 'manual') return;
        setMode(value);
        setIsPickerOpen(false);
        setSelectedSheetId(null);
        setFields(emptyFields());
        setExtraFields(emptyExtraFields());
    };

    const handleSelectSpecimen = async (sheetId: number) => {
        setSelectedSheetId(sheetId);
        setIsLoadingFields(true);
        setIsPickerOpen(false);

        try {
            const res = await fetch(`/api/labels/sheets/${sheetId}`);
            const data = (await res.json()) as Partial<Record<LabelFieldKey, string>>;
            setFields({ ...emptyFields(), ...data });
            setExtraFields({
                habitat: data.habitat ?? '',
                notes: data.notes ?? '',
            });
        } finally {
            setIsLoadingFields(false);
        }
    };

    // Deep-link from a specimen's own page: pre-select it on the Generate
    // tab so the user lands straight on its fields instead of the picker.
    useEffect(() => {
        if (!preselectedSheetId) return;

        const load = async () => {
            await handleSelectSpecimen(preselectedSheetId);
        };

        void load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const outputSizeMm = useMemo(() => {
        if (sizePreset === 'custom') {
            return unit === 'in'
                ? { width: customWidth * 25.4, height: customHeight * 25.4 }
                : { width: customWidth, height: customHeight };
        }
        return SIZE_PRESETS_MM[sizePreset];
    }, [sizePreset, unit, customWidth, customHeight]);

    const allFieldValues = useMemo(() => ({ ...fields, ...extraFields }), [fields, extraFields]);

    // The template has one printed line each for "Locality:" and "Habitat:",
    // not separate lines for coordinates/elevation — so the form keeps all
    // four as distinct, independently editable fields, but what actually
    // gets drawn on the PDF combines them into "{locality}, {coordinates}"
    // and "{habitat}, {elevation}" respectively.
    const pdfFieldValues = useMemo(() => {
        const join = (...values: string[]) => values.map((v) => v.trim()).filter(Boolean).join(', ');
        return {
            ...allFieldValues,
            locality: join(fields.locality, fields.coordinates),
            habitat: join(extraFields.habitat, fields.elevation),
            // fields.collection_date is the reduced-ISO storage form
            // ("1985", "1985-06", "1985-06-19") the picker reads/writes -
            // fillHerbariumLabel draws field values verbatim, so without this
            // a year-only date would print as "1985-01-01" on the label
            // itself, the padded placeholder shown as if it were the real day.
            collection_date: formatCollectionDateForDisplay(fields.collection_date),
        };
    }, [allFieldValues, fields.locality, fields.coordinates, fields.elevation, fields.collection_date, extraFields.habitat]);

    // Live preview: regenerates a few hundred ms after the user stops typing
    // or changes the size, so it stays in sync with the form without
    // re-rendering on every keystroke (pdf-lib generation + a fresh blob URL
    // on every character would be wasteful and can flicker the iframe).
    useEffect(() => {
        if (templateStatus !== 'ready' || !templateBytesRef.current) return;

        const timeout = setTimeout(async () => {
            setIsPreviewLoading(true);
            try {
                const outputSizePt = {
                    width: mmToPt(outputSizeMm.width),
                    height: mmToPt(outputSizeMm.height),
                };

                const bytes = await fillHerbariumLabel({
                    templateBytes: templateBytesRef.current!,
                    fieldValues: pdfFieldValues,
                    coordinateMap: LABEL_COORDINATES,
                    outputSizePt,
                });

                const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
                const url = URL.createObjectURL(blob);

                if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
                previewUrlRef.current = url;
                setPreviewUrl(url);
            } finally {
                setIsPreviewLoading(false);
            }
        }, 400);

        return () => clearTimeout(timeout);
    }, [templateStatus, pdfFieldValues, outputSizeMm]);

    const handleDownload = async () => {
        if (!templateBytesRef.current) return;

        setError(null);
        setIsGenerating(true);

        try {
            const outputSizePt = {
                width: mmToPt(outputSizeMm.width),
                height: mmToPt(outputSizeMm.height),
            };

            const bytes = await fillHerbariumLabel({
                templateBytes: templateBytesRef.current,
                fieldValues: pdfFieldValues,
                coordinateMap: LABEL_COORDINATES,
                outputSizePt,
            });

            // pdf-lib's Uint8Array is typed against ArrayBufferLike, which TS 5.7's
            // stricter ArrayBufferView<ArrayBuffer> generic for BlobPart rejects at
            // the type level even though it's always a valid Blob part at runtime.
            const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `label-${fields.species ? fields.species.replace(/\s+/g, '_') : selectedSheetId ?? 'new'}.pdf`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(url);

            // Best-effort: the download already happened, so a logging
            // failure shouldn't surface as an error to the user.
            fetch('/api/labels/history', {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-XSRF-TOKEN': resolveXsrfCookie(),
                },
                credentials: 'same-origin',
                body: JSON.stringify({
                    sheet_id: selectedSheetId,
                    species_name: fields.species || null,
                    field_values: allFieldValues,
                    size_preset: sizePreset,
                    output_width_mm: outputSizeMm.width,
                    output_height_mm: outputSizeMm.height,
                }),
            }).catch(() => {});
        } catch {
            setError(t('labels.templateMissingDescription'));
        } finally {
            setIsGenerating(false);
        }
    };

    const canDownload = templateStatus === 'ready' && !isGenerating;

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                <Header>
                    <h1>{t('labels.pageTitle')}</h1>
                    <p>{t('labels.pageSubtitle')}</p>
                </Header>

                <SegmentedControl style={{ marginBottom: '1.5rem' }}>
                    <SegmentButton type="button" $active={view === 'generate'} onClick={() => setView('generate')}>
                        <FilePlus2 size={16} />
                        {t('labels.viewGenerate')}
                    </SegmentButton>
                    <SegmentButton type="button" $active={view === 'history'} onClick={() => setView('history')}>
                        <History size={16} />
                        {t('labels.viewHistory')}
                    </SegmentButton>
                </SegmentedControl>

                {view === 'generate' && (
                <>
                {templateStatus === 'missing' && (
                    <Alert variant="destructive" style={{ marginBottom: '1.5rem' }}>
                        <FileWarning />
                        <AlertTitle>{t('labels.templateMissingTitle')}</AlertTitle>
                        <AlertDescription>{t('labels.templateMissingDescription')}</AlertDescription>
                    </Alert>
                )}

                <GenerateLayout>
                <FormColumn>
                <Card $isColumn $gap="1.5rem" style={{ flex: 1 }}>
                    <SegmentedControl $inset>
                        <SegmentButton type="button" $active={mode === 'existing'} onClick={() => handleModeChange('existing')}>
                            <FileSearch size={16} />
                            {t('labels.modeExisting')}
                        </SegmentButton>
                        <SegmentButton type="button" $active={mode === 'manual'} onClick={() => handleModeChange('manual')}>
                            <PenLine size={16} />
                            {t('labels.modeManual')}
                        </SegmentButton>
                    </SegmentedControl>

                    {mode === 'existing' && (
                        <SpecimenRow>
                            {selectedSheetId === null ? (
                                <EmptyStateText style={{ textAlign: 'left' }}>
                                    {t('labels.noSpecimenSelected')}
                                </EmptyStateText>
                            ) : (
                                <div>
                                    <div style={{ fontWeight: 700 }}>{fields.species || t('common.unknown')}</div>
                                    <div style={{ fontSize: typography.sizes.small, opacity: 0.7 }}>
                                        {fields.collector || t('common.unknown')}
                                    </div>
                                </div>
                            )}
                            <SecondaryButton type="button" onClick={() => setIsPickerOpen(true)}>
                                {selectedSheetId === null ? t('labels.chooseSpecimen') : t('labels.changeSelection')}
                            </SecondaryButton>
                        </SpecimenRow>
                    )}

                    {(mode === 'manual' || selectedSheetId !== null) && (
                        <>
                            <CardTitle $tone="accent">{t('labels.detailsTitle')}</CardTitle>

                            <SheetFieldsForm
                                values={fields}
                                disabled={isLoadingFields}
                                idPrefix="label-field"
                                excludeKeys={LABEL_PAGE_EXCLUDED_FIELDS}
                                onChange={(key, value) => setFields((prev) => ({ ...prev, [key]: value }))}
                            />

                            <div className="grid gap-4 sm:grid-cols-2">
                                {EXTRA_FIELD_ORDER.map((key) => (
                                    <div key={key} className="flex flex-col gap-1.5">
                                        <Label htmlFor={`label-field-${key}`}>{t(`labels.${key}Label`)}</Label>
                                        <textarea
                                            id={`label-field-${key}`}
                                            rows={2}
                                            disabled={isLoadingFields}
                                            value={extraFields[key]}
                                            onChange={(e) =>
                                                setExtraFields((prev) => ({ ...prev, [key]: e.target.value }))
                                            }
                                            className="border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 flex w-full min-w-0 resize-y rounded-md border bg-transparent px-3 py-1.5 text-base shadow-xs outline-none transition-[color,box-shadow] focus-visible:ring-[3px] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm dark:border-white/25 dark:bg-white/5"
                                        />
                                    </div>
                                ))}
                            </div>
                        </>
                    )}

                    <CardTitle $tone="accent">{t('labels.sizeTitle')}</CardTitle>

                    <SizeSelect
                        aria-label={t('labels.sizeTitle')}
                        value={sizePreset}
                        onChange={(e) => setSizePreset(e.target.value as SizePreset)}
                    >
                        <option value="a6">{t('labels.sizePresetA6')}</option>
                        <option value="4x6in">{t('labels.sizePreset4x6')}</option>
                        <option value="custom">{t('labels.sizePresetCustom')}</option>
                    </SizeSelect>

                    {sizePreset === 'custom' && (
                        <div style={{ display: 'flex', gap: '1rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                                <Label htmlFor="label-size-width">{t('labels.width')}</Label>
                                <Input
                                    id="label-size-width"
                                    type="number"
                                    min={1}
                                    step="0.1"
                                    value={customWidth}
                                    onChange={(e) => setCustomWidth(Number(e.target.value))}
                                    style={{ width: '8rem' }}
                                    className="dark:border-white/25 dark:bg-white/5"
                                />
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                                <Label htmlFor="label-size-height">{t('labels.height')}</Label>
                                <Input
                                    id="label-size-height"
                                    type="number"
                                    min={1}
                                    step="0.1"
                                    value={customHeight}
                                    onChange={(e) => setCustomHeight(Number(e.target.value))}
                                    style={{ width: '8rem' }}
                                    className="dark:border-white/25 dark:bg-white/5"
                                />
                            </div>
                            <FilterBar style={{ marginBottom: 0 }}>
                                <CardPill $active={unit === 'mm'} onClick={() => setUnit('mm')}>
                                    {t('labels.unitMm')}
                                </CardPill>
                                <CardPill $active={unit === 'in'} onClick={() => setUnit('in')}>
                                    {t('labels.unitIn')}
                                </CardPill>
                            </FilterBar>
                        </div>
                    )}
                </Card>
                </FormColumn>

                <PreviewColumn>
                <Card $isColumn $gap="0.75rem" style={{ flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
                        <CardTitle $tone="accent">{t('labels.previewTitle')}</CardTitle>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                            {isPreviewLoading && (
                                <LoadingIndicator
                                    variant="inline"
                                    label={t('labels.previewUpdating')}
                                />
                            )}
                            <PrimaryButton
                                type="button"
                                onClick={handleDownload}
                                disabled={!canDownload}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', width: 'fit-content', padding: '0.5rem 1rem' }}
                            >
                                <Download size={16} />
                                {isGenerating ? t('labels.generating') : t('labels.generate')}
                            </PrimaryButton>
                        </div>
                    </div>

                    {templateStatus === 'ready' ? (
                        previewUrl ? (
                            <PreviewFrame src={previewUrl} title={t('labels.previewTitle')} />
                        ) : (
                            <PreviewPlaceholder>
                                <LoadingIndicator label={t('labels.previewUpdating')} />
                            </PreviewPlaceholder>
                        )
                    ) : templateStatus === 'checking' ? (
                        <PreviewPlaceholder>
                            <LoadingIndicator label={t('labels.previewUpdating')} />
                        </PreviewPlaceholder>
                    ) : (
                        <PreviewPlaceholder>
                            <EmptyStateText>{t('labels.templateMissingDescription')}</EmptyStateText>
                        </PreviewPlaceholder>
                    )}
                </Card>

                {error && (
                    <Alert variant="destructive" style={{ marginBottom: '1.5rem' }}>
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}
                </PreviewColumn>
                </GenerateLayout>

                {isPickerOpen && (
                    <ModalOverlay onClick={() => setIsPickerOpen(false)}>
                        <ModalContent
                            role="dialog"
                            aria-modal="true"
                            aria-label={t('labels.chooseSpecimenTitle')}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <ModalClose type="button" aria-label={t('common.close')} onClick={() => setIsPickerOpen(false)}>
                                <X size={20} />
                            </ModalClose>
                            <CardTitle $tone="accent">{t('labels.chooseSpecimenTitle')}</CardTitle>

                            <SearchField>
                                <Search size={16} />
                                <input
                                    type="text"
                                    autoFocus
                                    placeholder={t('labels.searchPlaceholder')}
                                    value={query}
                                    onChange={(e) => setQuery(e.target.value)}
                                />
                                {query && (
                                    <SearchClearButton
                                        type="button"
                                        onClick={() => setQuery('')}
                                        aria-label={t('labels.clearSearch')}
                                    >
                                        <X size={14} />
                                    </SearchClearButton>
                                )}
                            </SearchField>

                        {visibleSpecimens.length === 0 ? (
                            <EmptyStateText>{t('labels.noResults')}</EmptyStateText>
                        ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '22rem', overflowY: 'auto' }}>
                                {visibleSpecimens.map((s) => (
                                    <SpecimenRow key={s.sheet_id}>
                                        <div>
                                            <div style={{ fontWeight: 700 }}>{s.scientific_name ?? t('common.unknown')}</div>
                                            <div style={{ fontSize: typography.sizes.small, opacity: 0.7 }}>
                                                {t('labels.uploadedBy', { name: s.uploaded_by_name ?? t('labels.unknownUploader') })}
                                                {s.created_at
                                                    ? ` · ${t('labels.addedOn', { date: new Date(s.created_at).toLocaleDateString() })}`
                                                    : ''}
                                            </div>
                                        </div>
                                        <SmallPrimaryButton type="button" onClick={() => handleSelectSpecimen(s.sheet_id)}>
                                            {t('labels.useSpecimen')}
                                        </SmallPrimaryButton>
                                    </SpecimenRow>
                                ))}
                            </div>
                        )}
                        </ModalContent>
                    </ModalOverlay>
                )}
                </>
                )}

                {view === 'history' && (
                    <Card $isColumn $gap="1rem" style={{ marginBottom: '1.5rem' }}>
                        <CardTitle $tone="accent">{t('labels.historyTitle')}</CardTitle>

                        {isHistoryLoading ? (
                            <LoadingIndicator label={t('labels.previewUpdating')} />
                        ) : history.length === 0 ? (
                            <EmptyStateText>{t('labels.historyEmpty')}</EmptyStateText>
                        ) : (
                            <div style={{ overflowX: 'auto' }}>
                                <HistoryTable>
                                    <thead>
                                        <tr>
                                            <HistoryTh>{t('labels.historyColGeneratedAt')}</HistoryTh>
                                            <HistoryTh>{t('labels.historyColSpecimen')}</HistoryTh>
                                            <HistoryTh>{t('labels.historyColGeneratedBy')}</HistoryTh>
                                            <HistoryTh>{t('labels.historyColSize')}</HistoryTh>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {history.map((item) => (
                                            <tr key={item.id}>
                                                <HistoryTd>
                                                    {item.generatedAt ? new Date(item.generatedAt).toLocaleString() : '—'}
                                                </HistoryTd>
                                                <HistoryTd>{item.speciesName ?? t('labels.historyManualEntry')}</HistoryTd>
                                                <HistoryTd>{item.generatedByName ?? t('common.unknown')}</HistoryTd>
                                                <HistoryTd>
                                                    {Math.round(item.outputWidthMm)} × {Math.round(item.outputHeightMm)} mm
                                                </HistoryTd>
                                            </tr>
                                        ))}
                                    </tbody>
                                </HistoryTable>
                            </div>
                        )}
                    </Card>
                )}

                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
