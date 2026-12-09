import { router, usePage } from '@inertiajs/react';
import { Columns2, Minus, Plus, RotateCcw, Scan } from 'lucide-react';
import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { BackLink } from '@/components/back-link';
import { CollectionDatePicker } from '@/components/CollectionDatePicker';
import { CountryPicker } from '@/components/CountryPicker';
import { LoadingIndicator, LoadingSkeleton } from '@/components/loading-indicator';
import { useNoImageFallback } from '@/components/no-image';
import { SpeciesPicker } from '@/components/SpeciesPicker';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { WorkflowStepper } from '@/components/workflow-stepper';
import { useImagePanZoom } from '@/hooks/use-image-pan-zoom';
import { useProgressiveImage } from '@/hooks/use-progressive-image';
import { parseDecimalCoordinates } from '@/lib/coordinates';
import { resolveXsrfCookie } from '@/lib/csrf';
import { formatDisplayDateTime } from '@/lib/formatDisplayDateTime';
import { formatElapsedDuration } from '@/lib/formatElapsedDuration';
import { useTranslation } from '@/lib/i18n';
import type { TranslationKey } from '@/lib/i18n';
import {
    buildMainWorkflowProgress,
    normalizeWorkflowStatus,
} from '@/lib/workflow-progress';
import {
    PageContainer,
    MainContent,
    ContentWrapper,
    PageHeader as Header,
    PrimaryButton,
    ResetZoomButton,
    ZoomButton,
    typography,
    selectChevron,
} from '@/styles/shared';

// Lazy: CoordinatePicker pulls in leaflet + the bundled world-atlas basemap
// data (~450KB gzip, see components/CoordinateMapModal.tsx) - a static
// import here would force every visit to this review page to eagerly fetch
// that, even for someone who never opens the map popup.
const CoordinatePicker = React.lazy(() => import('@/components/CoordinatePicker'));

type OcrImageResult = {
    image_id: number;
    original_filename: string;
    stored_path: string;
    preview_url?: string;
    full_url?: string;
    cc_status?: string | null;
    cc_decision?: 'corrected' | 'skipped' | 'failed' | null;
    corrected_preview_url?: string | null;
    ocr_status: string;
    // Raw OCR string saved by OcrJobStateService from the pipeline callback.
    // Null when the image hasn't been processed yet.
    ocr_text?: string | null;
    llm_verified: Record<string, unknown>;
    editable_details?: EditableDetails;
    exif_orientation?: number | null;
    normalized_rotation?: number | null;
    effective_rotation?: number | null;
    herbarium_sheet_id?: number | null;
};

type OcrResultsResponse = {
    job_id: string;
    status: string;
    iqc_status: string;
    ocr_status: string;
    ocr_progress_step: string | null;
    ocr_error_message: string | null;
    ocr_started_at: string | null;
    ocr_completed_at: string | null;
    ocr_failed_at: string | null;
    herbascan_status: string;
    herbascan_progress_step: string | null;
    uploaded_images_count: number;
    accepted_images_count: number;
    rejected_images_count: number;
    herbascan_started_at: string | null;
    herbascan_completed_at: string | null;
    herbascan_failed_at: string | null;
    // Every accepted sheet saved to the catalogue / sheets still waiting on a segmentation review.
    has_imported_results?: boolean;
    segmentation_unreviewed_count?: number;
    images: OcrImageResult[];
};

type PersistedMeasurement = {
    measurement_id: number;
    component_name: string | null;
    component_type: string | null;
    perimeter: number | null;
    area: number | null;
    bbox_min_long_side: number | null;
    bbox_min_short_side: number | null;
    units: number | null;
    conversion_factor: number | null;
    aspect_ratio: string | null;
    source_filename?: string | null;
    // Review state of this row's segmentation: pending | confirmed | edited | deleted; null = no component.
    review_status?: string | null;
};

type SegmentationArtifact = {
    // Detector class (leaf_whole / leaf_partial / leaflet / ...) resolved by the server
    component_class?: string | null;
    // leaf_name of the component this crop was cut from; matches a measurement's component_name
    component_name?: string | null;
    artifact_id: number;
    source_path: string;
    kind: string | null;
    media_type: string | null;
    mime_type: string | null;
    size_bytes: number | null;
    storage_status: string;
    preview_url: string | null;
};

type PersistedOutputsResponse = {
    job_id: string;
    herbascan_status: string;
    results_imported_at: string | null;
    measurements: PersistedMeasurement[];
    segmentation_artifacts: SegmentationArtifact[];
    // Non-leaf organs (flowers, fruit, buds, ...) from Segmentation/PlantComponents/
    plant_component_artifacts?: SegmentationArtifact[];
    // url is null unless the signed-in user may open the segmentation review for this job.
    segmentation_review?: {
        sheets_total: number;
        sheets_unreviewed: number;
        url: string | null;
    };
};

type EditableDetails = Record<string, string>;
type CanonicalOcrDetailKey =
    | 'species'
    | 'genus'
    | 'family'
    | 'vernacular_name'
    | 'country'
    | 'region'
    | 'locality'
    | 'elevation'
    | 'coordinates'
    | 'institution'
    | 'collector'
    | 'collection_date';

type LinkedLeafComponent = {
    artifact: SegmentationArtifact;
    measurement: PersistedMeasurement | null;
};

type SegmentationGroup = {
    key: string;
    title: string;
    components: LinkedLeafComponent[];
};

const NUMBER_FORMATTER = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
});

const STALL_TIMEOUT_MS = 10 * 60 * 1000;

const OCR_DETAIL_ALIASES: Record<CanonicalOcrDetailKey, string[]> = {
    species: ['species', 'scientific_name', 'taxon', 'taxon_name'],
    genus: ['genus'],
    family: ['family'],
    vernacular_name: ['vernacular_name', 'vernacular', 'common_name', 'local_name'],
    country: ['country'],
    region: ['region', 'state', 'province'],
    locality: ['locality', 'location', 'place'],
    elevation: ['elevation', 'altitude'],
    coordinates: [
        'coordinates',
        'coordinate',
        'lat_long',
        'latitude_longitude',
        'gps',
    ],
    institution: [
        'institution',
        'institution_code',
        'herbarium',
        'herbarium_code',
    ],
    collector: ['collector', 'collector_name', 'collected_by'],
    collection_date: [
        'collection_date',
        'collectiondate',
        'collection date',
        'date_collected',
        'collected_on',
    ],
};

const OCR_FIELD_DISPLAY_ORDER: CanonicalOcrDetailKey[] = [
    'species',
    'genus',
    'family',
    'vernacular_name',
    'country',
    'region',
    'locality',
    'elevation',
    'coordinates',
    'institution',
    'collector',
    'collection_date',
];

const OCR_META_DETAIL_KEYS = new Set([
    'field_validation',
    'confidence',
    'raw_output',
    'raw_structured_output',
    'results',
    'edited_details',
]);

// Shimmer placeholder bar: the shared skeleton, a text-line tall.
const SkeletonBar = LoadingSkeleton;

const StatusPanel = styled.section`
    background: ${(props) => props.theme.cardBg};
    border-radius: 1rem;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    padding: 1rem 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    margin-bottom: 1.5rem;
`;

const StatusPanelBody = styled.div`
    display: grid;
    grid-template-columns: 1fr 1.3fr auto;
    gap: 2rem;
    align-items: start;

    @media (max-width: 900px) {
        grid-template-columns: 1fr;
    }
`;

const DetailsTable = styled.div`
    display: grid;
    grid-template-columns: auto 1fr;
    column-gap: 1rem;
    row-gap: 0.5rem;
`;

const RunDetailsTable = styled.div`
    display: flex;
    flex-direction: column;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    border-radius: 0.65rem;
    overflow: hidden;
    margin-left: 1.25rem;

    @media (max-width: 900px) {
        margin-left: 0;
    }
`;

const RunDetailRow = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    padding: 0.55rem 0.9rem;
    border-bottom: 1px solid ${(props) => props.theme.mutedText}20;
    background: ${(props) => props.theme.background};

    &:last-child {
        border-bottom: none;
    }

    label {
        font-size: ${typography.sizes.small};
        font-weight: 800;
        color: ${(props) => props.theme.mutedText};
        text-transform: uppercase;
        letter-spacing: 0.06em;
        white-space: nowrap;
    }
`;

const RunDetailValue = styled.span<{ $color?: string }>`
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    text-align: right;
    color: ${(props) => props.$color ?? props.theme.text};
`;

const RunDetailHead = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
`;

const RunDetailMeta = styled.span`
    font-size: ${typography.sizes.small};
    color: ${(props) => props.theme.mutedText};
`;

const GalleryColumn = styled.div<{ $divided?: boolean }>`
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.6rem;
    width: 11rem;
    text-align: left;

    ${(props) =>
        props.$divided
            ? `
        border-left: 1px solid ${props.theme.mutedText}30;
        padding-left: 1.25rem;

        @media (max-width: 900px) {
            border-left: none;
            padding-left: 0;
        }
    `
            : ''}
`;


const SaveReminderText = styled.p`
    margin: 0;
    font-size: ${typography.sizes.small};
    line-height: 1.4;
    color: ${(props) => props.theme.mutedText};
`;

const InfoRow = styled.div`
    display: contents;

    label {
        font-size: ${typography.sizes.small};
        font-weight: 800;
        color: ${(props) => props.theme.mutedText};
        text-transform: uppercase;
        letter-spacing: 0.06em;
        white-space: nowrap;
        align-self: baseline;
    }

    span {
        font-size: ${typography.sizes.small};
        color: ${(props) => props.theme.text};
        align-self: baseline;
    }
`;

const StepperCard = styled.section`
    background: ${(props) => props.theme.cardBg};
    border-radius: 1rem;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    padding: 0.85rem 1.25rem;
    margin-bottom: 1.5rem;
`;

const LayoutGrid = styled.div`
    display: flex;
    gap: 2rem;
    flex: 1;
    min-height: 0;
    width: 100%;
    padding-bottom: 2rem;
`;

const PreviewCard = styled.div`
    flex: 1;
    background: ${(props) => props.theme.cardBg};
    border-radius: 1.5rem;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    padding: 1.5rem;
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    align-self: flex-start;
`;

const ImageStage = styled.div`
    position: relative;
    flex: 0 0 auto;
    height: 580px;
    background: ${(props) => props.theme.background};
    border: 1px solid ${(props) => props.theme.mutedText}20;
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.02);
    border-radius: 1.25rem;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    container-type: size;
`;

const PlaceholderText = styled.p`
    color: ${(props) => props.theme.mutedText};
    font-weight: 800;
    font-size: ${typography.sizes.large};
    text-transform: uppercase;
    opacity: 0.2;
`;

const StageImage = styled.img<{
    $rotation: number;
    $scale: number;
    $x: number;
    $y: number;
    $isDragging: boolean;
}>`
    width: ${({ $rotation }) => ($rotation % 180 === 0 ? '100%' : '98cqh')};
    height: ${({ $rotation }) => ($rotation % 180 === 0 ? '100%' : '98cqw')};
    object-fit: contain;
    transform: ${({ $rotation, $scale, $x, $y }) =>
        `translate(${$x}px, ${$y}px) rotate(${$rotation}deg) scale(${$scale})`};
    transform-origin: center;
    transition: ${({ $isDragging }) =>
        $isDragging ? 'none' : 'transform 0.2s ease-out'};
    cursor: ${({ $scale }) => ($scale > 1 ? 'grab' : 'default')};
    border-radius: 0.75rem;

    &:active {
        cursor: ${({ $scale }) => ($scale > 1 ? 'grabbing' : 'default')};
    }
`;

const ZoomControls = styled.div`
    position: absolute;
    top: 1rem;
    left: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    z-index: 20;
`;

const ViewControls = styled.div`
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
`;

const AccentToggleGroup = styled(ToggleGroup)`
    border: 1px solid ${(props) => props.theme.accent};
    border-radius: 0.375rem;
    overflow: hidden;

    [data-slot='toggle-group-item'] {
        color: ${(props) => props.theme.accent};
        font-weight: ${typography.weights.bold};
    }

    [data-slot='toggle-group-item'][data-state='on'] {
        background: ${(props) => props.theme.accent};
        color: #fff;
    }
`;

const CompareButton = styled(ZoomButton)`
    width: auto;
    padding: 0 0.65rem;
    gap: 0.35rem;
    display: inline-flex;
    align-items: center;
    font-size: ${typography.sizes.small};
    font-weight: ${typography.weights.bold};
`;

const CompareDialog = styled.div`
    width: min(1400px, 96vw);
    max-height: 94vh;
    background: ${(props) => props.theme.cardBg};
    border-radius: 1rem;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    box-shadow: 0 20px 40px rgba(0, 0, 0, 0.25);
    overflow: hidden;
    display: flex;
    flex-direction: column;
`;

const CompareBody = styled.div`
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1px;
    background: ${(props) => props.theme.mutedText}30;
`;

const ComparePane = styled.div`
    position: relative;
    background: ${(props) => props.theme.background};
    height: min(78vh, 760px);
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    container-type: size;
`;

const ComparePaneLabel = styled.div`
    position: absolute;
    bottom: 1rem;
    left: 1rem;
    z-index: 20;
    padding: 0.3rem 0.75rem;
    border-radius: 0.5rem;
    background: rgba(17, 24, 39, 0.65);
    color: #fff;
    font-size: ${typography.sizes.small};
    font-weight: ${typography.weights.bold};
    text-transform: uppercase;
    letter-spacing: 0.03em;
`;

const DetailsSidebar = styled.div`
    width: 400px;
    flex-shrink: 0;
    background: ${(props) => props.theme.cardBg};
    border-radius: 1.5rem;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    padding: 0;
    display: flex;
    flex-direction: column;
    /* Match the image card's height: the form never sets the row height, it scrolls instead. */
    contain: size;
    overflow: hidden;
    box-sizing: border-box;
`;

// Scrollable part of the Details card (title + form); the footer below it stays fixed.
const DetailsScroll = styled.div`
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 2rem 2rem 1rem;
    display: flex;
    flex-direction: column;

    &::-webkit-scrollbar {
        width: 5px;
    }
    &::-webkit-scrollbar-thumb {
        background: ${(props) => props.theme.mutedText}40;
        border-radius: 10px;
    }
`;

// Always-visible Save | Remove sample row at the bottom of the Details card,
// mirroring the Original | Corrected row under the image.
const DetailsFooter = styled.div`
    flex-shrink: 0;
    display: flex;
    flex-direction: row;
    justify-content: center;
    gap: 0.75rem;
    padding: 1rem 2rem 1.5rem;
    border-top: 1px solid ${(props) => props.theme.mutedText}30;
    background: ${(props) => props.theme.cardBg};
`;

