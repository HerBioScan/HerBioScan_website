import { router, usePage } from '@inertiajs/react';
import {
    ImagePlus,
    Scan,
    Plus,
    Minus,
    X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { BackLink } from '@/components/back-link';
import { useBackTarget } from '@/hooks/use-back-target';
import { useImagePanZoom } from '@/hooks/use-image-pan-zoom';
import { useUnsavedWarning } from '@/hooks/use-unsaved-warning';
import { withFrom } from '@/lib/backNavigation';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { CollectionDatePicker } from '@/components/CollectionDatePicker';
import { CountryPicker } from '@/components/CountryPicker';
import { EditingPicker } from '@/components/editing-picker';
import { UploadIconBadge } from '@/components/upload-icon-badge';
import { parseDecimalCoordinates } from '@/lib/coordinates';
import { resolveXsrfCookie } from '@/lib/csrf';
import { emptyFields, FIELD_ORDER } from '@/lib/herbariumFields';
import type { CanonicalFieldKey } from '@/lib/herbariumFields';
import { useTranslation } from '@/lib/i18n';
import {
    GlassCard,
    MainContent,
    PageContainer,
    PageHeader as Header,
    ResetZoomButton,
    ZoomButton,
    typography,
} from '@/styles/shared';

// Lazy: CoordinatePicker pulls in leaflet + the bundled world-atlas basemap
// data (~450KB gzip, see herbarium_digitisation/resources/js/pages/user/
// map.tsx's LocalBasemap for why that's bundled rather than a tile server).
// A static import here would force every visit to this page to eagerly
// fetch that, even for someone who never opens the editor - this way it
// only loads the first time the coordinates field actually renders.
const CoordinatePicker = React.lazy(() => import('@/components/CoordinatePicker'));

type ImageVersion = 'original' | 'concat';

function pickDefaultVersion(
    hasOriginal: boolean,
    hasConcat: boolean,
): ImageVersion {
    return hasOriginal || !hasConcat ? 'original' : 'concat';
}

type AnnotationDetail = {
    id: number;
    herbariumSheetId?: number | null;
    sourceImageId?: number | null;
    sourceFilename: string | null;
    title: string | null;
    rawOcrText: string;
    editedDetails: Record<string, string>;
    originalImageUrl: string | null;
    concatImageUrl: string | null;
};

type PageProps = {
    openAnnotation?: AnnotationDetail | null;
    jobId?: string | null;
    jobName?: string | null;
    jobStage?: 'pending_start' | 'in_progress' | 'in_review' | 'completed' | 'failed' | null;
    view?: 'catalogue' | 'pending';
    preselect?: { sheet_id: number; plant_id: number; scientific_name: string; sheets_count: number } | null;
};

const MenuDescription = styled.p`
    font-size: ${typography.sizes.small};
    color: ${(p) => p.theme.mutedText};
    margin: 0;
    line-height: 1.5;
`;

const LayoutGrid = styled.div`
    display: flex;
    gap: 2rem;
    align-items: flex-start;
    flex-wrap: wrap;
`;

// Both columns share this fixed height so the specimen image and the
// annotation form always line up exactly - the form's content (title, raw
// OCR text, structured fields) is usually far taller than the image, so it
// scrolls internally instead of stretching the row to match it.
const EDITOR_PANEL_HEIGHT = '41rem';

const LeftColumn = styled(GlassCard)`
    flex: 1;
    min-width: 320px;
    height: ${EDITOR_PANEL_HEIGHT};
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
`;

const RightColumn = styled(GlassCard)`
    flex: 1.2;
    min-width: 360px;
    height: ${EDITOR_PANEL_HEIGHT};
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
`;

// Editor card headings - same look as digitisation1's DetailsTitle.
const EditorSectionTitle = styled.h2`
    text-align: center;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    color: ${(p) => p.theme.mutedText};
    text-transform: uppercase;
    letter-spacing: 0.3em;
    margin: 0 0 1.25rem;
`;

// Same look as digitisation1's SaveButton.
const SaveButton = styled.button`
    width: 100%;
    background: ${(p) => p.theme.secondaryGreen};
    color: white;
    padding: 1rem;
    border-radius: 0.75rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.2em;
    font-size: ${typography.sizes.small};
    border: none;
    cursor: pointer;
    box-shadow: 0 10px 15px -3px rgba(93, 115, 86, 0.3);
    transition: background 0.2s;

    &:hover:not(:disabled) {
        background: ${(p) => p.theme.accent};
    }

    &:disabled {
        opacity: 0.6;
        cursor: not-allowed;
    }
`;

const RawTextArea = styled.textarea`
    width: 100%;
    min-height: 340px;
    resize: vertical;
    padding: 0.6rem 0.85rem;
    border-radius: 0.6rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    background: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    font-size: ${typography.sizes.small};
    line-height: 1.5;
    outline: none;
    box-sizing: border-box;

    &:focus {
        border-color: ${(p) => p.theme.accent};
    }
`;

const ImageStage = styled.div`
    position: relative;
    flex: 1;
    min-height: 0;
    background: ${(p) => p.theme.background};
    border-radius: 1rem;
    border: 1px solid ${(p) => p.theme.mutedText}20;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
`;

const StageImage = styled.img<{
    $scale: number;
    $x: number;
    $y: number;
    $isDragging: boolean;
}>`
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    transform: ${({ $scale, $x, $y }) =>
        `translate(${$x}px, ${$y}px) scale(${$scale})`};
    transform-origin: center;
    transition: ${({ $isDragging }) =>
        $isDragging ? 'none' : 'transform 0.2s ease-out'};
    cursor: ${({ $scale }) => ($scale > 1 ? 'grab' : 'default')};

    &:active {
        cursor: ${({ $scale }) => ($scale > 1 ? 'grabbing' : 'default')};
    }
`;

const UploadPrompt = styled.button`
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.6rem;
    padding: 2rem 2.5rem;
    border: 2px dashed ${(p) => p.theme.mutedText}40;
    border-radius: 1rem;
    background: transparent;
    color: ${(p) => p.theme.mutedText};
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    cursor: pointer;
    transition: border-color 0.2s, color 0.2s;

    &:hover {
        border-color: ${(p) => p.theme.accent};
        color: ${(p) => p.theme.accent};
    }
`;

const ZoomControls = styled.div`
    position: absolute;
    top: 0.75rem;
    left: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    z-index: 15;
`;

const ImageToolbar = styled.div`
    position: absolute;
    top: 0.75rem;
    right: 0.75rem;
    display: flex;
    gap: 0.5rem;
    z-index: 15;
`;

const ToolbarButton = styled.button`
    width: 2.2rem;
    height: 2.2rem;
    background: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    border: 1px solid ${(p) => p.theme.mutedText}40;
    border-radius: 0.5rem;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);

    &:hover {
        border-color: ${(p) => p.theme.accent};
        color: ${(p) => p.theme.accent};
    }
`;

const RemoveToolbarButton = styled(ToolbarButton)`
    &:hover {
        background: #fee2e2;
        color: #991b1b;
        border-color: #fecaca;
    }
`;

const VersionToggleRow = styled.div`
    position: absolute;
    bottom: 0.9rem;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    gap: 0.35rem;
    background: ${(p) => p.theme.cardBg};
    padding: 0.3rem;
    border-radius: 2rem;
    border: 1px solid ${(p) => p.theme.mutedText}30;
    box-shadow: 0 4px 10px rgba(0, 0, 0, 0.08);
    z-index: 15;
`;

const VersionPill = styled.button<{ $active: boolean }>`
    padding: 0.4rem 0.9rem;
    border-radius: 1.5rem;
    border: none;
    background: ${(p) => (p.$active ? p.theme.accent : 'transparent')};
    color: ${(p) => (p.$active ? '#fff' : p.theme.text)};
    font-size: ${typography.sizes.small};
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
`;

// Two fields per row, same as the label generator's field form
// (SheetFieldsForm.tsx's `grid gap-4 sm:grid-cols-2`) - short fields
// (genus, elevation, collection date...) no longer stretch across the
// whole column just because they were stacked one per row.
const FieldGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.9rem;
    margin-bottom: 1.5rem;

    /* CountryPicker renders a plain <input> (styled via whichever ancestor
       wraps it, same trick SheetFieldsForm.tsx relies on) rather than
       FieldInput, so it needs this descendant rule to match every other
       field here. */
    input {
        width: 100%;
        padding: 0.6rem 0.85rem;
        border-radius: 0.6rem;
        border: 1.5px solid ${(p) => p.theme.mutedText}40;
        background: ${(p) => p.theme.cardBg};
        color: ${(p) => p.theme.text};
        font-size: ${typography.sizes.small};
        outline: none;
        box-sizing: border-box;

        &:focus {
            border-color: ${(p) => p.theme.accent};
        }
    }
`;

// Suspense fallback while the lazy-loaded CoordinatePicker chunk is being
// fetched - matches the height of its own field+button row so the form
// doesn't jump once it's ready. The map itself (leaflet + bundled
// world-atlas basemap data) only loads afterwards, when its popup opens.
const MapPlaceholder = styled.div`
    height: 2.6rem;
    border-radius: 0.6rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    background: ${(p) => p.theme.cardBg};
`;

function MapLoadingPlaceholder() {
    return <MapPlaceholder />;
}

const FieldLabel = styled.label`
    display: block;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    color: ${(p) => p.theme.mutedText};
    text-transform: uppercase;
    letter-spacing: 0.06em;
    margin-bottom: 0.3rem;
`;

const FieldInput = styled.input`
    width: 100%;
    padding: 0.6rem 0.85rem;
    border-radius: 0.6rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    background: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    font-size: ${typography.sizes.small};
    outline: none;
    box-sizing: border-box;

    &:focus {
        border-color: ${(p) => p.theme.accent};
    }
`;

const StatusBanner = styled.div<{ $type: 'success' | 'error' }>`
    margin-top: 0.75rem;
    padding: 0.65rem 0.9rem;
    border-radius: 0.6rem;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    color: ${(p) => (p.$type === 'success' ? '#065f46' : '#991b1b')};
    background: ${(p) => (p.$type === 'success' ? '#d1fae5' : '#fee2e2')};
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
`;

const StatusBannerCloseBtn = styled.button`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    background: transparent;
    border: none;
    padding: 0;
    color: inherit;
    cursor: pointer;
    opacity: 0.7;

    &:hover {
        opacity: 1;
    }
`;

const EditingBanner = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.6rem 0.9rem;
    border-radius: 0.6rem;
    background: ${(p) => p.theme.background};
    font-size: ${typography.sizes.small};
    font-weight: 700;
    color: ${(p) => p.theme.text};
    margin-bottom: 1rem;

    button {
        border: none;
        background: transparent;
        color: ${(p) => p.theme.accent};
        font-weight: 800;
        cursor: pointer;
        font-size: ${typography.sizes.small};
    }
`;

export default function AdminAnnotate() {
    const { t } = useTranslation();
    const page = usePage<PageProps>();
    const backTarget = useBackTarget({
        href: '/manual-annotation',
        label: t('common.backTo', { page: t('nav.manualAnnotation') }),
    });
    // Set when the editor was opened from a specimen's gallery card (deep
    // link with ?sheet_id=) rather than the general annotations list — saving
    // with "Save & Update Sheet" marks the annotation done, which pushes the
    // edited fields back onto that herbarium_sheets row (see
    // AnnotationController::syncToHerbariumSheet()).
    const [linkedSheetId, setLinkedSheetId] = useState<number | null>(
        () => page.props.openAnnotation?.herbariumSheetId ?? null,
    );

    // Set when the editor was opened on an accepted image whose metadata is not in the catalogue yet:
    // "Save & Update Sheet" creates the sheet.
    const [sourceImageId, setSourceImageId] = useState<number | null>(
        () => page.props.openAnnotation?.sourceImageId ?? null,
    );

    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [sourceFilename, setSourceFilename] = useState('');
    const [title, setTitle] = useState('');
    const [rawText, setRawText] = useState('');
    const [fields, setFields] = useState<Record<CanonicalFieldKey, string>>(
        emptyFields(),
    );

    const [originalImageFile, setOriginalImageFile] = useState<File | null>(
        null,
    );
    const [originalImagePreview, setOriginalImagePreview] = useState<
        string | null
    >(null);
    const [removeExistingOriginalImage, setRemoveExistingOriginalImage] =
        useState(false);

    const [concatImageFile, setConcatImageFile] = useState<File | null>(null);
    const [concatImagePreview, setConcatImagePreview] = useState<
        string | null
    >(null);
    const [removeExistingConcatImage, setRemoveExistingConcatImage] =
        useState(false);

    const [activeImageVersion, setActiveImageVersion] =
        useState<ImageVersion>('original');

    const panZoom = useImagePanZoom();
    const { reset: resetZoom } = panZoom;

    const [isSaving, setIsSaving] = useState(false);
    const [statusMsg, setStatusMsg] = useState<{
        type: 'success' | 'error';
        text: string;
    } | null>(null);

    const originalImageInputRef = useRef<HTMLInputElement>(null);
    const concatImageInputRef = useRef<HTMLInputElement>(null);

    // What the editor held when it was loaded or last saved; anything different is unsaved work.
    const snapshot = () =>
        JSON.stringify([
            sourceFilename,
            title,
            rawText,
            fields,
            originalImageFile && [originalImageFile.name, originalImageFile.size],
            removeExistingOriginalImage,
            concatImageFile && [concatImageFile.name, concatImageFile.size],
            removeExistingConcatImage,
        ]);
    const savedSnapshot = useRef<string | null>(null);
    useEffect(() => {
        savedSnapshot.current = snapshot();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedId]);
    const leaveDialog = useUnsavedWarning(
        () =>
            savedSnapshot.current !== null &&
            snapshot() !== savedSnapshot.current,
        t('annotate.leaveWarning'),
    );

    useEffect(() => {
        resetZoom();
    }, [activeImageVersion, selectedId, resetZoom]);

    const handleOriginalImageChange = (
        event: React.ChangeEvent<HTMLInputElement>,
    ) => {
        const file = event.target.files?.[0];
        if (!file) return;

        setOriginalImageFile(file);
        setOriginalImagePreview(URL.createObjectURL(file));
        setRemoveExistingOriginalImage(false);
        setActiveImageVersion('original');
        if (originalImageInputRef.current) originalImageInputRef.current.value = '';
    };

    const removeOriginalImage = () => {
        setOriginalImageFile(null);
        setOriginalImagePreview(null);
        if (selectedId !== null) setRemoveExistingOriginalImage(true);
    };

    const handleConcatImageChange = (
        event: React.ChangeEvent<HTMLInputElement>,
    ) => {
        const file = event.target.files?.[0];
        if (!file) return;

        setConcatImageFile(file);
        setConcatImagePreview(URL.createObjectURL(file));
        setRemoveExistingConcatImage(false);
        setActiveImageVersion('concat');
        if (concatImageInputRef.current) concatImageInputRef.current.value = '';
    };

    const removeConcatImage = () => {
        setConcatImageFile(null);
        setConcatImagePreview(null);
        if (selectedId !== null) setRemoveExistingConcatImage(true);
    };

    const triggerActiveImageInput = () => {
        if (activeImageVersion === 'original') {
            originalImageInputRef.current?.click();
        } else {
            concatImageInputRef.current?.click();
        }
    };

    const handleRemoveActiveImage = () => {
        if (activeImageVersion === 'original') {
            removeOriginalImage();
        } else {
            removeConcatImage();
        }
    };

    const handleFieldChange = (key: CanonicalFieldKey, value: string) => {
        setFields((prev) => ({ ...prev, [key]: value }));
    };

    const applyAnnotationDetail = (detail: AnnotationDetail) => {
        setSelectedId(detail.id);
        setLinkedSheetId(detail.herbariumSheetId ?? null);
        setSourceImageId(detail.sourceImageId ?? null);
        setSourceFilename(detail.sourceFilename ?? '');
        setTitle(detail.title ?? '');
        setRawText(detail.rawOcrText);
        const loadedFields = emptyFields();
        FIELD_ORDER.forEach((key) => {
            loadedFields[key] = detail.editedDetails[key] ?? '';
        });
        setFields(loadedFields);
        setOriginalImageFile(null);
        setOriginalImagePreview(detail.originalImageUrl);
        setRemoveExistingOriginalImage(false);
        setConcatImageFile(null);
        setConcatImagePreview(detail.concatImageUrl);
        setRemoveExistingConcatImage(false);
        setActiveImageVersion(
            pickDefaultVersion(
                detail.originalImageUrl !== null,
                detail.concatImageUrl !== null,
            ),
        );
    };

    // A specimen deep-link (?sheet_id=) hands the annotation over as an
    // Inertia prop rather than something we fetch, so apply it once on mount.
    useEffect(() => {
        if (page.props.openAnnotation) {
            applyAnnotationDetail(page.props.openAnnotation);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleSave = async (options?: { markSaved?: boolean }) => {
        if (!rawText.trim()) {
            setStatusMsg({
                type: 'error',
                text: t('annotate.msg.rawRequired'),
            });
            return;
        }

        setIsSaving(true);
        setStatusMsg(null);

        const formData = new FormData();
        formData.append('raw_ocr_text', rawText);
        formData.append('source_filename', sourceFilename);
        formData.append('title', title);
        if (options?.markSaved) formData.append('status', 'saved');
        Object.entries(fields).forEach(([key, value]) => {
            formData.append(`edited_details[${key}]`, value);
        });

        if (originalImageFile) {
            formData.append('original_image', originalImageFile);
        } else if (removeExistingOriginalImage) {
            formData.append('remove_original_image', '1');
        }

        if (concatImageFile) {
            formData.append('concat_image', concatImageFile);
        } else if (removeExistingConcatImage) {
            formData.append('remove_concat_image', '1');
        }

        const csrfToken = resolveXsrfCookie();
        const url =
            selectedId !== null
                ? `/api/annotations/${selectedId}`
                : '/api/annotations';
        if (selectedId !== null) {
            formData.append('_method', 'PUT');
        }

        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'X-XSRF-TOKEN': csrfToken,
                },
                credentials: 'same-origin',
                body: formData,
            });

            const payload = await response.json().catch(() => ({}));

            if (!response.ok) {
                throw new Error(payload.message || t('annotate.msg.saveFailed'));
            }
            savedSnapshot.current = snapshot();

            if (sourceImageId !== null && options?.markSaved) {
                // Sheet created from an unsaved image: back to the job's sheets, where it now shows as saved.
                router.visit(
                    page.props.jobId
                        ? `/manual-annotation?job_id=${encodeURIComponent(page.props.jobId)}`
                        : '/manual-annotation?view=pending',
                );
            } else if (linkedSheetId !== null && options?.markSaved) {
                // Opened from a specimen's gallery card and the annotator
                // pushed the correction onto the live sheet — go back to
                // that sheet's own detail page rather than the catalogue.
                router.visit(withFrom(`/plant-details?sheet_id=${linkedSheetId}`));
            } else if (linkedSheetId !== null || sourceImageId !== null) {
                // Draft save only - stay in the editor so the annotator can
                // keep working instead of being bounced off the page.
                setStatusMsg({
                    type: 'success',
                    text: payload.message || t('annotate.msg.saved'),
                });
            }
        } catch (error) {
            setStatusMsg({
                type: 'error',
                text:
                    error instanceof Error
                        ? error.message
                        : t('annotate.msg.saveFailed'),
            });
        } finally {
            setIsSaving(false);
        }
    };

    const activePreview =
        activeImageVersion === 'original'
            ? originalImagePreview
            : concatImagePreview;

    return (
        <PageContainer>
            {leaveDialog}
            <AppSidebar />
            <MainContent $gap="2rem" $overflowY="auto">
                {page.props.openAnnotation && (
                    <BackLink href={backTarget.href}>{backTarget.label}</BackLink>
                )}
                <Header>
                    <h1>{t('annotate.title')}</h1>
                    <p>{t('annotate.subtitle')}</p>
                </Header>

                {!page.props.openAnnotation && <EditingPicker jobId={page.props.jobId} jobName={page.props.jobName} jobStage={page.props.jobStage} initialView={page.props.view} preselect={page.props.preselect} />}

                {page.props.openAnnotation && selectedId !== null && (
                    <EditingBanner>
                        <span>
                            {t('annotate.editor.editing')}
                            {sourceFilename ? ` — ${sourceFilename}` : ''}
                        </span>
                        <button type="button" onClick={() => router.visit('/manual-annotation')}>
                            {t('annotate.editor.chooseAnother')}
                        </button>
                    </EditingBanner>
                )}

                {page.props.openAnnotation && (
                <LayoutGrid>
                    <LeftColumn>
                        <EditorSectionTitle>{t('annotate.editor.specimenImage')}</EditorSectionTitle>

                        <ImageStage>
                            {activePreview ? (
                                <>
                                    <ZoomControls>
                                        <ZoomButton
                                            onClick={panZoom.zoomIn}
                                            title={t('annotate.zoomIn')}
                                            disabled={!panZoom.canZoomIn}
                                        >
                                            <Plus size={14} />
                                        </ZoomButton>
                                        <ZoomButton
                                            onClick={panZoom.zoomOut}
                                            title={t('annotate.zoomOut')}
                                            disabled={!panZoom.canZoomOut}
                                        >
                                            <Minus size={14} />
                                        </ZoomButton>
                                        <ResetZoomButton
                                            onClick={panZoom.reset}
                                            title={t('annotate.resetZoom')}
                                            aria-label={t('annotate.resetZoom')}
                                            disabled={panZoom.isDefault}
                                        >
                                            <Scan size={14} />
                                        </ResetZoomButton>
                                    </ZoomControls>

                                    <StageImage
                                        src={activePreview}
                                        alt={t('annotate.editor.imageAlt', {
                                            version:
                                                activeImageVersion === 'original'
                                                    ? t('annotate.editor.versionOriginal')
                                                    : t('annotate.editor.versionConcat'),
                                        })}
                                        $scale={panZoom.scale}
                                        $x={panZoom.position.x}
                                        $y={panZoom.position.y}
                                        $isDragging={panZoom.isDragging}
                                        {...panZoom.bind}
                                        style={panZoom.style}
                                    />
                                </>
                            ) : (
                                <UploadPrompt
                                    type="button"
                                    onClick={triggerActiveImageInput}
                                >
                                    <UploadIconBadge />
                                    {t('annotate.editor.uploadImage', {
                                        version:
                                            activeImageVersion === 'original'
                                                ? t('annotate.editor.versionOriginal')
                                                : t('annotate.editor.versionConcat'),
                                    })}
                                </UploadPrompt>
                            )}

                            <ImageToolbar>
                                <input
                                    type="file"
                                    hidden
                                    accept="image/*"
                                    onChange={handleOriginalImageChange}
                                    ref={originalImageInputRef}
                                />
                                <input
                                    type="file"
                                    hidden
                                    accept="image/*"
                                    onChange={handleConcatImageChange}
                                    ref={concatImageInputRef}
                                />
                                <ToolbarButton
                                    type="button"
                                    onClick={triggerActiveImageInput}
                                    title={
                                        activePreview
                                            ? t('annotate.editor.replaceImage')
                                            : t('annotate.editor.attachImage')
                                    }
                                >
                                    <ImagePlus size={16} />
                                </ToolbarButton>
                                {activePreview && (
                                    <RemoveToolbarButton
                                        type="button"
                                        onClick={handleRemoveActiveImage}
                                        title={t('annotate.editor.removeImage')}
                                    >
                                        <X size={16} />
                                    </RemoveToolbarButton>
                                )}
                            </ImageToolbar>

                            <VersionToggleRow>
                                <VersionPill
                                    type="button"
                                    $active={activeImageVersion === 'original'}
                                    onClick={() => setActiveImageVersion('original')}
                                >
                                    {t('annotate.editor.versionOriginal')}
                                    {originalImagePreview ? '' : t('annotate.editor.empty')}
                                </VersionPill>
                                <VersionPill
                                    type="button"
                                    $active={activeImageVersion === 'concat'}
                                    onClick={() => setActiveImageVersion('concat')}
                                >
                                    {t('annotate.editor.versionConcat')}
                                    {concatImagePreview ? '' : t('annotate.editor.empty')}
                                </VersionPill>
                            </VersionToggleRow>
                        </ImageStage>
                    </LeftColumn>

                    <RightColumn>
                        <EditorSectionTitle>{t('annotate.editor.titleLabel')}</EditorSectionTitle>
                        <FieldInput
                            type="text"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder={t('annotate.editor.titlePlaceholder')}
                            style={{ marginBottom: '1.25rem' }}
                        />

                        <EditorSectionTitle>{t('annotate.editor.rawOcr')}</EditorSectionTitle>

                        <RawTextArea
                            value={rawText}
                            onChange={(e) => setRawText(e.target.value)}
                            placeholder={t('annotate.editor.rawPlaceholder')}
                            style={{ marginBottom: '1.5rem' }}
                        />

                        <EditorSectionTitle>{t('annotate.editor.structured')}</EditorSectionTitle>

                        <FieldGrid>
                            {FIELD_ORDER.map((key) => (
                                <div key={key}>
                                    <FieldLabel htmlFor={`field-${key}`}>
                                        {t(`annotate.fields.${key}`)}
                                    </FieldLabel>
                                    {key === 'collection_date' ? (
                                        // Year/Month/Day selects, not free text - a label may only
                                        // show "June 1985" or even just "1985" (see
                                        // digitisation_pipeline's collection_date_formats.yaml), and
                                        // herbarium_sheets.collection_date is a real DATETIME column
                                        // with no partial-date type, so typing a full date here would
                                        // tempt a guessed day/month into looking like an observed one.
                                        // digitisation_pipeline's pass1_regex.py now locks this field
                                        // to "YYYY" / "YYYY-MM" / "YYYY-MM-DD" (see find_dates()) -
                                        // exactly what this picker reads and writes (lib/collectionDate.ts).
                                        <CollectionDatePicker
                                            idPrefix={`field-${key}`}
                                            value={fields[key]}
                                            onChange={(value) => handleFieldChange(key, value)}
                                        />
                                    ) : key === 'country' ? (
                                        // Searchable, constrained to Asia - see
                                        // CountryPicker.tsx for why a plain text
                                        // input isn't used here anymore.
                                        <CountryPicker
                                            idPrefix={`field-${key}`}
                                            value={fields[key]}
                                            onChange={(value) => handleFieldChange(key, value)}
                                        />
                                    ) : key === 'coordinates' ? (
                                        // Just the picker's own coords-display + "Pick on map"
                                        // row - no separate free-text input above it, that row
                                        // already shows the current value (CoordinatePicker.tsx).
                                        <>
                                            <React.Suspense fallback={<MapLoadingPlaceholder />}>
                                            <CoordinatePicker
                                                // Forces a fresh mount (and so the right initial
                                                // view) whenever the editor switches to a
                                                // different entry - MapContainer doesn't
                                                // recenter an already-mounted map just because
                                                // its lat/lng props change.
                                                key={`coord-${selectedId ?? 'new'}`}
                                                lat={parseDecimalCoordinates(fields.coordinates)?.lat ?? null}
                                                lng={parseDecimalCoordinates(fields.coordinates)?.lng ?? null}
                                                onPick={(lat, lng) =>
                                                    handleFieldChange(
                                                        'coordinates',
                                                        `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
                                                    )
                                                }
                                            />
                                            </React.Suspense>
                                            <MenuDescription style={{ marginTop: '0.35rem', fontSize: typography.sizes.small }}>
                                                {t('annotate.fields.coordinatesHint')}
                                            </MenuDescription>
                                        </>
                                    ) : (
                                        <FieldInput
                                            id={`field-${key}`}
                                            type="text"
                                            value={fields[key]}
                                            onChange={(e) =>
                                                handleFieldChange(key, e.target.value)
                                            }
                                        />
                                    )}
                                </div>
                            ))}
                        </FieldGrid>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                            <SaveButton
                                onClick={() => handleSave()}
                                disabled={isSaving}
                            >
                                {isSaving
                                    ? t('annotate.saving')
                                    : linkedSheetId !== null || sourceImageId !== null
                                      ? t('annotate.editor.saveDraft')
                                      : selectedId !== null
                                        ? t('annotate.editor.update')
                                        : t('annotate.editor.save')}
                            </SaveButton>

                            {(linkedSheetId !== null || sourceImageId !== null) && (
                                <SaveButton
                                    onClick={() => handleSave({ markSaved: true })}
                                    disabled={isSaving}
                                    style={{ background: '#166534' }}
                                    title={t('annotate.editor.updateSheetTitle')}
                                >
                                    {isSaving
                                        ? t('annotate.saving')
                                        : t('annotate.editor.saveAndUpdateSheet')}
                                </SaveButton>
                            )}
                        </div>

                        {statusMsg && (
                            <StatusBanner $type={statusMsg.type}>
                                <span>{statusMsg.text}</span>
                                <StatusBannerCloseBtn type="button" onClick={() => setStatusMsg(null)} aria-label={t('annotate.closeMessage')}>
                                    <X size={14} />
                                </StatusBannerCloseBtn>
                            </StatusBanner>
                        )}
                    </RightColumn>
                </LayoutGrid>
                )}

                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
