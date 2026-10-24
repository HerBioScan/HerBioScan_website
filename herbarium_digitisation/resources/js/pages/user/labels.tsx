import { usePage } from '@inertiajs/react';
import { Download, FileWarning, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { SheetFieldsForm } from '@/components/SheetFieldsForm';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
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
    MainContent,
    PageContainer,
    PageHeader as Header,
    PrimaryButton,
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
    padding: 0.6rem 0.9rem;
    border-radius: 0.6rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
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
    const { specimens } = usePage().props as unknown as LabelsPageProps;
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

                <ToggleGroup
                    type="single"
                    variant="outline"
                    value={view}
                    onValueChange={(v) => v && setView(v as View)}
                    style={{ marginBottom: '1.5rem' }}
                >
                    <ToggleGroupItem value="generate">{t('labels.viewGenerate')}</ToggleGroupItem>
                    <ToggleGroupItem value="history">{t('labels.viewHistory')}</ToggleGroupItem>
                </ToggleGroup>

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
                <Card $isColumn $gap="1.5rem" $surface="sidebar" style={{ flex: 1 }}>
                    <ToggleGroup
                        type="single"
                        variant="outline"
                        value={mode}
                        onValueChange={(v) => v && handleModeChange(v)}
                    >
                        <ToggleGroupItem value="existing">{t('labels.modeExisting')}</ToggleGroupItem>
                        <ToggleGroupItem value="manual">{t('labels.modeManual')}</ToggleGroupItem>
                    </ToggleGroup>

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
                            <Button type="button" variant="outline" size="sm" onClick={() => setIsPickerOpen(true)}>
                                {selectedSheetId === null ? t('labels.chooseSpecimen') : t('labels.changeSelection')}
                            </Button>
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

                    <Select value={sizePreset} onValueChange={(v) => setSizePreset(v as SizePreset)}>
                        <SelectTrigger style={{ width: '16rem' }}>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="a6">{t('labels.sizePresetA6')}</SelectItem>
                            <SelectItem value="4x6in">{t('labels.sizePreset4x6')}</SelectItem>
                            <SelectItem value="custom">{t('labels.sizePresetCustom')}</SelectItem>
                        </SelectContent>
                    </Select>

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
                            <ToggleGroup
                                type="single"
                                variant="outline"
                                value={unit}
                                onValueChange={(v) => v && setUnit(v as Unit)}
                            >
                                <ToggleGroupItem value="mm">{t('labels.unitMm')}</ToggleGroupItem>
                                <ToggleGroupItem value="in">{t('labels.unitIn')}</ToggleGroupItem>
                            </ToggleGroup>
                        </div>
                    )}
                </Card>
                </FormColumn>

                <PreviewColumn>
                <Card $isColumn $gap="0.75rem" $surface="sidebar" style={{ marginBottom: '1.5rem', flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
                        <CardTitle $tone="accent">{t('labels.previewTitle')}</CardTitle>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                            {isPreviewLoading && (
                                <span style={{ fontSize: typography.sizes.small, opacity: 0.6 }}>
                                    {t('labels.previewUpdating')}
                                </span>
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
                                <EmptyStateText>{t('labels.previewUpdating')}</EmptyStateText>
                            </PreviewPlaceholder>
                        )
                    ) : templateStatus === 'checking' ? (
                        <PreviewPlaceholder>
                            <EmptyStateText>{t('labels.previewUpdating')}</EmptyStateText>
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

                <Dialog open={isPickerOpen} onOpenChange={setIsPickerOpen}>
                    <DialogContent className="sm:max-w-3xl">
                        <DialogHeader>
                            <DialogTitle>{t('labels.chooseSpecimenTitle')}</DialogTitle>
                        </DialogHeader>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <Search size={16} />
                            <Input
                                type="text"
                                placeholder={t('labels.searchPlaceholder')}
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                className="dark:border-white/25 dark:bg-white/5"
                            />
                        </div>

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
                                        <Button type="button" size="sm" onClick={() => handleSelectSpecimen(s.sheet_id)}>
                                            {t('labels.useSpecimen')}
                                        </Button>
                                    </SpecimenRow>
                                ))}
                            </div>
                        )}
                    </DialogContent>
                </Dialog>
                </>
                )}

                {view === 'history' && (
                    <Card $isColumn $gap="1rem" $surface="sidebar" style={{ marginBottom: '1.5rem' }}>
                        <CardTitle $tone="accent">{t('labels.historyTitle')}</CardTitle>

                        {isHistoryLoading ? (
                            <EmptyStateText>{t('labels.previewUpdating')}</EmptyStateText>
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