const DetailsTitle = styled.h2`
    text-align: center;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    color: ${(props) => props.theme.mutedText};
    text-transform: uppercase;
    letter-spacing: 0.3em;
    margin-bottom: 1.5rem;
`;

const SelectWrap = styled.div`
    margin-bottom: 1rem;

    label {
        display: block;
        font-size: ${typography.sizes.small};
        font-weight: 800;
        color: ${(props) => props.theme.mutedText};
        text-transform: uppercase;
        letter-spacing: 0.05em;
        margin-bottom: 0.25rem;
    }

    select {
        width: 100%;
        border: 1px solid ${(props) => props.theme.mutedText}40;
        border-radius: 0.6rem;
        padding: 0.5rem 0.65rem;
        font-size: ${typography.sizes.small};
        color: ${(props) => props.theme.text};
        background: ${(props) => props.theme.background};
        ${selectChevron}
    }
`;

const Form = styled.form`
    display: flex;
    flex-direction: column;
    flex: 1;
    gap: 1.5rem;
`;

const InputGroup = styled.div`
    border-bottom: 1px solid ${(props) => props.theme.mutedText}30;
    padding-bottom: 0.5rem;

    label {
        display: block;
        font-size: ${typography.sizes.small};
        font-weight: 800;
        color: ${(props) => props.theme.mutedText};
        text-transform: uppercase;
        letter-spacing: 0.05em;
        margin-bottom: 0.25rem;
    }

    input {
        width: 100%;
        border: none;
        outline: none;
        padding: 0;
        font-size: ${typography.sizes.medium};
        font-weight: 600;
        color: ${(props) => props.theme.text};
        background: transparent;

        &::placeholder {
            color: ${(props) => props.theme.mutedText}80;
        }

        &.italic {
            font-style: italic;
        }
    }
`;

// Secondary caption under the species field's free-text input, labelling
// the SpeciesPicker search box below it - see that field's branch for why
// there are two controls for one canonical field.
const SpeciesLinkLabel = styled.p`
    margin: 0.6rem 0 0.3rem;
    font-size: ${typography.sizes.small};
    color: ${(props) => props.theme.mutedText};
`;

// Suspense fallback while the lazy-loaded CoordinatePicker chunk is being
// fetched - matches the height of its own field+button row so the form
// doesn't jump once it's ready.
const MapPlaceholder = styled.div`
    height: 2.6rem;
    border-radius: 0.6rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    background: ${(p) => p.theme.cardBg};
`;

function MapLoadingPlaceholder() {
    return <MapPlaceholder />;
}

const ActionArea = styled.div`
    display: flex;
    align-items: flex-start;
    gap: 1.25rem;

    @media (max-width: 900px) {
        flex-wrap: wrap;
    }
`;

const SaveButton = styled(PrimaryButton)`
    flex: 1;
    padding: 0.6rem 1.1rem;
`;

const RemoveSheetButton = styled.button`
    flex: 1;
    background: transparent;
    color: #b91c1c;
    padding: 0.6rem 1.1rem;
    border-radius: 10px;
    font-weight: ${typography.weights.bold};
    font-size: ${typography.sizes.medium};
    border: 1px solid #b91c1c;
    cursor: pointer;
    transition:
        background 0.2s,
        color 0.2s;

    &:hover:not(:disabled) {
        background: #b91c1c;
        color: white;
    }

    &:disabled {
        opacity: 0.6;
        cursor: not-allowed;
    }
`;

const ErrorText = styled.div`
    background: #fee2e2;
    border: 1px solid #fca5a5;
    border-radius: 0.75rem;
    padding: 0.6rem 0.85rem;
    font-size: ${typography.sizes.small};
    font-weight: 600;
    color: #991b1b;
    display: flex;
    align-items: flex-start;
    gap: 0.45rem;

    &::before {
        content: '✕';
        font-size: ${typography.sizes.small};
        font-weight: 800;
        flex-shrink: 0;
        margin-top: 0.05rem;
    }
`;

const StallWarning = styled.div`
    background: #fef3c7;
    border: 1px solid #f59e0b;
    border-radius: 0.75rem;
    padding: 0.75rem 1rem;
    margin-bottom: 1rem;
    font-size: ${typography.sizes.small};
    font-weight: 600;
    color: #92400e;
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
`;

const SaveMessage = styled.p<{ $tone: 'success' | 'error' }>`
    margin: 0 0 0.75rem 0;
    font-size: ${typography.sizes.small};
    font-weight: 600;
    color: ${({ $tone }) => ($tone === 'success' ? '#166534' : '#b91c1c')};
`;

const OutputsSection = styled.section`
    margin-top: 1.5rem;
    background: ${(props) => props.theme.cardBg};
    border-radius: 1.5rem;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    padding: 1.5rem;
    scroll-margin-top: 1rem;
`;

const OutputsTitle = styled.h3`
    margin: 0;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: ${(props) => props.theme.mutedText};
`;

const OutputsStack = styled.div`
    margin-top: 1rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
`;

const OutputCard = styled.div`
    border: 1px solid ${(props) => props.theme.mutedText}30;
    border-radius: 1rem;
    padding: 1rem;
    min-height: 0;
`;

const ReviewBanner = styled.div<{ $done?: boolean }>`
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    margin: 0 0 0.75rem;
    padding: 0.6rem 0.85rem;
    border-radius: 0.75rem;
    font-size: 0.85rem;
    color: ${(p) => (p.$done ? '#166534' : '#1d4ed8')};
    background: ${(p) => (p.$done ? '#dcfce7' : '#dbeafe')};
    border: 1px solid ${(p) => (p.$done ? '#bbf7d0' : '#bfdbfe')};
`;

const ReviewBannerButton = styled.button`
    padding: 0.3rem 0.8rem;
    border-radius: 0.5rem;
    border: 1px solid currentColor;
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: 700;
    cursor: pointer;
`;

const ReviewTag = styled.span`
    margin-left: 0.5rem;
    padding: 0.1rem 0.5rem;
    border-radius: 999px;
    font-size: 0.7rem;
    font-weight: 700;
    white-space: nowrap;
    color: #1d4ed8;
    background: #dbeafe;
    border: 1px solid #bfdbfe;
`;

const OutputCardTitle = styled.h4`
    margin: 0 0 0.55rem 0;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: ${(props) => props.theme.text};
`;

const MeasurementsTableWrap = styled.div`
    overflow: auto;
    max-height: 22rem;
`;

const MeasurementsTable = styled.table`
    width: 100%;
    border-collapse: collapse;
    font-size: ${typography.sizes.small};

    th,
    td {
        text-align: left;
        padding: 0.4rem 0.6rem;
        border-bottom: 1px solid ${(props) => props.theme.mutedText}20;
        white-space: nowrap;
    }

    th {
        position: sticky;
        top: 0;
        background: ${(props) => props.theme.cardBg};
        color: ${(props) => props.theme.mutedText};
        text-transform: uppercase;
        letter-spacing: 0.04em;
        font-weight: 700;
        font-size: 0.7rem;
    }

    td {
        color: ${(props) => props.theme.text};
        font-weight: 600;
    }

    tr:last-child td {
        border-bottom: none;
    }
`;

// A leaf's crop in its measurements row: the link between the table and the crops below it.
const MeasurementThumb = styled.button<{ $selected?: boolean }>`
    display: block;
    width: 2.6rem;
    height: 2.6rem;
    padding: 0;
    overflow: hidden;
    border-radius: 0.4rem;
    cursor: pointer;
    background: ${(props) => props.theme.background};
    border: 2px solid
        ${(props) =>
            props.$selected ? props.theme.accent : props.theme.mutedText + '30'};

    img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: contain;
    }
`;

const MeasurementRow = styled.tr<{ $selected?: boolean }>`
    background: ${(props) =>
        props.$selected ? props.theme.accent + '22' : 'transparent'};
`;

const SegmentationGroups = styled.div`
    display: grid;
    gap: 0.75rem;
`;

const SegmentationGroupCard = styled.section`
    border: 1px solid ${(props) => props.theme.mutedText}30;
    border-radius: 0.8rem;
    padding: 0.6rem;
    background: ${(props) => props.theme.background};
`;

const SegmentationGroupHeader = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.45rem;
`;

const SegmentationGroupTitle = styled.h5`
    margin: 0;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: ${(props) => props.theme.text};
`;

const SegmentationGroupCount = styled.span`
    font-size: ${typography.sizes.small};
    color: ${(props) => props.theme.mutedText};
    font-weight: 700;
`;

const SegmentationGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 0.55rem;
`;

const SegmentationTile = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
`;

const SegmentationThumbLink = styled.a`
    display: block;
    border: 1px solid ${(props) => props.theme.mutedText}40;
    border-radius: 0.6rem;
    overflow: hidden;
    background: ${(props) => props.theme.background};
    text-decoration: none;
    height: 96px;

    img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
    }
`;

const SegmentationThumbButton = styled.button<{ $selected?: boolean }>`
    display: block;
    border: 2px solid
        ${(props) =>
            props.$selected
                ? props.theme.accent
                : `${props.theme.mutedText}40`};
    border-radius: 0.6rem;
    overflow: hidden;
    background: ${(props) => props.theme.background};
    cursor: pointer;
    padding: 0;
    height: 96px;
    width: 100%;
    outline: none;
    box-shadow: ${(props) =>
        props.$selected ? `0 0 0 2px ${props.theme.accent}40` : 'none'};
    transition:
        border-color 0.15s,
        box-shadow 0.15s;

    img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
    }

    &:focus-visible {
        box-shadow: 0 0 0 3px ${(props) => props.theme.accent}60;
    }
`;

const LeafDetailPanel = styled.div`
    margin-top: 0.75rem;
    padding: 1rem 1.1rem;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    border-radius: 0.75rem;
    background: ${(props) => props.theme.cardBg};
`;

const LeafDetailHeader = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 0.75rem;
    flex-wrap: wrap;
`;

const LeafDetailTitle = styled.span`
    font-size: ${typography.sizes.small};
    font-weight: 600;
    color: ${(props) => props.theme.text};
`;

const LeafDetailViewBtn = styled.button`
    font-size: ${typography.sizes.small};
    font-weight: 700;
    padding: 0.35rem 0.85rem;
    border: none;
    border-radius: 0.4rem;
    background: ${(props) => props.theme.secondaryGreen};
    color: #fff;
    cursor: pointer;
    letter-spacing: 0.03em;
    transition: background 0.2s;

    &:hover:not(:disabled) {
        background: ${(props) => props.theme.accent};
    }
`;

const LeafMeasurementGrid = styled.dl`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 0.5rem 1rem;
    margin: 0;
`;

const LeafMeasurementItem = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
`;

const LeafMeasurementLabel = styled.dt`
    font-size: ${typography.sizes.small};
    color: ${(props) => props.theme.mutedText};
    text-transform: uppercase;
    letter-spacing: 0.04em;
    font-weight: 500;
`;

const LeafMeasurementValue = styled.dd`
    font-size: ${typography.sizes.small};
    color: ${(props) => props.theme.text};
    font-weight: 600;
    margin: 0;
`;

const LeafNoMeasurementText = styled.p`
    font-size: ${typography.sizes.small};
    color: ${(props) => props.theme.mutedText};
    margin: 0;
    font-style: italic;
`;

const SegmentationPreviewBackdrop = styled.div`
    position: fixed;
    inset: 0;
    background: rgba(17, 24, 39, 0.72);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1200;
    padding: 1.25rem;
`;

const SegmentationPreviewDialog = styled.div`
    width: min(960px, 100%);
    max-height: 92vh;
    background: ${(props) => props.theme.cardBg};
    border-radius: 1rem;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    box-shadow: 0 20px 40px rgba(0, 0, 0, 0.25);
    overflow: hidden;
    display: flex;
    flex-direction: column;
`;

const SegmentationPreviewHeader = styled.div`
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.8rem 0.95rem;
    border-bottom: 1px solid ${(props) => props.theme.mutedText}25;
`;

const SegmentationPreviewTitle = styled.p`
    margin: 0;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    color: ${(props) => props.theme.text};
    overflow-wrap: anywhere;
`;

const SegmentationPreviewClose = styled.button`
    border: none;
    background: transparent;
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.large};
    line-height: 1;
    cursor: pointer;
    padding: 0.1rem 0.25rem;
    transition: color 0.2s;

    &:hover {
        color: ${(props) => props.theme.text};
    }
`;

const SegmentationPreviewImageWrap = styled.div`
    flex: 1;
    min-height: 0;
    padding: 0.85rem;
    display: flex;
    align-items: center;
    justify-content: center;
    background: ${(props) => props.theme.background};
`;

const SegmentationPreviewImage = styled.img`
    max-width: 100%;
    max-height: 82vh;
    object-fit: contain;
    border-radius: 0.65rem;
`;

const TableWrap = styled.div`
    max-width: 100%;
    overflow-x: hidden;
    overflow-y: auto;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    border-radius: 0.6rem;
`;

const MeasurementTable = styled.table`
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;

    th,
    td {
        padding: 0.45rem 0.55rem;
        border-bottom: 1px solid ${(props) => props.theme.mutedText}20;
        font-size: ${typography.sizes.small};
        text-align: left;
        color: ${(props) => props.theme.text};
        white-space: normal;
        word-break: break-word;
    }

    th {
        background: ${(props) => props.theme.background};
        font-size: ${typography.sizes.small};
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: ${(props) => props.theme.mutedText};
    }
`;

const EmptyOutputText = styled.p`
    margin: 0;
    font-size: ${typography.sizes.small};
    color: ${(props) => props.theme.mutedText};
`;

const RawOcrGroup = styled.div`
    border-bottom: 1px solid ${(props) => props.theme.mutedText}30;
    padding-bottom: 0.5rem;

    label {
        display: block;
        font-size: ${typography.sizes.small};
        font-weight: 800;
        color: ${(props) => props.theme.mutedText};
        text-transform: uppercase;
        letter-spacing: 0.05em;
        margin-bottom: 0.25rem;
    }
`;

const RawOcrPanel = styled.pre`
    width: 100%;
    max-height: 14rem;
    margin: 0;
    overflow-y: auto;
    box-sizing: border-box;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    border-radius: 0.65rem;
    padding: 0.85rem 1rem;
    font-family: inherit;
    font-size: ${typography.sizes.small};
    line-height: 1.6;
    color: ${(props) => props.theme.text};
    background: ${(props) => props.theme.background};
    white-space: pre-wrap;
    word-break: break-word;

    &::-webkit-scrollbar {
        width: 5px;
    }
    &::-webkit-scrollbar-thumb {
        background: ${(props) => props.theme.mutedText}40;
        border-radius: 10px;
    }
`;

const RawOcrPlaceholder = styled.span`
    color: ${(props) => props.theme.mutedText}80;
    font-style: italic;
`;

const FilterCaption = styled.p`
    margin: 0.35rem 0 0 0;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    color: ${(props) => props.theme.mutedText};
`;

function toneForStatus(status: string): 'ok' | 'warn' | 'error' {
    if (status === 'completed') return 'ok';
    if (status === 'failed') return 'error';
    return 'warn';
}

function toneHex(tone: 'ok' | 'warn' | 'error'): string {
    if (tone === 'ok') return '#16a34a';
    if (tone === 'error') return '#dc2626';
    return '#b45309';
}

function normalizeEditableDetails(payload: unknown): EditableDetails {
    const asRecord =
        payload && typeof payload === 'object'
            ? (payload as Record<string, unknown>)
            : {};
    const output: EditableDetails = {};

    for (const [key, value] of Object.entries(asRecord)) {
        if (
            typeof value === 'string' ||
            typeof value === 'number' ||
            typeof value === 'boolean'
        ) {
            output[key] = String(value);
        } else if (Array.isArray(value)) {
            output[key] = value
                .map((item) =>
                    typeof item === 'string' ||
                    typeof item === 'number' ||
                    typeof item === 'boolean'
                        ? String(item)
                        : '',
                )
                .filter((item) => item !== '')
                .join(', ');
        } else {
            output[key] = '';
        }
    }

    return output;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeOcrDetailKey(value: string): string {
    return value
        .toLowerCase()
        .replace(/[\s-]+/g, '_')
        .replace(/[^a-z0-9_]/g, '')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '');
}

function resolveCanonicalOcrDetailKey(
    rawKey: string,
): CanonicalOcrDetailKey | null {
    const normalizedRawKey = normalizeOcrDetailKey(rawKey);

    for (const [canonicalKey, aliases] of Object.entries(
        OCR_DETAIL_ALIASES,
    ) as Array<[CanonicalOcrDetailKey, string[]]>) {
        if (
            aliases.some(
                (alias) => normalizeOcrDetailKey(alias) === normalizedRawKey,
            )
        ) {
            return canonicalKey;
        }
    }

    return null;
}

function emptyOcrFormData(): EditableDetails {
    return OCR_FIELD_DISPLAY_ORDER.reduce<EditableDetails>((acc, key) => {
        acc[key] = '';
        return acc;
    }, {});
}

function isMetaDetailKey(rawKey: string): boolean {
    return OCR_META_DETAIL_KEYS.has(normalizeOcrDetailKey(rawKey));
}

function resolveDisplayDetailKey(rawKey: string): string | null {
    const canonicalKey = resolveCanonicalOcrDetailKey(rawKey);
    if (canonicalKey) {
        return canonicalKey;
    }

    const normalized = normalizeOcrDetailKey(rawKey);
    if (normalized === '' || OCR_META_DETAIL_KEYS.has(normalized)) {
        return null;
    }

    return normalized;
}

function extractJsonObjectFromText(
    payload: string,
): Record<string, unknown> | null {
    const trimmed = payload
        .replace(/^\s*```(?:json)?\s*/i, '')
        .replace(/\s*```\s*$/i, '')
        .trim();

    if (trimmed === '') {
        return null;
    }

    try {
        const parsed = JSON.parse(trimmed);
        return isRecord(parsed) ? parsed : null;
    } catch {
        // Fall through to substring parsing.
    }

    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start < 0 || end <= start) {
        return null;
    }

    try {
        const parsed = JSON.parse(trimmed.slice(start, end + 1));
        return isRecord(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

function toStructuredObject(payload: unknown): Record<string, unknown> | null {
    if (isRecord(payload)) {
        return payload;
    }

    if (typeof payload === 'string') {
        return extractJsonObjectFromText(payload);
    }

    return null;
}

function getNormalizedRecordValue(
    record: Record<string, unknown>,
    key: string,
): unknown {
    const normalizedTargetKey = normalizeOcrDetailKey(key);

    for (const [entryKey, value] of Object.entries(record)) {
        if (normalizeOcrDetailKey(entryKey) === normalizedTargetKey) {
            return value;
        }
    }

    return undefined;
}

function decodeLooseJsonValue(rawValue: string | undefined): string | null {
    if (!rawValue) {
        return null;
    }

    const trimmed = rawValue.trim();
    if (trimmed === '') {
        return null;
    }

    const withoutQuotes =
        trimmed.startsWith('"') && trimmed.endsWith('"')
            ? trimmed.slice(1, -1)
            : trimmed;

    return withoutQuotes
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\r')
        .replace(/\\t/g, '\t')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\')
        .trim();
}

function parseLooseFieldValidationBlock(block: string): string | null {
    const correctMatch = block.match(
        /["']?correct["']?\s*:\s*(true|false|["']true["']|["']false["'])/i,
    );
    const correctRaw = correctMatch
        ? correctMatch[1].replace(/["']/g, '').toLowerCase()
        : null;
    const isCorrect =
        correctRaw === 'true' ? true : correctRaw === 'false' ? false : null;

    const originalQuoted = block.match(
        /["']?original["']?\s*:\s*"([\s\S]*?)"/i,
    )?.[1];
    const originalBare = block.match(
        /["']?original["']?\s*:\s*([^,}\n]+)/i,
    )?.[1];
    const suggestionQuoted = block.match(
        /["']?suggestion["']?\s*:\s*"([\s\S]*?)"/i,
    )?.[1];
    const suggestionBare = block.match(
        /["']?suggestion["']?\s*:\s*([^,}\n]+)/i,
    )?.[1];

    const original = decodeLooseJsonValue(originalQuoted ?? originalBare);
    const suggestion = decodeLooseJsonValue(suggestionQuoted ?? suggestionBare);

    if (isCorrect === true) {
        return original ?? '';
    }

    if (isCorrect === false) {
        return suggestion && suggestion !== '' ? suggestion : (original ?? '');
    }

    if (suggestion !== null || original !== null) {
        return suggestion && suggestion !== '' ? suggestion : (original ?? '');
    }

    return null;
}

function extractCanonicalDetailsFromLooseText(
    rawText: string,
): EditableDetails {
    const extracted: EditableDetails = {};

    OCR_FIELD_DISPLAY_ORDER.forEach((fieldKey) => {
        const pattern = new RegExp(
            `["']?${fieldKey}["']?\\s*:\\s*\\{([\\s\\S]*?)\\}`,
            'i',
        );
        const match = rawText.match(pattern);
        if (!match) {
            return;
        }

        const resolved = parseLooseFieldValidationBlock(match[1]);
        if (resolved !== null && resolved !== '') {
            extracted[fieldKey] = resolved;
        }
    });

    return extracted;
}

function collectLooseTextCandidates(root: unknown): string[] {
    const candidates: string[] = [];
    const seen = new Set<Record<string, unknown>>();
    const queue: unknown[] = [root];

    while (queue.length > 0) {
        const current = queue.shift();

        if (typeof current === 'string') {
            const trimmed = current.trim();
            if (trimmed !== '') {
                candidates.push(trimmed);
            }
            continue;
        }

        if (Array.isArray(current)) {
            current.forEach((item) => queue.push(item));
            continue;
        }

        if (isRecord(current)) {
            if (seen.has(current)) {
                continue;
            }

            seen.add(current);
            Object.values(current).forEach((value) => queue.push(value));
        }
    }

    return candidates;
}

function normalizeScalarDetailValue(value: unknown): string | null {
    if (value === null || value === undefined) {
        return null;
    }

    if (
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean'
    ) {
        return String(value).trim();
    }

    if (Array.isArray(value)) {
        for (const item of value) {
            if (
                typeof item === 'string' ||
                typeof item === 'number' ||
                typeof item === 'boolean'
            ) {
                return String(item).trim();
            }
        }
    }

    return null;
}

function parseValidationCorrectFlag(value: unknown): boolean | null {
    if (typeof value === 'boolean') {
        return value;
    }

    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (normalized === 'true') {
            return true;
        }

        if (normalized === 'false') {
            return false;
        }
    }

    return null;
}

function resolveFieldValidationValue(payload: unknown): string | null {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return normalizeScalarDetailValue(payload);
    }

    const asRecord = payload as Record<string, unknown>;
    const hasValidationShape =
        'correct' in asRecord ||
        'original' in asRecord ||
        'suggestion' in asRecord;

    if (!hasValidationShape) {
        return normalizeScalarDetailValue(payload);
    }

    const correct = parseValidationCorrectFlag(asRecord.correct);
    const original = normalizeScalarDetailValue(asRecord.original);
    const suggestion = normalizeScalarDetailValue(asRecord.suggestion);

    if (correct === true) {
        return original ?? '';
    }

    if (correct === false) {
        return suggestion && suggestion !== '' ? suggestion : (original ?? '');
    }

    if (suggestion !== null || original !== null) {
        return suggestion && suggestion !== '' ? suggestion : (original ?? '');
    }

    return null;
}

function addFieldValidationDetails(
    target: EditableDetails,
    payload: Record<string, unknown>,
): void {
    for (const [rawKey, rawValue] of Object.entries(payload)) {
        const resolvedKey = resolveCanonicalOcrDetailKey(rawKey);
        if (!resolvedKey || target[resolvedKey] !== undefined) {
            continue;
        }

        const resolvedValue = resolveFieldValidationValue(rawValue);
        if (resolvedValue !== null && resolvedValue !== '') {
            target[resolvedKey] = resolvedValue;
        }
    }
}

function addScalarObjectDetails(
    target: EditableDetails,
    payload: Record<string, unknown>,
): void {
    for (const [rawKey, rawValue] of Object.entries(payload)) {
        const resolvedKey = resolveCanonicalOcrDetailKey(rawKey);
        if (
            !resolvedKey ||
            target[resolvedKey] !== undefined ||
            isMetaDetailKey(rawKey)
        ) {
            continue;
        }

        const scalarValue = normalizeScalarDetailValue(rawValue);
        if (scalarValue !== null && scalarValue !== '') {
            target[resolvedKey] = scalarValue;
        }
    }
}

function collectDetailCandidates(
    llmVerified: Record<string, unknown>,
): Record<string, unknown>[] {
    const candidates: Record<string, unknown>[] = [];
    const seen = new Set<Record<string, unknown>>();
    const queue: unknown[] = [llmVerified];

    while (queue.length > 0) {
        const current = queue.shift();
        const asObject = toStructuredObject(current);
        if (!asObject || seen.has(asObject)) {
            continue;
        }

        seen.add(asObject);
        candidates.push(asObject);

        queue.push(getNormalizedRecordValue(asObject, 'raw_structured_output'));
        queue.push(getNormalizedRecordValue(asObject, 'raw_output'));
        queue.push(getNormalizedRecordValue(asObject, 'field_validation'));

        const resultsPayload = getNormalizedRecordValue(asObject, 'results');
        if (Array.isArray(resultsPayload)) {
            resultsPayload.forEach((entry) => queue.push(entry));
        } else {
            queue.push(resultsPayload);
        }
    }

    return candidates;
}

function canonicalizeEditableDetails(
    details: EditableDetails,
): EditableDetails {
    const canonicalized: EditableDetails = {};

    for (const [rawKey, rawValue] of Object.entries(details)) {
        const canonicalKey = resolveCanonicalOcrDetailKey(rawKey);
        if (!canonicalKey) {
            continue;
        }

        const normalizedValue = normalizeScalarDetailValue(rawValue);
        if (normalizedValue === null) {
            continue;
        }

        const existing = canonicalized[canonicalKey];

        if (existing === undefined || existing === '') {
            canonicalized[canonicalKey] = normalizedValue;
        }
    }

    return canonicalized;
}

function buildEditableFormData(...sources: EditableDetails[]): EditableDetails {
    const output = emptyOcrFormData();

    sources.forEach((source) => {
        const normalized = canonicalizeEditableDetails(source);

        OCR_FIELD_DISPLAY_ORDER.forEach((fieldKey) => {
            if (normalized[fieldKey] !== undefined) {
                output[fieldKey] = normalized[fieldKey];
            }
        });
    });

    return output;
}

function hasAnyPopulatedCanonicalField(details: EditableDetails): boolean {
    return OCR_FIELD_DISPLAY_ORDER.some((fieldKey) => {
        const value = details[fieldKey];
        return typeof value === 'string' && value.trim() !== '';
    });
}

function pickNonEmptyCanonicalFields(
    details: EditableDetails,
): EditableDetails {
    const output: EditableDetails = {};

    OCR_FIELD_DISPLAY_ORDER.forEach((fieldKey) => {
        const value = details[fieldKey];
        if (typeof value === 'string' && value.trim() !== '') {
            output[fieldKey] = value;
        }
    });

    return output;
}

function extractCanonicalOcrDetails(
    llmVerified: Record<string, unknown> | null | undefined,
): EditableDetails {
    if (!llmVerified || typeof llmVerified !== 'object') {
        return {};
    }

    const extracted: EditableDetails = {};
    const candidates = collectDetailCandidates(llmVerified);

    candidates.forEach((candidate) => {
        // Accept direct field_validation maps and parsed raw payloads with the same shape.
        addFieldValidationDetails(extracted, candidate);

        const nestedFieldValidation = toStructuredObject(
            getNormalizedRecordValue(candidate, 'field_validation'),
        );
        if (nestedFieldValidation) {
            addFieldValidationDetails(extracted, nestedFieldValidation);
        }

        const resultsPayload = getNormalizedRecordValue(candidate, 'results');
        if (Array.isArray(resultsPayload)) {
            resultsPayload.forEach((entry) => {
                const resultObject = toStructuredObject(entry);
                if (!resultObject) {
                    return;
                }

                addFieldValidationDetails(extracted, resultObject);
                addScalarObjectDetails(extracted, resultObject);
            });
        } else {
            const resultObject = toStructuredObject(resultsPayload);
            if (resultObject) {
                addFieldValidationDetails(extracted, resultObject);
                addScalarObjectDetails(extracted, resultObject);
            }
        }

        addScalarObjectDetails(extracted, candidate);
    });

    const looseTextCandidates = collectLooseTextCandidates(llmVerified);
    looseTextCandidates.forEach((textCandidate) => {
        const looseExtracted =
            extractCanonicalDetailsFromLooseText(textCandidate);

        OCR_FIELD_DISPLAY_ORDER.forEach((fieldKey) => {
            if (
                extracted[fieldKey] === undefined &&
                looseExtracted[fieldKey] !== undefined
            ) {
                extracted[fieldKey] = looseExtracted[fieldKey];
            }
        });
    });

    return extracted;
}

// Extracts the raw OCR text for display in the read-only textarea.
// Priority:
//   1. ocr_text — human-readable text GLM-OCR extracted from the image.
//   2. llm_verified.raw_output / raw_structured_output — fallback written when
//      the LLM response couldn't be parsed as field_validation (error path only).
function extractRawOcrText(card: OcrImageResult | null | undefined): string {
    if (!card) return '';

    if (typeof card.ocr_text === 'string' && card.ocr_text.trim() !== '') {
        return card.ocr_text.trim();
    }

    const llmVerified = card.llm_verified;
    if (llmVerified) {
        for (const key of ['raw_output', 'raw_structured_output']) {
            const value = getNormalizedRecordValue(llmVerified, key);
            if (typeof value === 'string' && value.trim() !== '') {
                return value.trim();
            }
        }
    }

    return '';
}

function normalizedStem(value: string | null | undefined): string {
    if (!value) {
        return '';
    }

    const normalized = value.replace(/\\/g, '/');
    const base = normalized.split('/').pop() ?? normalized;
    const withoutExt = base.replace(/\.[^.]+$/, '');
    return withoutExt.trim().toLowerCase();
}

function buildImageTokens(image: OcrImageResult | null): string[] {
    if (!image) {
        return [];
    }

    const tokens = new Set<string>();

    [image.original_filename, image.stored_path]
        .map((value) => normalizedStem(value))
        .filter((value) => value !== '')
        .forEach((value) => {
            tokens.add(value);
        });

    return Array.from(tokens);
}

function containsImageToken(
    value: string | null | undefined,
    tokens: string[],
): boolean {
    if (!value || tokens.length === 0) {
        return false;
    }

    const haystack = value.toLowerCase();
    return tokens.some((token) => haystack.includes(token));
}

function formatReadableLabel(
    value: string | null | undefined,
    fallback = '-',
): string {
    if (!value) {
        return fallback;
    }

    const normalized = value.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

    if (normalized === '') {
        return fallback;
    }

    return normalized.replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatMeasurementType(value: string | null | undefined): string {
    if (!value) {
        return '-';
    }

    const trimmed = value.trim();
    if (trimmed === '') {
        return '-';
    }

    // Component types often include instance suffixes like "whole_leaf_1".
    const withoutTrailingIndex = trimmed
        .replace(/(?:[_\s-]+)\d+$/, '')
        .replace(/[_\s-]+$/, '')
        .trim();

    return formatReadableLabel(
        withoutTrailingIndex !== '' ? withoutTrailingIndex : trimmed,
        '-',
    );
}

function formatNumber(value: number | null | undefined): string {
    if (typeof value !== 'number' || Number.isNaN(value)) {
        return '-';
    }

    return NUMBER_FORMATTER.format(value);
}

function formatAspectRatio(value: string | null): string {
    if (!value) {
        return '-';
    }

    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) {
        return value;
    }

    return `${NUMBER_FORMATTER.format(numericValue)}:1`;
}

function normalizeRotationDegrees(value: number | null | undefined): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return 0;
    }

    return ((Math.round(value) % 360) + 360) % 360;
}

function normalizeSegmentationGroupKey(value: string): string {
    const normalized = value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');

    return normalized === '' ? 'unspecified_component' : normalized;
}

function stripTrailingClassIndex(value: string): string {
    return value
        .trim()
        .replace(/(?:[_\s-]+)\d+$/, '')
        .replace(/[_\s-]+$/, '')
        .trim();
}

function detectLeafGroup(
    value: string,
): 'Whole Leaves' | 'Partial Leaves' | null {
    const normalized = value
        .toLowerCase()
        .replace(/[_\s-]+/g, ' ')
        .trim();

    const hasLeaf = /\bleaf\b|\bleaves\b/.test(normalized);
    if (!hasLeaf) {
        return null;
    }

    if (/\bpartial\b/.test(normalized)) {
        return 'Partial Leaves';
    }

    if (/\bwhole\b/.test(normalized)) {
        return 'Whole Leaves';
    }

    return 'Whole Leaves';
}

function inferSegmentationGroup(artifact: SegmentationArtifact): {
    key: string;
    title: string;
} {
    const normalizedPath = artifact.source_path.replace(/\\/g, '/');
    const segments = normalizedPath
        .split('/')
        .filter((segment) => segment.trim() !== '');
    const segmentationSegment = segments.find((segment) =>
        /^segmentation/i.test(segment),
    );

    const fromSegmentationFolder = segmentationSegment
        ? segmentationSegment.replace(/^segmentation[_\s-]*/i, '').trim()
        : '';
    const fromParentFolder =
        segments.length > 1 ? segments[segments.length - 2].trim() : '';
    const fromKind = (artifact.kind ?? '').trim();

    const classCandidates = [
        fromSegmentationFolder,
        fromParentFolder,
        fromKind,
    ].filter(
        (value) => value !== '' && !/^segmentation[_\s-]*image$/i.test(value),
    );

    const canonicalLeafGroup = classCandidates
        .map((candidate) => detectLeafGroup(candidate))
        .find(
            (candidate): candidate is 'Whole Leaves' | 'Partial Leaves' =>
                candidate !== null,
        );

    if (canonicalLeafGroup) {
        return {
            key: normalizeSegmentationGroupKey(canonicalLeafGroup),
            title: canonicalLeafGroup,
        };
    }

    const rawClassName = classCandidates[0] ?? 'Unspecified Component';
    const normalizedClassName = stripTrailingClassIndex(rawClassName);
    const resolvedClassName =
        normalizedClassName !== '' ? normalizedClassName : rawClassName;

    return {
        key: normalizeSegmentationGroupKey(resolvedClassName),
        title: formatReadableLabel(resolvedClassName, 'Unspecified Component'),
    };
}

/**
 * HerbaScan names non-leaf crops `<stem>__<class_name>_<x1>-<y1>-<x2>-<y2>.jpg`
 * (e.g. `abc__flower_one_20-20-60-60.jpg`), so the class survives in the filename.
 */
function inferPlantComponentGroup(artifact: SegmentationArtifact): {
    key: string;
    title: string;
} {
    const basename =
        artifact.source_path.replace(/\\/g, '/').split('/').pop() ?? '';
    const match = basename.match(/__(.+?)_\d+-\d+-\d+-\d+\.[^.]+$/);
    const className = artifact.component_class ?? (match ? match[1] : '');

    if (className === '') {
        return { key: 'unspecified_component', title: 'Unspecified Component' };
    }

    return {
        key: normalizeSegmentationGroupKey(className),
        title: formatReadableLabel(className, 'Unspecified Component'),
    };
}

/**
 * `<stem>__<label>_<x1>-<y1>-<x2>-<y2>` -> { stem, bbox }. The label differs
 * between a crop (`leaf_partial`) and its measurement's component_name (`leaf`),
 * so stem + bbox is the stable crop <-> measurement link.
 */
function parseCropKey(name: string): { stem: string; bbox: string } | null {
    const match = name
        .replace(/\.(jpe?g|png)$/i, '')
        .toLowerCase()
        .match(/^(.+?)__.+?_(\d+-\d+-\d+-\d+)$/);

    return match ? { stem: match[1], bbox: match[2] } : null;
}

function linkMeasurementToArtifact(
    artifact: SegmentationArtifact,
    measurements: PersistedMeasurement[],
): PersistedMeasurement | null {
    const basename =
        artifact.source_path
            .replace(/\\/g, '/')
            .split('/')
            .pop()
            ?.replace(/\.[^.]+$/, '')
            .toLowerCase() ?? '';
    const artifactKey = parseCropKey(basename);

    // Server-resolved link: the crop's mask box never equals the measurement's detector box.
    if (artifact.component_name) {
        const linked = measurements.find(
            (m) => m.component_name === artifact.component_name,
        );
        if (linked) return linked;
    }

    return (
        measurements.find((m) => {
            if (!m.component_name) return false;
            const c = m.component_name.trim().toLowerCase();
            const measurementKey = parseCropKey(c);
            if (artifactKey && measurementKey) {
                return (
                    artifactKey.stem === measurementKey.stem &&
                    artifactKey.bbox === measurementKey.bbox
                );
            }
            return (
                basename === c || basename.includes(c) || c.includes(basename)
            );
        }) ?? null
    );
}

function leafGroupFromClass(
    className: string | null | undefined,
): { key: string; title: string } | null {
    switch (className) {
        case 'leaf_whole':
            return { key: 'whole_leaves', title: 'Whole Leaves' };
        case 'leaf_partial':
            return { key: 'partial_leaves', title: 'Partial Leaves' };
        case 'leaflet':
            return { key: 'leaflets', title: 'Leaflets' };
        default:
            return null;
    }
}

/**
 * One half of the side-by-side compare modal. Carries its own zoom/pan state
 * (separate from the main preview and from the other pane) so the user can
 * inspect each version independently without them jumping in sync.
 */
function ComparePaneView({
    src,
    alt,
    label,
    rotation,
    zoomInLabel,
    zoomOutLabel,
    resetZoomLabel,
}: {
    src: string;
    alt: string;
    label: string;
    rotation: number;
    zoomInLabel: string;
    zoomOutLabel: string;
    resetZoomLabel: string;
}) {
    const noImage = useNoImageFallback();
    const [scale, setScale] = useState(1);
    const [position, setPosition] = useState({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);

    return (
        <ComparePane>
            <ComparePaneLabel>{label}</ComparePaneLabel>
            <ZoomControls>
                <ZoomButton
                    onClick={() => setScale((prev) => Math.min(prev + 0.25, 3))}
                    title={zoomInLabel}
                    disabled={scale >= 3}
                >
                    <Plus size={14} />
                </ZoomButton>
                <ZoomButton
                    onClick={() => setScale((prev) => Math.max(prev - 0.25, 1))}
                    title={zoomOutLabel}
                    disabled={scale <= 1}
                >
                    <Minus size={14} />
                </ZoomButton>
                <ResetZoomButton
                    onClick={() => {
                        setScale(1);
                        setPosition({ x: 0, y: 0 });
                    }}
                    title={resetZoomLabel}
                    aria-label={resetZoomLabel}
                    disabled={scale === 1 && position.x === 0 && position.y === 0}
                >
                    <RotateCcw size={14} />
                </ResetZoomButton>
            </ZoomControls>
            <StageImage
                src={src || noImage.src}
                alt={alt}
                onError={noImage.onError}
                $rotation={rotation}
                $scale={scale}
                $x={position.x}
                $y={position.y}
                $isDragging={isDragging}
                onMouseDown={() => {
                    if (scale > 1) setIsDragging(true);
                }}
                onMouseMove={(e) => {
                    if (isDragging && scale > 1) {
                        setPosition((prev) => ({
                            x: prev.x + e.movementX,
                            y: prev.y + e.movementY,
                        }));
                    }
                }}
                onMouseUp={() => setIsDragging(false)}
                onMouseLeave={() => setIsDragging(false)}
                draggable={false}
            />
        </ComparePane>
    );
}

export default function Digitisation1() {
    const { t } = useTranslation();
    const noImage = useNoImageFallback();
    // Polling callbacks read the translator through a ref so a language switch
    // doesn't restart the poll loop (and reset stall detection).
    const tRef = useRef(t);
    useEffect(() => {
        tRef.current = t;
    }, [t]);

    const translateStatus = (status: string): string => {
        const key = `ocrResults.statusValues.${status}`;
        const text = t(key as TranslationKey);
        return text === key ? status : text;
    };

    // Detector class (seed_fruit_one, ...) -> readable label; null when not a known class.
    const translateClassName = (value: string | null | undefined): string | null => {
        const key = `ocrResults.classNames.${(value ?? '').trim().toLowerCase()}`;
        const text = t(key as TranslationKey);
        return text === key ? null : text;
    };

    const translateMeasurementType = (value: string | null | undefined): string => {
        const className = translateClassName(value);
        if (className) return className;
        const organKey = stripTrailingClassIndex(value ?? '')
            .toLowerCase()
            .replace(/[\s-]+/g, '_');
        if (organKey === 'whole_leaf' || organKey === 'blade' || organKey === 'petiole') {
            return t(`species.organs.${organKey}`);
        }
        return formatMeasurementType(value);
    };

    const translateGroupTitle = (group: SegmentationGroup): string => {
        if (group.key === 'whole_leaves') return t('ocrResults.groups.wholeLeaves');
        if (group.key === 'partial_leaves') return t('ocrResults.groups.partialLeaves');
        if (group.key === 'leaflets') return t('ocrResults.groups.leaflets');
        if (group.key === 'unspecified_component') return t('ocrResults.groups.unspecified');
        return group.title;
    };

    const jobId = useMemo(() => {
        if (typeof window === 'undefined') {
            return null;
        }

        const params = new URLSearchParams(window.location.search);
        return params.get('job_id');
    }, []);

    // Same channel job.tsx already subscribes to for DigitisationJobStatusUpdated.
    const userId = (usePage().props as any).auth?.user?.user_id as number | undefined;
    const pollNowRef = useRef<() => void>(() => {});

    const didScrollToSection = useRef(false);

    const [data, setData] = useState<OcrResultsResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [selectedImageId, setSelectedImageId] = useState<number | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
    const [formData, setFormData] =
        useState<EditableDetails>(emptyOcrFormData());
    // The species picker's authoritative pick - what actually links the
    // sheet to a plant_species row (formData.species is just its display
    // text). Kept alongside formData.species in editable_details.
    // species_plant_id rather than folded into `formData` itself, since
    // canonicalizeEditableDetails()/buildEditableFormData() only ever keep
    // OCR_FIELD_DISPLAY_ORDER's known field keys.
    const [speciesPlantId, setSpeciesPlantId] = useState<number | null>(null);
    // Tracks the "context key" used to initialise formData: "<image_id>:<ocr_status>".
    // When the key is unchanged (same image, same status), the form is left alone so
    // that unsaved user edits are not wiped out by background poll updates.
    const formInitKeyRef = useRef<string | null>(null);
    const [outputs, setOutputs] = useState<PersistedOutputsResponse | null>(
        null,
    );
    const [outputsError, setOutputsError] = useState<string | null>(null);
    const [previewArtifact, setPreviewArtifact] =
        useState<SegmentationArtifact | null>(null);
    const [selectedLeafComponent, setSelectedLeafComponent] =
        useState<LinkedLeafComponent | null>(null);
    const [stalledServices, setStalledServices] = useState<string[]>([]);
    const ocrStartedAtRef = useRef<number>(0);
    const leafStartedAtRef = useRef<number>(0);
    const stallDetectedRef = useRef(false);
    // Herbascan reports "completed" before the queued PersistSegmentedArtifactsJob has
    // stored the crops, so polling must outlive the status until they appear.
    const artifactsReadyRef = useRef(false);
    const artifactWaitPollsRef = useRef(0);
    const fetchOutputs = useCallback(async (): Promise<void> => {
        if (!jobId) {
            return;
        }

        try {
            const response = await fetch(
                `/api/digitisation/jobs/${encodeURIComponent(jobId)}/outputs`,
                {
                    headers: {
                        Accept: 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                    },
                    credentials: 'same-origin',
                },
            );

            const payload = await response.json().catch(() => ({}));

            if (!response.ok) {
                throw new Error(
                    payload.message || tRef.current('ocrResults.msg.loadOutputsFailed'),
                );
            }

            const typedOutputs = payload as PersistedOutputsResponse;
            const crops = typedOutputs.segmentation_artifacts ?? [];
            artifactsReadyRef.current =
                crops.length > 0 &&
                crops.every((artifact) => artifact.storage_status !== 'pending');
            setOutputs(typedOutputs);
            setOutputsError(null);
        } catch (err) {
            setOutputsError(
                err instanceof Error
                    ? err.message
                    : tRef.current('ocrResults.msg.loadOutputsFailed'),
            );
        }
    }, [jobId]);

    useEffect(() => {
        if (!jobId) {
            setLoading(false);
            setError(
                tRef.current('ocrResults.msg.missingJobId'),
            );
            setOutputs(null);
            return;
        }

        ocrStartedAtRef.current = 0;
        leafStartedAtRef.current = 0;
        stallDetectedRef.current = false;
        artifactsReadyRef.current = false;
        artifactWaitPollsRef.current = 0;
        setStalledServices([]);

        let cancelled = false;
        let timerId: number | null = null;

        const fetchResults = async (): Promise<string | null> => {
            try {
                const response = await fetch(
                    `/api/digitisation/jobs/${encodeURIComponent(jobId)}/ocr-results`,
                    {
                        headers: {
                            Accept: 'application/json',
                            'X-Requested-With': 'XMLHttpRequest',
                        },
                        credentials: 'same-origin',
                    },
                );

                const payload = await response.json().catch(() => ({}));

                if (!response.ok) {
                    throw new Error(
                        payload.message || tRef.current('ocrResults.msg.loadOcrFailed'),
                    );
                }

                if (cancelled) {
                    return null;
                }

                const typedPayload = payload as OcrResultsResponse;
                setData(typedPayload);
                setError(null);
                await fetchOutputs();
                return `${typedPayload.ocr_status}|${typedPayload.herbascan_status}|${typedPayload.herbascan_started_at ?? ''}`;
            } catch (err) {
                if (!cancelled) {
                    setError(
                        err instanceof Error
                            ? err.message
                            : tRef.current('ocrResults.msg.loadOcrFailed'),
                    );
                }
                return null;
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        };

        const poll = async () => {
            const status = await fetchResults();

            if (cancelled) {
                return;
            }

            const parts = (status ?? '||').split('|');
            const ocrState = parts[0] ?? '';
            const leafState = parts[1] ?? '';
            const leafStartedAt = parts[2] ?? '';
            const awaitingReview = Number(parts[3] ?? 0) > 0;

            const ocrTerminal =
                ocrState === 'completed' || ocrState === 'failed';
            const leafTerminal =
                leafState === 'completed' || leafState === 'failed';

            const now = Date.now();

            if (!stallDetectedRef.current) {
                const newStalled: string[] = [];

                const ocrActive =
                    ocrState !== '' &&
                    ocrState !== 'pending' &&
                    ocrState !== 'not_started';

                if (
                    ocrActive &&
                    !ocrTerminal &&
                    ocrStartedAtRef.current === 0
                ) {
                    ocrStartedAtRef.current = Date.now();
                }

                if (
                    !ocrTerminal &&
                    ocrActive &&
                    ocrStartedAtRef.current > 0 &&
                    now - ocrStartedAtRef.current > STALL_TIMEOUT_MS
                ) {
                    newStalled.push(t('ocrResults.stallOcrPipeline'));
                }

                const leafActive =
                    leafState !== '' &&
                    leafState !== 'pending' &&
                    leafState !== 'not_started';

                if (
                    leafActive &&
                    !leafTerminal &&
                    leafStartedAtRef.current === 0
                ) {
                    const serverStartMs = leafStartedAt
                        ? new Date(leafStartedAt).getTime()
                        : NaN;
                    leafStartedAtRef.current = !isNaN(serverStartMs)
                        ? serverStartMs
                        : Date.now();
                }

                // Waiting on a human to review detected boxes is not a stall:
                // keep restarting the HerbaScan clock so it only counts the
                // time since the review finished.
                if (awaitingReview) {
                    leafStartedAtRef.current = now;
                }

                if (
                    !leafTerminal &&
                    leafActive &&
                    !awaitingReview &&
                    leafStartedAtRef.current > 0 &&
                    now - leafStartedAtRef.current > STALL_TIMEOUT_MS
                ) {
                    newStalled.push(t('ocrResults.herbascanLabel'));
                }

                if (newStalled.length > 0) {
                    stallDetectedRef.current = true;
                    setStalledServices(newStalled);
                }
            }

            const ocrResolved = ocrTerminal || stallDetectedRef.current;
            const leafResolved = leafTerminal || stallDetectedRef.current;
            // ponytail: capped at 3 polls (~2 min at the 45s lifeline interval
            // below) so a sheet with no leaves doesn't poll forever.
            const awaitingArtifacts =
                leafState === 'completed' &&
                !artifactsReadyRef.current &&
                artifactWaitPollsRef.current++ < 3;
            const shouldContinue =
                !status || !ocrResolved || !leafResolved || awaitingArtifacts;

            if (shouldContinue) {
                // Both OCR and HerbaScan are primarily push-driven now (see the
                // Echo subscription effect below) - this is just the fallback
                // lifeline for a missed broadcast, not how completion is
                // normally discovered, hence the long interval.
                timerId = window.setTimeout(() => {
                    void poll();
                }, 45000);
            }
        };

        pollNowRef.current = () => {
            // Cancel the pending lifeline tick so a websocket-triggered refresh
            // doesn't leave a redundant one still queued behind it.
            if (timerId !== null) {
                window.clearTimeout(timerId);
                timerId = null;
            }
            void poll();
        };

        void poll();

        return () => {
            cancelled = true;
            if (timerId !== null) {
                window.clearTimeout(timerId);
            }
        };
    }, [jobId, fetchOutputs]);

    // WebSocket live-updates: OcrJobStatusUpdated (new, OCR-specific) and
    // DigitisationJobStatusUpdated (already fires for HerbaScan's progress -
    // job.tsx already listens for it on this same channel) both trigger an
    // immediate refresh instead of waiting for the 45s lifeline poll above.
    useEffect(() => {
        if (!jobId || !window.Echo || !userId) return;

        const channel = window.Echo.private(`digitisation.user.${userId}`);

        channel.listen(
            '.OcrJobStatusUpdated',
            (event: { job_id: string }) => {
                if (event.job_id === jobId) pollNowRef.current();
            },
        );

        channel.listen(
            'DigitisationJobStatusUpdated',
            (event: { job_id: string }) => {
                if (event.job_id === jobId) pollNowRef.current();
            },
        );

        return () => {
            window.Echo?.leave(`digitisation.user.${userId}`);
        };
    }, [jobId, userId]);

    const cards = data?.images ?? [];
    const statusText = data?.ocr_status ?? 'pending';
    const iqcStatus = data?.iqc_status ?? 'pending';
    const herbascanStatus =
        data?.herbascan_status ?? data?.status ?? 'pending';
    const herbascanTone = toneForStatus(herbascanStatus);
    const ocrEndedAt = data?.ocr_completed_at ?? data?.ocr_failed_at ?? null;
    const herbascanEndedAt =
        data?.herbascan_completed_at ?? data?.herbascan_failed_at ?? null;
    const ocrElapsed = formatElapsedDuration(data?.ocr_started_at, ocrEndedAt);
    const herbascanElapsed = formatElapsedDuration(
        data?.herbascan_started_at,
        herbascanEndedAt,
    );
    // One muted line per service instead of three label/value rows each.
    const runTiming = (
        started: string | null | undefined,
        ended: string | null | undefined,
        elapsed: string | null,
    ) => {
        const s = started ? formatDisplayDateTime(started) : null;
        const e = ended ? formatDisplayDateTime(ended) : null;
        const range =
            s && e
                ? `${s} → ${e}`
                : s
                  ? `${t('ocrResults.runStarted')} ${s}`
                  : e
                    ? `${t('ocrResults.runEnded')} ${e}`
                    : null;

        return range && elapsed ? `${range} · ${elapsed}` : range;
    };
    const ocrTiming = runTiming(data?.ocr_started_at, ocrEndedAt, ocrElapsed);
    const herbascanTiming = runTiming(
        data?.herbascan_started_at,
        herbascanEndedAt,
        herbascanElapsed,
    );
    const workflowProgress = buildMainWorkflowProgress({
        hasUploadedImages: (data?.uploaded_images_count ?? 0) > 0,
        iqcStatus,
        ocrStatus: normalizeWorkflowStatus(statusText),
        herbascanStatus: normalizeWorkflowStatus(herbascanStatus),
        metadataSaved: data?.has_imported_results ?? false,
        unreviewedSheets: data?.segmentation_unreviewed_count ?? 0,
    });

    const measurements = outputs?.measurements ?? [];
    const segmentationArtifacts = outputs?.segmentation_artifacts ?? [];
    const storedSegmentations = segmentationArtifacts.filter(
        (artifact) => Boolean(artifact.preview_url),
    );

    useEffect(() => {
        if (cards.length === 0) {
            setSelectedImageId(null);
            return;
        }

        if (!cards.some((card) => card.image_id === selectedImageId)) {
            setSelectedImageId(cards[0].image_id);
        }
    }, [cards, selectedImageId]);

    const selectedCard =
        cards.find((card) => card.image_id === selectedImageId) ?? null;
    // Browsers apply EXIF themselves, so only the user's own turn is added.
    const selectedRotationCorrection = normalizeRotationDegrees(
        selectedCard?.effective_rotation,
    );
    const selectedImageTokens = useMemo(
        () => buildImageTokens(selectedCard),
        [selectedCard],
    );

    const closePreviewArtifact = useCallback(() => {
        setPreviewArtifact(null);
    }, []);

    const openPreviewArtifact = useCallback(
        (
            event: React.MouseEvent<HTMLAnchorElement>,
            artifact: SegmentationArtifact,
        ) => {
            if (!artifact.preview_url) {
                return;
            }

            if (
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.button !== 0
            ) {
                return;
            }

            event.preventDefault();
            setPreviewArtifact(artifact);
        },
        [],
    );

    useEffect(() => {
        if (!previewArtifact) {
            return;
        }

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setPreviewArtifact(null);
            }
        };

        window.addEventListener('keydown', onKeyDown);

        return () => {
            window.removeEventListener('keydown', onKeyDown);
        };
    }, [previewArtifact]);

    const plantComponentArtifacts = outputs?.plant_component_artifacts ?? [];
    const filteredPlantComponents = useMemo(() => {
        const stored = plantComponentArtifacts.filter((artifact) =>
            Boolean(artifact.preview_url),
        );

        if (!selectedCard) {
            return stored;
        }

        return stored.filter((artifact) =>
            containsImageToken(artifact.source_path, selectedImageTokens),
        );
    }, [plantComponentArtifacts, selectedCard, selectedImageTokens]);

    const groupedPlantComponents = useMemo<
        { key: string; title: string; artifacts: SegmentationArtifact[] }[]
    >(() => {
        const grouped = new Map<
            string,
            { key: string; title: string; artifacts: SegmentationArtifact[] }
        >();

        filteredPlantComponents.forEach((artifact) => {
            const info = inferPlantComponentGroup(artifact);
            const existing = grouped.get(info.key);
            if (existing) {
                existing.artifacts.push(artifact);
            } else {
                grouped.set(info.key, { ...info, artifacts: [artifact] });
            }
        });

        return Array.from(grouped.values()).sort((a, b) =>
            a.title.localeCompare(b.title),
        );
    }, [filteredPlantComponents]);

    const filteredSegmentations = useMemo(() => {
        if (!selectedCard) {
            return storedSegmentations;
        }

        return storedSegmentations.filter((artifact) =>
            containsImageToken(artifact.source_path, selectedImageTokens),
        );
    }, [selectedCard, storedSegmentations, selectedImageTokens]);

    const filteredMeasurements = useMemo(() => {
        if (!selectedCard) {
            return measurements;
        }

        if (selectedImageTokens.length === 0) {
            return [];
        }

        const bySourceFilename = measurements.filter((measurement) =>
            containsImageToken(
                measurement.source_filename,
                selectedImageTokens,
            ),
        );

        if (bySourceFilename.length > 0) {
            return bySourceFilename;
        }

        return measurements.filter(
            (measurement) =>
                containsImageToken(
                    measurement.component_name,
                    selectedImageTokens,
                ) ||
                containsImageToken(
                    measurement.component_type,
                    selectedImageTokens,
                ),
        );
    }, [measurements, selectedCard, selectedImageTokens]);

    const groupedSegmentations = useMemo<SegmentationGroup[]>(() => {
        const grouped = new Map<string, SegmentationGroup>();

        filteredSegmentations.forEach((artifact) => {
            const measurement = linkMeasurementToArtifact(
                artifact,
                filteredMeasurements,
            );
            const linked: LinkedLeafComponent = { artifact, measurement };

            // The detector class (from the crop filename, or the matching
            // Crops/Plant crop for older jobs) is authoritative. Without it,
            // fall back to the linked measurement's component_type, then to a
            // path guess (which defaults to Whole Leaves, so it's the last resort).
            const classGroup = leafGroupFromClass(artifact.component_class);
            const measuredGroup = measurement?.component_type
                ? detectLeafGroup(measurement.component_type)
                : null;
            const groupInfo =
                classGroup ??
                (measuredGroup
                    ? {
                          key: normalizeSegmentationGroupKey(measuredGroup),
                          title: measuredGroup,
                      }
                    : inferSegmentationGroup(artifact));
            const existingGroup = grouped.get(groupInfo.key);

            if (existingGroup) {
                existingGroup.components.push(linked);
                return;
            }

            grouped.set(groupInfo.key, {
                key: groupInfo.key,
                title: groupInfo.title,
                components: [linked],
            });
        });

        const priorityByKey: Record<string, number> = {
            whole_leaves: 0,
            partial_leaves: 1,
            leaflets: 2,
        };

        return Array.from(grouped.values()).sort((a, b) => {
            const aPriority = priorityByKey[a.key] ?? 100;
            const bPriority = priorityByKey[b.key] ?? 100;

            if (aPriority !== bPriority) {
                return aPriority - bPriority;
            }

            return a.title.localeCompare(b.title);
        });
    }, [filteredSegmentations, filteredMeasurements]);

    // The crop of each measurement row, so the table can show which leaf a row is.
    const cropByMeasurement = useMemo(() => {
        const map = new Map<number, LinkedLeafComponent>();
        groupedSegmentations.forEach((group) =>
            group.components.forEach((lc) => {
                if (lc.measurement && !map.has(lc.measurement.measurement_id)) {
                    map.set(lc.measurement.measurement_id, lc);
                }
            }),
        );
        return map;
    }, [groupedSegmentations]);

    useEffect(() => {
        // Build a key that identifies when the form actually needs re-initialising:
        // - null  → no image selected
        // - "<id>:<ocr_status>" → specific image at a specific processing stage
        //
        // Guard: if the key hasn't changed (same image, same status) we skip the reset.
        // This prevents every background poll cycle from wiping unsaved user edits.
        // The key DOES change when the user picks a different image or when OCR status
        // transitions (e.g. "pending" → "completed"), so those cases still update the form.
        const formKey = selectedCard
            ? `${selectedCard.image_id}:${selectedCard.ocr_status}`
            : null;

        if (formKey === formInitKeyRef.current) {
            return;
        }
        formInitKeyRef.current = formKey;

        if (!selectedCard) {
            setFormData(emptyOcrFormData());
            setSpeciesPlantId(null);
            setSaveError(null);
            setSaveSuccess(null);
            return;
        }

        const editableFromPayload = selectedCard.editable_details
            ? normalizeEditableDetails(selectedCard.editable_details)
            : {};
        // Only present once this image has been saved through the species
        // picker at least once - an image saved before SpeciesPicker existed
        // has no id here yet, so this is just null until the reviewer picks
        // a species again.
        const rawPlantId = editableFromPayload.species_plant_id ?? '';
        setSpeciesPlantId(/^\d+$/.test(rawPlantId) ? Number(rawPlantId) : null);

        const canonicalEditable =
            canonicalizeEditableDetails(editableFromPayload);
        const canonicalOcrDetails = extractCanonicalOcrDetails(
            selectedCard.llm_verified,
        );
        const canonicalOcrFromEditablePayload = extractCanonicalOcrDetails(
            editableFromPayload as Record<string, unknown>,
        );

        const ocrDerivedForm = buildEditableFormData(
            canonicalOcrDetails,
            canonicalOcrFromEditablePayload,
        );
        const shouldApplyEditableOverlay =
            hasAnyPopulatedCanonicalField(canonicalEditable);
        const nonEmptyEditableOverlay =
            pickNonEmptyCanonicalFields(canonicalEditable);

        setFormData(
            shouldApplyEditableOverlay
                ? buildEditableFormData(ocrDerivedForm, nonEmptyEditableOverlay)
                : ocrDerivedForm,
        );
        setSaveError(null);
        setSaveSuccess(null);
    }, [selectedCard]);

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setFormData((prev) => ({
            ...prev,
            [name]: value,
        }));
    };

    // Same update as handleInputChange, for CollectionDatePicker/
    // CoordinatePicker - their onChange hands back a plain value, not a
    // ChangeEvent, since neither is a native <input>.
    const handleFieldValueChange = (name: string, value: string) => {
        setFormData((prev) => ({
            ...prev,
            [name]: value,
        }));
    };

    const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();

        if (!jobId || !selectedCard) {
            setSaveError(t('ocrResults.msg.noImageSelected'));
            return;
        }

        setIsSaving(true);
        setSaveError(null);
        setSaveSuccess(null);

        try {
            const csrfToken = resolveXsrfCookie();
            const response = await fetch(
                `/api/digitisation/jobs/${encodeURIComponent(jobId)}/images/${selectedCard.image_id}/details`,
                {
                    method: 'POST',
                    headers: {
                        Accept: 'application/json',
                        'Content-Type': 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                        ...(csrfToken !== ''
                            ? {
                                  'X-XSRF-TOKEN': csrfToken,
                              }
                            : {}),
                    },
                    credentials: 'same-origin',
                    body: JSON.stringify({
                        editable_details: {
                            ...formData,
                            // The actual link to the catalog (see
                            // HerbariumSheetIngestionService::publishFromImage())
                            // - formData.species is only ever its display text.
                            species_plant_id:
                                speciesPlantId !== null
                                    ? String(speciesPlantId)
                                    : '',
                        },
                    }),
                },
            );

            const payload = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(
                    payload.message || t('ocrResults.msg.saveFailed'),
                );
            }

            const nextEditable = normalizeEditableDetails(
                payload.editable_details,
            );
            const nextLlmVerified =
                payload.llm_verified && typeof payload.llm_verified === 'object'
                    ? (payload.llm_verified as Record<string, unknown>)
                    : selectedCard.llm_verified;
            const nextSheetId: number | null =
                typeof payload.herbarium_sheet_id === 'number'
                    ? payload.herbarium_sheet_id
                    : (selectedCard.herbarium_sheet_id ?? null);

            setData((prev) => {
                if (!prev) return prev;
                return {
                    ...prev,
                    images: prev.images.map((img) =>
                        img.image_id === selectedCard.image_id
                            ? {
                                  ...img,
                                  editable_details: nextEditable,
                                  llm_verified: nextLlmVerified,
                                  herbarium_sheet_id: nextSheetId,
                              }
                            : img,
                    ),
                };
            });

            setFormData(buildEditableFormData(nextEditable));
            setSaveSuccess(
                [payload.message, payload.sheet_warning]
                    .filter((part): part is string => typeof part === 'string' && part !== '')
                    .join(' '),
            );
        } catch (err) {
            setSaveError(
                err instanceof Error
                    ? err.message
                    : t('ocrResults.msg.saveFailed'),
            );
        } finally {
            setIsSaving(false);
        }
    };

    const [isRemovingSheet, setIsRemovingSheet] = useState(false);

    const handleRemoveHerbariumSheet = async () => {
        if (!jobId || !selectedCard) {
            return;
        }

        setIsRemovingSheet(true);
        setSaveError(null);
        setSaveSuccess(null);

        try {
            const csrfToken = resolveXsrfCookie();
            const response = await fetch(
                `/api/digitisation/jobs/${encodeURIComponent(jobId)}/images/${selectedCard.image_id}/herbarium-sheet`,
                {
                    method: 'DELETE',
                    headers: {
                        Accept: 'application/json',
                        ...(csrfToken !== ''
                            ? {
                                  'X-XSRF-TOKEN': csrfToken,
                              }
                            : {}),
                    },
                    credentials: 'same-origin',
                },
            );

            const payload = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(
                    payload.message || t('ocrResults.msg.removeFailed'),
                );
            }

            setData((prev) => {
                if (!prev) return prev;
                return {
                    ...prev,
                    images: prev.images.map((img) =>
                        img.image_id === selectedCard.image_id
                            ? { ...img, herbarium_sheet_id: null }
                            : img,
                    ),
                };
            });

            setSaveSuccess(payload.message || t('ocrResults.msg.sampleRemoved'));
        } catch (err) {
            setSaveError(
                err instanceof Error
                    ? err.message
                    : t('ocrResults.msg.removeFailed'),
            );
        } finally {
            setIsRemovingSheet(false);
        }
    };

    const panZoom = useImagePanZoom();
    const { reset: resetZoom } = panZoom;
    const [imageView, setImageView] = useState<'original' | 'corrected'>(
        'corrected',
    );
    const [isCompareOpen, setIsCompareOpen] = useState(false);

    const hasCorrectedImage =
        selectedCard?.cc_decision === 'corrected' &&
        !!selectedCard.corrected_preview_url;
    // Shows the (already-cached, S3-direct) thumbnail immediately and swaps to
    // the full-resolution original once it has preloaded in the background,
    // instead of blocking the compare view on a multi-MB download every time
    // it opens.
    const originalImageUrl =
        useProgressiveImage(selectedCard?.preview_url, selectedCard?.full_url) ??
        undefined;
    const displayedImageUrl =
        imageView === 'corrected' && hasCorrectedImage
            ? selectedCard!.corrected_preview_url!
            : originalImageUrl;

    // Inertia jumps to the #hash section on arrival; re-snap once after data loads
    // because the content above it grows and pushes the section down
    useEffect(() => {
        if (loading || didScrollToSection.current) return;
        didScrollToSection.current = true;

        const hash = window.location.hash.slice(1);
        if (!hash) return;
        requestAnimationFrame(() => {
            document
                .getElementById(hash)
                ?.scrollIntoView({ behavior: 'auto', block: 'start' });
        });
    }, [loading]);

    // Reset zoom, position, and view mode when switching between images
    useEffect(() => {
        resetZoom();
        setImageView('corrected');
        setIsCompareOpen(false);
    }, [selectedImageId, resetZoom]);

    const orderedFormEntries = useMemo(() => {
        return OCR_FIELD_DISPLAY_ORDER.map(
            (fieldKey) => [fieldKey, formData[fieldKey] ?? ''] as const,
        );
    }, [formData]);

    const rawOcrText = useMemo(
        () => extractRawOcrText(selectedCard ?? null),
        [selectedCard],
    );

    const isOcrPending =
        loading ||
        (!!selectedCard &&
            selectedCard.ocr_status !== 'completed' &&
            selectedCard.ocr_status !== 'failed');

    return (
        <PageContainer>
            <AppSidebar />

            <MainContent>
                <ContentWrapper $maxWidth="100%">
                    <BackLink href="/job" style={{ marginBottom: '0.5rem' }}>
                        {t('common.backTo', { page: t('job.title') })}
                    </BackLink>
                    <Header id="plant-digitisation">
                        <h1>{t('digitisation.title')}</h1>
                        <p>{t('ocrResults.subtitle')}</p>
                    </Header>

                    <WorkflowStepper
                        steps={workflowProgress.steps.map((step) => ({
                            ...step,
                            label: t(`digitisation.steps.s${step.id}`),
                        }))}
                        compact
                    />

                    <StatusPanel>
                        <StatusPanelBody>
                            <DetailsTable>
                                <InfoRow>
                                    <label>{t('ocrResults.job')}</label>
                                    <span>{jobId ?? '-'}</span>
                                </InfoRow>
                                <InfoRow>
                                    <label>{t('ocrResults.images')}</label>
                                    <span>
                                        {t('ocrResults.imagesSummary', {
                                            uploaded: data?.uploaded_images_count ?? 0,
                                            accepted: data?.accepted_images_count ?? 0,
                                            rejected: data?.rejected_images_count ?? 0,
                                        })}
                                    </span>
                                </InfoRow>
                                {stalledServices.length > 0 ? (
                                    <InfoRow>
                                        <label>{t('ocrResults.warningLabel')}</label>
                                        <span>
                                            <StallWarning>
                                                <span>&#9888;</span>
                                                <span>
                                                    <strong>
                                                        {t('ocrResults.stallTitle', {
                                                            services: stalledServices.join(t('ocrResults.stallJoin')),
                                                        })}
                                                    </strong>{' '}
                                                    {t('ocrResults.stallBody')}
                                                </span>
                                            </StallWarning>
                                        </span>
                                    </InfoRow>
                                ) : null}
                                {error ? (
                                    <InfoRow>
                                        <label>{t('ocrResults.errorLabel')}</label>
                                        <span>
                                            <ErrorText>{error}</ErrorText>
                                        </span>
                                    </InfoRow>
                                ) : null}
                                {!error && data?.ocr_error_message ? (
                                    <InfoRow>
                                        <label>{t('ocrResults.errorLabel')}</label>
                                        <span>
                                            <ErrorText>{data.ocr_error_message}</ErrorText>
                                        </span>
                                    </InfoRow>
                                ) : null}
                            </DetailsTable>

                            <RunDetailsTable>
                                <RunDetailRow>
                                    <RunDetailHead>
                                        <label>{t('ocrResults.ocrLabel')}</label>
                                        <RunDetailValue $color={toneHex(toneForStatus(statusText))}>
                                            {translateStatus(statusText)}
                                        </RunDetailValue>
                                    </RunDetailHead>
                                    {ocrTiming ? <RunDetailMeta>{ocrTiming}</RunDetailMeta> : null}
                                </RunDetailRow>
                                <RunDetailRow>
                                    <RunDetailHead>
                                        <label>{t('ocrResults.herbascanLabel')}</label>
                                        <RunDetailValue $color={toneHex(herbascanTone)}>
                                            {translateStatus(herbascanStatus)}
                                        </RunDetailValue>
                                    </RunDetailHead>
                                    {herbascanTiming ? <RunDetailMeta>{herbascanTiming}</RunDetailMeta> : null}
                                </RunDetailRow>
                            </RunDetailsTable>

                            <ActionArea>
                                {workflowProgress.isCompleted ? (
                                    <GalleryColumn $divided>
                                        <PrimaryButton
                                            type="button"
                                            style={{ width: '100%', padding: '0.6rem 1.1rem' }}
                                            onClick={() => router.visit('/species?tab=specimens')}
                                        >
                                            {t('ocrResults.viewInGallery')}
                                        </PrimaryButton>
                                        <SaveReminderText>
                                            {t('ocrResults.saveReminder')}
                                        </SaveReminderText>
                                    </GalleryColumn>
                                ) : null}
                            </ActionArea>
                        </StatusPanelBody>
                    </StatusPanel>

                    <LayoutGrid>
                        <PreviewCard>
                            <ImageStage>
                                {selectedCard?.preview_url ? (
                                    <>
                                        <ZoomControls>
                                            <ZoomButton
                                                onClick={panZoom.zoomIn}
                                                title={t('digitisation.zoomIn')}
                                                disabled={!panZoom.canZoomIn}
                                            >
                                                <Plus size={14} />
                                            </ZoomButton>
                                            <ZoomButton
                                                onClick={panZoom.zoomOut}
                                                title={t('digitisation.zoomOut')}
                                                disabled={!panZoom.canZoomOut}
                                            >
                                                <Minus size={14} />
                                            </ZoomButton>
                                            <ResetZoomButton
                                                onClick={panZoom.reset}
                                                title={t('digitisation.resetZoom')}
                                                aria-label={t('digitisation.resetZoom')}
                                                disabled={panZoom.isDefault}
                                            >
                                                <Scan size={14} />
                                            </ResetZoomButton>
                                        </ZoomControls>
                                        <StageImage
                                            src={displayedImageUrl}
                                            alt={selectedCard.original_filename}
                                            onError={noImage.onError}
                                            $rotation={
                                                selectedRotationCorrection
                                            }
                                            $scale={panZoom.scale}
                                            $x={panZoom.position.x}
                                            $y={panZoom.position.y}
                                            $isDragging={panZoom.isDragging}
                                            {...panZoom.bind}
                                            style={panZoom.style}
                                        />
                                    </>
                                ) : selectedCard ? (
                                    <PlaceholderText>
                                        {selectedCard.original_filename}
                                    </PlaceholderText>
                                ) : loading ? (
                                    <LoadingIndicator
                                        label={t('ocrResults.loadingResults')}
                                    />
                                ) : (
                                    <PlaceholderText>
                                        {t('ocrResults.noImageSelected')}
                                    </PlaceholderText>
                                )}
                            </ImageStage>
                            {selectedCard?.preview_url && hasCorrectedImage ? (
                                <ViewControls>
                                    <AccentToggleGroup
                                        type="single"
                                        variant="outline"
                                        size="sm"
                                        value={imageView}
                                        onValueChange={(value) => {
                                            if (value) {
                                                setImageView(
                                                    value as
                                                        | 'original'
                                                        | 'corrected',
                                                );
                                            }
                                        }}
                                    >
                                        <ToggleGroupItem value="original">
                                            {t('ocrResults.viewOriginal')}
                                        </ToggleGroupItem>
                                        <ToggleGroupItem value="corrected">
                                            {t('ocrResults.viewCorrected')}
                                        </ToggleGroupItem>
                                    </AccentToggleGroup>
                                    <CompareButton
                                        type="button"
                                        onClick={() => setIsCompareOpen(true)}
                                        title={t('ocrResults.compareAria')}
                                        aria-label={t('ocrResults.compareAria')}
                                    >
                                        <Columns2 size={14} />
                                        {t('ocrResults.compare')}
                                    </CompareButton>
                                </ViewControls>
                            ) : null}
                        </PreviewCard>

                        <DetailsSidebar>
                            <DetailsScroll>
                            <DetailsTitle>{t('ocrResults.details')}</DetailsTitle>

                            <Form id="ocr-details-form" onSubmit={handleSave}>
                                <div
                                    style={{
                                        flex: 1,
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '1.5rem',
                                    }}
                                >
                                    {saveSuccess ? (
                                        <SaveMessage $tone="success">
                                            {saveSuccess}
                                        </SaveMessage>
                                    ) : null}
                                    {saveError ? (
                                        <SaveMessage $tone="error">
                                            {saveError}
                                        </SaveMessage>
                                    ) : null}

                                    <SelectWrap>
                                        <label>{t('ocrResults.image')}</label>
                                        <select
                                            value={selectedImageId ?? ''}
                                            onChange={(e) =>
                                                setSelectedImageId(
                                                    Number(e.target.value),
                                                )
                                            }
                                            disabled={cards.length === 0}
                                        >
                                            {cards.length === 0 ? (
                                                <option value="">
                                                    {t('ocrResults.noOcrImages')}
                                                </option>
                                            ) : null}
                                            {cards.map((card) => (
                                                <option
                                                    key={card.image_id}
                                                    value={card.image_id}
                                                >
                                                    {card.original_filename}
                                                </option>
                                            ))}
                                        </select>
                                    </SelectWrap>

                                    {isOcrPending
                                        ? OCR_FIELD_DISPLAY_ORDER.map(
                                              (fieldKey, i) => (
                                                  <InputGroup key={fieldKey}>
                                                      <label>
                                                          {t(`ocrResults.fields.${fieldKey}`)}
                                                      </label>
                                                      <SkeletonBar
                                                          $width={
                                                              [
                                                                  '72%',
                                                                  '55%',
                                                                  '60%',
                                                                  '80%',
                                                                  '65%',
                                                                  '90%',
                                                                  '45%',
                                                                  '70%',
                                                                  '75%',
                                                                  '68%',
                                                                  '52%',
                                                              ][i] ?? '70%'
                                                          }
                                                      />
                                                  </InputGroup>
                                              ),
                                          )
                                        : orderedFormEntries.map(
                                              ([fieldKey, fieldValue]) => (
                                                  <InputGroup key={fieldKey}>
                                                      <label>
                                                          {t(`ocrResults.fields.${fieldKey}`)}
                                                      </label>
                                                      {fieldKey === 'species' ? (
                                                          // The name itself is still free text
                                                          // (typo-fixes, subspecies, anything the
                                                          // catalog doesn't have yet) - SpeciesPicker
                                                          // below is a second, optional control that
                                                          // links the sheet to an exact catalog row
                                                          // for species-page grouping. Typing here
                                                          // clears that link (species_plant_id) since
                                                          // a hand-edited name is no longer guaranteed
                                                          // to match it - see
                                                          // HerbariumSheetIngestionService::
                                                          // resolveSpeciesById().
                                                          <>
                                                              <input
                                                                  type="text"
                                                                  name={fieldKey}
                                                                  placeholder={t('ocrResults.enterPlaceholder', {
                                                                      field: t(`ocrResults.fields.${fieldKey}`),
                                                                  })}
                                                                  value={fieldValue}
                                                                  onChange={(e) => {
                                                                      handleFieldValueChange(fieldKey, e.target.value);
                                                                      setSpeciesPlantId(null);
                                                                  }}
                                                              />
                                                              <SpeciesLinkLabel>
                                                                  {t('ocrResults.speciesLinkLabel')}
                                                              </SpeciesLinkLabel>
                                                              <SpeciesPicker
                                                                  idPrefix={`ocr-field-${fieldKey}-link`}
                                                                  value={fieldValue}
                                                                  onChange={(value, plantId) => {
                                                                      // Only overwrite the free-text
                                                                      // name on an actual pick - its
                                                                      // own Clear button fires this
                                                                      // with ('', null) too, and that
                                                                      // should only drop the link, not
                                                                      // the typed name.
                                                                      if (plantId !== null) {
                                                                          handleFieldValueChange(fieldKey, value);
                                                                      }
                                                                      setSpeciesPlantId(plantId);
                                                                  }}
                                                              />
                                                          </>
                                                      ) : fieldKey === 'collection_date' ? (
                                                          // Year/Month/Day selects, not free text -
                                                          // see annotate.tsx's structured-fields editor
                                                          // for why (herbarium_sheets.collection_date is
                                                          // a real DATETIME column with no partial-date
                                                          // type, so typing a full date here would tempt
                                                          // a guessed day/month into looking observed).
                                                          <CollectionDatePicker
                                                              idPrefix={`ocr-field-${fieldKey}`}
                                                              value={fieldValue}
                                                              onChange={(value) =>
                                                                  handleFieldValueChange(fieldKey, value)
                                                              }
                                                          />
                                                      ) : fieldKey === 'country' ? (
                                                          // Searchable, constrained to Asia - see
                                                          // CountryPicker.tsx for why a plain text
                                                          // input isn't used here anymore.
                                                          <CountryPicker
                                                              idPrefix={`ocr-field-${fieldKey}`}
                                                              value={fieldValue}
                                                              onChange={(value) =>
                                                                  handleFieldValueChange(fieldKey, value)
                                                              }
                                                          />
                                                      ) : fieldKey === 'coordinates' ? (
                                                          <React.Suspense fallback={<MapLoadingPlaceholder />}>
                                                              <CoordinatePicker
                                                                  // Remounts (and so resets to the right
                                                                  // initial view) when the reviewer picks a
                                                                  // different image - MapContainer doesn't
                                                                  // recenter an already-mounted map just
                                                                  // because its lat/lng props change.
                                                                  key={`coord-${selectedImageId ?? 'none'}`}
                                                                  lat={parseDecimalCoordinates(fieldValue)?.lat ?? null}
                                                                  lng={parseDecimalCoordinates(fieldValue)?.lng ?? null}
                                                                  onPick={(lat, lng) =>
                                                                      handleFieldValueChange(
                                                                          fieldKey,
                                                                          `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
                                                                      )
                                                                  }
                                                              />
                                                          </React.Suspense>
                                                      ) : (
                                                          <input
                                                              type="text"
                                                              name={fieldKey}
                                                              placeholder={t('ocrResults.enterPlaceholder', {
                                                                  field: t(`ocrResults.fields.${fieldKey}`),
                                                              })}
                                                              value={fieldValue}
                                                              onChange={
                                                                  handleInputChange
                                                              }
                                                          />
                                                      )}
                                                  </InputGroup>
                                              ),
                                          )}

                                    <RawOcrGroup>
                                        <label>
                                            {t('ocrResults.rawOcrText')}
                                        </label>
                                        {isOcrPending ? (
                                            <div
                                                style={{
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                    gap: '0.5rem',
                                                    paddingTop: '0.25rem',
                                                }}
                                            >
                                                <SkeletonBar $width="100%" />
                                                <SkeletonBar $width="85%" />
                                                <SkeletonBar $width="92%" />
                                                <SkeletonBar $width="60%" />
                                            </div>
                                        ) : (
                                            <RawOcrPanel>
                                                {rawOcrText || (
                                                    <RawOcrPlaceholder>
                                                        {selectedCard
                                                            ? t('ocrResults.noRawText')
                                                            : t('ocrResults.selectToViewRaw')}
                                                    </RawOcrPlaceholder>
                                                )}
                                            </RawOcrPanel>
                                        )}
                                    </RawOcrGroup>

                                    {/* DEBUG PANEL — remove before production */}
                                    {/* <details style={{ fontSize: typography.sizes.small, fontFamily: "monospace", color: "#64748b" }}>
                    <summary style={{ cursor: "pointer", fontWeight: 700, marginBottom: "0.5rem" }}>
                      Debug: selected card payload
                    </summary>
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                      <div>
                        <strong>ocr_text:</strong>{" "}
                        {selectedCard?.ocr_text === undefined
                          ? "key missing from API response"
                          : selectedCard.ocr_text === null
                          ? "null"
                          : `"${String(selectedCard.ocr_text).slice(0, 120)}…"`}
                      </div>
                      <div>
                        <strong>rawOcrText (resolved):</strong>{" "}
                        {rawOcrText === "" ? "empty string" : `"${rawOcrText.slice(0, 120)}…"`}
                      </div>
                      <div>
                        <strong>llm_verified keys (should be only field_validation + confidence):</strong>{" "}
                        {selectedCard
                          ? Object.keys(selectedCard.llm_verified ?? {}).join(", ") || "(none)"
                          : "no card selected"}
                      </div>
                      <div>
                        <strong>formInitKey (ref):</strong>{" "}
                        {formInitKeyRef.current ?? "null"}
                      </div>
                      <div>
                        <strong>Full selectedCard JSON:</strong>
                        <pre
                          style={{
                            marginTop: "0.25rem",
                            padding: "0.5rem",
                            background: "#f3f4f6",
                            borderRadius: "0.4rem",
                            overflowX: "auto",
                            whiteSpace: "pre-wrap",
                            wordBreak: "break-all",
                            maxHeight: "200px",
                            overflowY: "auto",
                          }}
                        >
                          {selectedCard ? JSON.stringify(selectedCard, null, 2) : "null"}
                        </pre>
                      </div>
                    </div>
                  </details> */}
                                </div>

                            </Form>
                            </DetailsScroll>

                            {selectedCard ? (
                                <DetailsFooter>
                                    <SaveButton
                                        type="submit"
                                        form="ocr-details-form"
                                        disabled={!selectedCard || isSaving}
                                    >
                                        {isSaving ? t('common.saving') : t('common.save')}
                                    </SaveButton>
                                    {selectedCard.herbarium_sheet_id ? (
                                        <RemoveSheetButton
                                            type="button"
                                            disabled={isRemovingSheet}
                                            onClick={handleRemoveHerbariumSheet}
                                        >
                                            {isRemovingSheet
                                                ? t('ocrResults.removing')
                                                : t('ocrResults.removeSample')}
                                        </RemoveSheetButton>
                                    ) : null}
                                </DetailsFooter>
                            ) : null}
                        </DetailsSidebar>
                    </LayoutGrid>

                    <OutputsSection id="persisted-outputs">
                        <OutputsTitle>{t('ocrResults.persistedOutputs')}</OutputsTitle>
                        <FilterCaption>
                            {selectedCard
                                ? t('ocrResults.filteredBy', { name: selectedCard.original_filename })
                                : t('ocrResults.selectToFilter')}
                        </FilterCaption>
                        {outputsError ? (
                            <ErrorText>{outputsError}</ErrorText>
                        ) : null}

                        <OutputsStack>
                            <OutputCard>
                                <OutputCardTitle>
                                    {t('ocrResults.measurements')}
                                </OutputCardTitle>

                                {outputs?.segmentation_review &&
                                    outputs.segmentation_review.sheets_total > 0 &&
                                    outputs.segmentation_review.url && (
                                        <ReviewBanner
                                            $done={
                                                outputs.segmentation_review.sheets_unreviewed === 0
                                            }
                                        >
                                            <span>
                                                {outputs.segmentation_review.sheets_unreviewed > 0
                                                    ? t('segmentationReview.banner', {
                                                          n: outputs.segmentation_review
                                                              .sheets_unreviewed,
                                                      })
                                                    : t('segmentationReview.bannerDone', {
                                                          n: outputs.segmentation_review.sheets_total,
                                                      })}
                                            </span>
                                            <ReviewBannerButton
                                                type="button"
                                                onClick={() =>
                                                    router.visit(
                                                        outputs.segmentation_review!.url!,
                                                    )
                                                }
                                            >
                                                {t('segmentationReview.openReview')}
                                            </ReviewBannerButton>
                                        </ReviewBanner>
                                    )}

                                {filteredMeasurements.length === 0 ? (
                                    <EmptyOutputText>
                                        {!selectedCard
                                            ? t('ocrResults.selectForMeasurements')
                                            : herbascanStatus === 'completed'
                                              ? t('ocrResults.noMeasurementsMatched')
                                              : t('ocrResults.measurementsPending')}
                                    </EmptyOutputText>
                                ) : (
                                    <MeasurementsTableWrap>
                                        <MeasurementsTable>
                                            <thead>
                                                <tr>
                                                    <th>{t('ocrResults.table.leaf')}</th>
                                                    <th>{t('ocrResults.table.type')}</th>
                                                    <th>{t('ocrResults.table.area')}</th>
                                                    <th>{t('ocrResults.table.perimeter')}</th>
                                                    <th>{t('ocrResults.table.aspectRatio')}</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {filteredMeasurements.map(
                                                    (measurement) => {
                                                        const crop =
                                                            cropByMeasurement.get(
                                                                measurement.measurement_id,
                                                            ) ?? null;
                                                        const isCropSelected =
                                                            crop !== null &&
                                                            selectedLeafComponent
                                                                ?.artifact
                                                                .artifact_id ===
                                                                crop.artifact
                                                                    .artifact_id;
                                                        return (
                                                        <MeasurementRow
                                                            key={
                                                                measurement.measurement_id
                                                            }
                                                            $selected={
                                                                isCropSelected
                                                            }
                                                        >
                                                            <td>
                                                                {crop?.artifact
                                                                    .preview_url ? (
                                                                    <MeasurementThumb
                                                                        type="button"
                                                                        $selected={
                                                                            isCropSelected
                                                                        }
                                                                        aria-pressed={
                                                                            isCropSelected
                                                                        }
                                                                        title={t(
                                                                            'ocrResults.table.showLeaf',
                                                                        )}
                                                                        onClick={() => {
                                                                            setSelectedLeafComponent(
                                                                                isCropSelected
                                                                                    ? null
                                                                                    : crop,
                                                                            );
                                                                            document
                                                                                .querySelector(
                                                                                    `[data-artifact-id="${crop.artifact.artifact_id}"]`,
                                                                                )
                                                                                ?.scrollIntoView(
                                                                                    {
                                                                                        block: 'nearest',
                                                                                        behavior:
                                                                                            'smooth',
                                                                                    },
                                                                                );
                                                                        }}
                                                                    >
                                                                        <img
                                                                            src={
                                                                                crop
                                                                                    .artifact
                                                                                    .preview_url
                                                                            }
                                                                            alt=""
                                                                            loading="lazy"
                                                                            onError={noImage.onError}
                                                                        />
                                                                    </MeasurementThumb>
                                                                ) : (
                                                                    '-'
                                                                )}
                                                            </td>
                                                            <td>
                                                                {translateMeasurementType(
                                                                    measurement.component_type ??
                                                                        measurement.component_name,
                                                                )}
                                                                {measurement.review_status ===
                                                                    'edited' && (
                                                                    <ReviewTag>
                                                                        {t(
                                                                            'segmentationReview.componentStatus.edited',
                                                                        )}
                                                                    </ReviewTag>
                                                                )}
                                                            </td>
                                                            <td>
                                                                {formatNumber(
                                                                    measurement.area,
                                                                )}
                                                            </td>
                                                            <td>
                                                                {formatNumber(
                                                                    measurement.perimeter,
                                                                )}
                                                            </td>
                                                            <td>
                                                                {formatAspectRatio(
                                                                    measurement.aspect_ratio,
                                                                )}
                                                            </td>
                                                        </MeasurementRow>
                                                        );
                                                    },
                                                )}
                                            </tbody>
                                        </MeasurementsTable>
                                    </MeasurementsTableWrap>
                                )}
                            </OutputCard>

                            <OutputCard>
                                <OutputCardTitle>
                                    {t('ocrResults.leafComponents')}
                                </OutputCardTitle>

                                {filteredSegmentations.length === 0 ? (
                                    <EmptyOutputText>
                                        {!selectedCard
                                            ? t('ocrResults.selectForLeaf')
                                            : herbascanStatus === 'completed'
                                              ? t('ocrResults.noLeafMatched')
                                              : t('ocrResults.leafPending')}
                                    </EmptyOutputText>
                                ) : (
                                    <SegmentationGroups>
                                        {groupedSegmentations.map((group) => {
                                            const selectedInGroup =
                                                selectedLeafComponent &&
                                                group.components.some(
                                                    (lc) =>
                                                        lc.artifact
                                                            .artifact_id ===
                                                        selectedLeafComponent
                                                            .artifact
                                                            .artifact_id,
                                                );
                                            return (
                                                <SegmentationGroupCard
                                                    key={group.key}
                                                >
                                                    <SegmentationGroupHeader>
                                                        <SegmentationGroupTitle>
                                                            {translateGroupTitle(group)}
                                                        </SegmentationGroupTitle>
                                                        <SegmentationGroupCount>
                                                            {t(
                                                                group.components.length === 1
                                                                    ? 'ocrResults.imageCount'
                                                                    : 'ocrResults.imagesCount',
                                                                { n: group.components.length },
                                                            )}
                                                        </SegmentationGroupCount>
                                                    </SegmentationGroupHeader>

                                                    <SegmentationGrid>
                                                        {group.components.map(
                                                            (lc) => {
                                                                const isSelected =
                                                                    selectedLeafComponent
                                                                        ?.artifact
                                                                        .artifact_id ===
                                                                    lc.artifact
                                                                        .artifact_id;
                                                                return (
                                                                    <SegmentationTile
                                                                        key={
                                                                            lc
                                                                                .artifact
                                                                                .artifact_id
                                                                        }
                                                                    >
                                                                        <SegmentationThumbButton
                                                                            data-artifact-id={
                                                                                lc.artifact.artifact_id
                                                                            }
                                                                            $selected={
                                                                                isSelected
                                                                            }
                                                                            title={
                                                                                lc
                                                                                    .artifact
                                                                                    .source_path
                                                                            }
                                                                            onClick={() =>
                                                                                setSelectedLeafComponent(
                                                                                    isSelected
                                                                                        ? null
                                                                                        : lc,
                                                                                )
                                                                            }
                                                                            aria-pressed={
                                                                                isSelected
                                                                            }
                                                                        >
                                                                            <img
                                                                                src={
                                                                                    lc
                                                                                        .artifact
                                                                                        .preview_url ||
                                                                                    noImage.src
                                                                                }
                                                                                alt={
                                                                                    lc
                                                                                        .artifact
                                                                                        .source_path
                                                                                }
                                                                                loading="lazy"
                                                                                onError={noImage.onError}
                                                                            />
                                                                        </SegmentationThumbButton>
                                                                    </SegmentationTile>
                                                                );
                                                            },
                                                        )}
                                                    </SegmentationGrid>

                                                    {selectedInGroup &&
                                                    selectedLeafComponent ? (
                                                        <LeafDetailPanel>
                                                            <LeafDetailHeader>
                                                                <LeafDetailTitle>
                                                                    {formatReadableLabel(
                                                                        selectedLeafComponent
                                                                            .measurement
                                                                            ?.component_name ??
                                                                            selectedLeafComponent.artifact.source_path
                                                                                .split(
                                                                                    '/',
                                                                                )
                                                                                .pop()
                                                                                ?.replace(/\.[^.]+$/, '') ??
                                                                            t('ocrResults.leafComponent'),
                                                                    )}
                                                                </LeafDetailTitle>
                                                                {selectedLeafComponent
                                                                    .artifact
                                                                    .preview_url ? (
                                                                    <LeafDetailViewBtn
                                                                        type="button"
                                                                        onClick={() =>
                                                                            setPreviewArtifact(
                                                                                selectedLeafComponent.artifact,
                                                                            )
                                                                        }
                                                                    >
                                                                        {t('ocrResults.viewFullImage')}
                                                                    </LeafDetailViewBtn>
                                                                ) : null}
                                                            </LeafDetailHeader>

                                                            {selectedLeafComponent.measurement ? (
                                                                <LeafMeasurementGrid>
                                                                    <LeafMeasurementItem>
                                                                        <LeafMeasurementLabel>
                                                                            {t('ocrResults.table.type')}
                                                                        </LeafMeasurementLabel>
                                                                        <LeafMeasurementValue>
                                                                            {translateMeasurementType(
                                                                                selectedLeafComponent
                                                                                    .measurement
                                                                                    .component_type,
                                                                            )}
                                                                        </LeafMeasurementValue>
                                                                    </LeafMeasurementItem>
                                                                    <LeafMeasurementItem>
                                                                        <LeafMeasurementLabel>
                                                                            {t('ocrResults.table.area')}
                                                                        </LeafMeasurementLabel>
                                                                        <LeafMeasurementValue>
                                                                            {formatNumber(
                                                                                selectedLeafComponent
                                                                                    .measurement
                                                                                    .area,
                                                                            )}
                                                                        </LeafMeasurementValue>
                                                                    </LeafMeasurementItem>
                                                                    <LeafMeasurementItem>
                                                                        <LeafMeasurementLabel>
                                                                            {t('ocrResults.table.perimeter')}
                                                                        </LeafMeasurementLabel>
                                                                        <LeafMeasurementValue>
                                                                            {formatNumber(
                                                                                selectedLeafComponent
                                                                                    .measurement
                                                                                    .perimeter,
                                                                            )}
                                                                        </LeafMeasurementValue>
                                                                    </LeafMeasurementItem>
                                                                    <LeafMeasurementItem>
                                                                        <LeafMeasurementLabel>
                                                                            {t('ocrResults.table.aspectRatio')}
                                                                        </LeafMeasurementLabel>
                                                                        <LeafMeasurementValue>
                                                                            {formatAspectRatio(
                                                                                selectedLeafComponent
                                                                                    .measurement
                                                                                    .aspect_ratio,
                                                                            )}
                                                                        </LeafMeasurementValue>
                                                                    </LeafMeasurementItem>
                                                                </LeafMeasurementGrid>
                                                            ) : (
                                                                <LeafNoMeasurementText>
                                                                    {t('ocrResults.noMeasurementData')}
                                                                </LeafNoMeasurementText>
                                                            )}
                                                        </LeafDetailPanel>
                                                    ) : null}
                                                </SegmentationGroupCard>
                                            );
                                        })}
                                    </SegmentationGroups>
                                )}
                            </OutputCard>

                            <OutputCard>
                                <OutputCardTitle>
                                    {t('ocrResults.plantComponents')}
                                </OutputCardTitle>

                                {groupedPlantComponents.length === 0 ? (
                                    <EmptyOutputText>
                                        {!selectedCard
                                            ? t('ocrResults.selectForPlantComponents')
                                            : t('ocrResults.noPlantComponentsMatched')}
                                    </EmptyOutputText>
                                ) : (
                                    <SegmentationGroups>
                                        {groupedPlantComponents.map((group) => (
                                            <SegmentationGroupCard key={group.key}>
                                                <SegmentationGroupHeader>
                                                    <SegmentationGroupTitle>
                                                        {translateClassName(group.key) ?? group.title}
                                                    </SegmentationGroupTitle>
                                                    <SegmentationGroupCount>
                                                        {t(
                                                            group.artifacts.length === 1
                                                                ? 'ocrResults.imageCount'
                                                                : 'ocrResults.imagesCount',
                                                            { n: group.artifacts.length },
                                                        )}
                                                    </SegmentationGroupCount>
                                                </SegmentationGroupHeader>

                                                <SegmentationGrid>
                                                    {group.artifacts.map((artifact) => (
                                                        <SegmentationTile key={artifact.artifact_id}>
                                                            <SegmentationThumbButton
                                                                $selected={false}
                                                                title={artifact.source_path}
                                                                onClick={() =>
                                                                    setPreviewArtifact(artifact)
                                                                }
                                                            >
                                                                <img
                                                                    src={artifact.preview_url || noImage.src}
                                                                    alt={artifact.source_path}
                                                                    onError={noImage.onError}
                                                                    loading="lazy"
                                                                />
                                                            </SegmentationThumbButton>
                                                        </SegmentationTile>
                                                    ))}
                                                </SegmentationGrid>
                                            </SegmentationGroupCard>
                                        ))}
                                    </SegmentationGroups>
                                )}
                            </OutputCard>
                        </OutputsStack>
                    </OutputsSection>

                    {previewArtifact?.preview_url ? (
                        <SegmentationPreviewBackdrop
                            role="presentation"
                            onClick={closePreviewArtifact}
                        >
                            <SegmentationPreviewDialog
                                role="dialog"
                                aria-modal="true"
                                aria-label={t('ocrResults.previewAria')}
                                onClick={(event) => event.stopPropagation()}
                            >
                                <SegmentationPreviewHeader>
                                    <SegmentationPreviewTitle>
                                        {previewArtifact.source_path}
                                    </SegmentationPreviewTitle>
                                    <SegmentationPreviewClose
                                        type="button"
                                        onClick={closePreviewArtifact}
                                        aria-label={t('ocrResults.closePreviewAria')}
                                    >
                                        ×
                                    </SegmentationPreviewClose>
                                </SegmentationPreviewHeader>

                                <SegmentationPreviewImageWrap>
                                    <SegmentationPreviewImage
                                        src={previewArtifact.preview_url}
                                        alt={previewArtifact.source_path}
                                        onError={noImage.onError}
                                    />
                                </SegmentationPreviewImageWrap>
                            </SegmentationPreviewDialog>
                        </SegmentationPreviewBackdrop>
                    ) : null}

                    {isCompareOpen && selectedCard && hasCorrectedImage ? (
                        <SegmentationPreviewBackdrop
                            role="presentation"
                            onClick={() => setIsCompareOpen(false)}
                        >
                            <CompareDialog
                                role="dialog"
                                aria-modal="true"
                                aria-label={t('ocrResults.compareTitle')}
                                onClick={(event) => event.stopPropagation()}
                            >
                                <SegmentationPreviewHeader>
                                    <SegmentationPreviewTitle>
                                        {t('ocrResults.compareTitle')}
                                        {' — '}
                                        {selectedCard.original_filename}
                                    </SegmentationPreviewTitle>
                                    <SegmentationPreviewClose
                                        type="button"
                                        onClick={() => setIsCompareOpen(false)}
                                        aria-label={t('ocrResults.closeCompareAria')}
                                    >
                                        ×
                                    </SegmentationPreviewClose>
                                </SegmentationPreviewHeader>

                                <CompareBody>
                                    <ComparePaneView
                                        src={originalImageUrl ?? ''}
                                        alt={selectedCard.original_filename}
                                        label={t('ocrResults.viewOriginal')}
                                        rotation={selectedRotationCorrection}
                                        zoomInLabel={t('digitisation.zoomIn')}
                                        zoomOutLabel={t('digitisation.zoomOut')}
                                        resetZoomLabel={t('digitisation.resetZoom')}
                                    />
                                    <ComparePaneView
                                        src={selectedCard.corrected_preview_url ?? ''}
                                        alt={selectedCard.original_filename}
                                        label={t('ocrResults.viewCorrected')}
                                        rotation={selectedRotationCorrection}
                                        zoomInLabel={t('digitisation.zoomIn')}
                                        zoomOutLabel={t('digitisation.zoomOut')}
                                        resetZoomLabel={t('digitisation.resetZoom')}
                                    />
                                </CompareBody>
                            </CompareDialog>
                        </SegmentationPreviewBackdrop>
                    ) : null}
                </ContentWrapper>
                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
