import { router, usePage } from '@inertiajs/react';
import {
    ArrowLeft,
    Download,
    FilePlus2,
    FileText,
    FolderOpen,
    ImagePlus,
    Info,
    Layers,
    List,
    Pencil,
    RotateCcw,
    Plus,
    Minus,
    Trash2,
    Upload,
    X,
} from 'lucide-react';
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { CollectionDatePicker } from '@/components/CollectionDatePicker';
import { UploadIconBadge } from '@/components/upload-icon-badge';
import {
    dismissBatchUploadResult,
    formatEta,
    getBatchUploadSnapshot,
    startBatchUpload,
    subscribeBatchUpload,
} from '@/lib/annotationBatchUploadManager';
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
    PrimaryButton,
    ResetZoomButton,
    ZoomButton,
    typography,
} from '@/styles/shared';

// Lazy: CoordinatePicker pulls in leaflet + the bundled world-atlas basemap
// data (~450KB gzip, see herbarium_digitisation/resources/js/pages/user/
// map.tsx's LocalBasemap for why that's bundled rather than a tile server).
// A static import here would force every visit to this page to eagerly
// fetch that, even for someone who never opens batch mode - this way it
// only loads the first time the coordinates field actually renders.
const CoordinatePicker = React.lazy(() => import('@/components/CoordinatePicker'));

// Matches the digitisation_pipeline OCR output layout: one folder per
// specimen containing raw_ocr.txt (the text fed to the VLM), concat.jpg
// (the concatenated region crops the VLM actually saw), and optionally
// other pipeline artifacts (metrics.json, ...) we ignore.
const RAW_OCR_FILENAME = 'raw_ocr.txt';
const CONCAT_FILENAME_PATTERN = /^concat\.(png|jpe?g)$/i;
const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png'];

type BatchEntry = {
    path: string;
    rawOcrFile: File;
    concatFile: File | null;
    originalFile: File | null;
    jsonFile: File | null;
};

type FileWithRelativePath = File & { webkitRelativePath?: string };

function parseBatchFolder(fileList: FileList): BatchEntry[] {
    const groups = new Map<string, FileWithRelativePath[]>();

    Array.from(fileList).forEach((file) => {
        const withPath = file as FileWithRelativePath;
        const relativePath = withPath.webkitRelativePath || file.name;
        const folderPath = relativePath.split('/').slice(0, -1).join('/');

        if (!groups.has(folderPath)) {
            groups.set(folderPath, []);
        }
        groups.get(folderPath)!.push(withPath);
    });

    const entries: BatchEntry[] = [];

    groups.forEach((files, folderPath) => {
        const rawOcrFile = files.find(
            (file) => file.name.toLowerCase() === RAW_OCR_FILENAME,
        );
        if (!rawOcrFile) return;

        const concatFile =
            files.find((file) => CONCAT_FILENAME_PATTERN.test(file.name)) ?? null;
        const originalFile =
            files.find(
                (file) =>
                    file !== concatFile &&
                    IMAGE_EXTENSIONS.some((ext) =>
                        file.name.toLowerCase().endsWith(ext),
                    ),
            ) ?? null;

        const jsonFile =
            files.find((file) => file.name.toLowerCase().endsWith('.json')) ?? null;

        entries.push({ path: folderPath, rawOcrFile, concatFile, originalFile, jsonFile });
    });

    return entries.sort((a, b) => a.path.localeCompare(b.path));
}

type ImageVersion = 'original' | 'concat';

function pickDefaultVersion(
    hasOriginal: boolean,
    hasConcat: boolean,
): ImageVersion {
    return hasOriginal || !hasConcat ? 'original' : 'concat';
}

type AnnotationListItem = {
    id: number;
    sourceFilename: string | null;
    title: string | null;
    annotatorName: string | null;
    hasOriginalImage: boolean;
    hasConcatImage: boolean;
    createdAt: string | null;
};

type BatchListItem = {
    id: number;
    name: string;
    total: number;
    uploaded: number;
    saved: number;
    createdAt: string | null;
};

type JobEntry = {
    id: number;
    sourceFilename: string | null;
    title: string | null;
    status: 'draft' | 'saved';
};

type ActiveJob = {
    id: number;
    name: string;
    total: number;
    entries: JobEntry[];
};

type AnnotationDetail = {
    id: number;
    herbariumSheetId?: number | null;
    sourceFilename: string | null;
    title: string | null;
    rawOcrText: string;
    editedDetails: Record<string, string>;
    originalImageUrl: string | null;
    concatImageUrl: string | null;
};

type PageProps = {
    annotations?: AnnotationListItem[];
    batches?: BatchListItem[];
    openAnnotation?: AnnotationDetail | null;
};

async function apiFetch(url: string, options: RequestInit = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            Accept: 'application/json',
            'X-XSRF-TOKEN': resolveXsrfCookie(),
            ...(options.body && !(options.body instanceof FormData)
                ? { 'Content-Type': 'application/json' }
                : {}),
            ...options.headers,
        },
        credentials: 'same-origin',
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(payload.message || 'Request failed.');
    }
    return payload;
}

const BackButton = styled.button`
    display: flex;
    align-items: center;
    gap: 0.4rem;
    align-self: flex-start;
    border: none;
    background: transparent;
    color: ${(p) => p.theme.mutedText};
    font-weight: 700;
    font-size: ${typography.sizes.small};
    cursor: pointer;
    margin-bottom: 1.5rem;
    padding: 0;

    &:hover {
        color: ${(p) => p.theme.accent};
    }
`;

const MenuGrid = styled.div`
    display: flex;
    gap: 1.5rem;
    flex-wrap: wrap;
`;

const MenuCard = styled.button`
    flex: 1;
    min-width: 280px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.75rem;
    text-align: left;
    padding: 2rem;
    border-radius: 1.5rem;
    border: 1px solid ${(p) => p.theme.mutedText}20;
    background: ${(p) => p.theme.cardBg};
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    cursor: pointer;
    transition: all 0.2s ease;

    &:hover {
        border-color: ${(p) => p.theme.accent};
        box-shadow: 0 10px 20px -8px rgba(0, 0, 0, 0.15);
        transform: translateY(-2px);
    }
`;

const MenuIcon = styled.div`
    width: 3rem;
    height: 3rem;
    border-radius: 1rem;
    background: ${(p) => p.theme.accent}20;
    color: ${(p) => p.theme.accent};
    display: flex;
    align-items: center;
    justify-content: center;
`;

const MenuTitle = styled.h3`
    font-size: ${typography.sizes.large};
    font-weight: 900;
    color: ${(p) => p.theme.text};
    margin: 0;
`;

const MenuDescription = styled.p`
    font-size: ${typography.sizes.small};
    color: ${(p) => p.theme.mutedText};
    margin: 0;
    line-height: 1.5;
`;

const MenuCount = styled.span`
    font-size: ${typography.sizes.small};
    font-weight: 800;
    color: ${(p) => p.theme.accent};
    text-transform: uppercase;
    letter-spacing: 0.05em;
`;

const ModeToggleRow = styled.div`
    display: flex;
    gap: 0.75rem;
    margin-bottom: 1.5rem;
`;

const ModeButton = styled.button<{ $active: boolean }>`
    padding: 0.55rem 1.1rem;
    border-radius: 0.75rem;
    border: 1.5px solid
        ${(p) => (p.$active ? p.theme.accent : p.theme.mutedText)}40;
    background: ${(p) => (p.$active ? p.theme.accent : p.theme.cardBg)};
    color: ${(p) => (p.$active ? '#fff' : p.theme.text)};
    font-weight: 700;
    font-size: ${typography.sizes.small};
    cursor: pointer;

    &:hover {
        border-color: ${(p) => p.theme.accent};
    }
`;

const BatchPanel = styled(GlassCard)`
    padding: 1.5rem;
    margin-bottom: 1.5rem;
`;

const BatchHeaderRow = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1rem;
`;

// Main batch panel + a persistent reference sidebar explaining the folder
// layout and prefill-key mechanics before the user commits to uploading -
// same two-column proportions as segmentation-review's Layout/Side (main
// content + fixed-width side panel), collapsing to one column on narrow
// screens.
const BatchImportLayout = styled.div`
    display: grid;
    grid-template-columns: minmax(0, 1fr) 20rem;
    gap: 1.25rem;
    align-items: start;
    margin-bottom: 1.5rem;

    @media (max-width: 900px) {
        grid-template-columns: minmax(0, 1fr);
    }
`;

const GuideSidebar = styled(GlassCard)`
    padding: 1.1rem 1.25rem;
    border-left: 4px solid ${(p) => p.theme.accent};
    font-size: ${typography.sizes.small};
    color: ${(p) => p.theme.text};
`;

const GuideHeading = styled.div`
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-weight: 900;
    margin-bottom: 0.75rem;
`;

const GuideSection = styled.div`
    margin-bottom: 1rem;

    &:last-of-type {
        margin-bottom: 0;
    }

    h4 {
        margin: 0 0 0.35rem;
        font-size: ${typography.sizes.small};
        font-weight: 800;
    }

    ul {
        margin: 0;
        padding-left: 1.1rem;
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
    }

    code {
        background: ${(p) => p.theme.background};
        padding: 0.1rem 0.3rem;
        border-radius: 0.3rem;
        font-size: 0.85em;
    }
`;

const GuideTextButton = styled.button`
    background: none;
    border: none;
    padding: 0;
    color: ${(p) => p.theme.accent};
    font-weight: 700;
    font-size: ${typography.sizes.small};
    cursor: pointer;

    &:hover {
        text-decoration: underline;
    }
`;

const EntryList = styled.div`
    max-height: 320px;
    overflow-y: auto;
    border-radius: 0.75rem;
    border: 1px solid ${(p) => p.theme.mutedText}30;
`;

const EntryRow = styled.button<{ $active: boolean }>`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    width: 100%;
    padding: 0.6rem 0.9rem;
    border: none;
    border-bottom: 1px solid ${(p) => p.theme.mutedText}20;
    background: ${(p) => (p.$active ? p.theme.accent + '20' : 'transparent')};
    color: ${(p) => p.theme.text};
    text-align: left;
    cursor: pointer;
    font-size: ${typography.sizes.small};

    &:last-child {
        border-bottom: none;
    }

    &:hover {
        background: ${(p) => p.theme.background};
    }

    span.path {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        flex: 1;
    }
`;

const EntryBadge = styled.span<{ $saved: boolean }>`
    flex-shrink: 0;
    font-size: 0.7rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    padding: 0.2rem 0.5rem;
    border-radius: 1rem;
    background: ${(p) => (p.$saved ? '#dcfce7' : p.theme.background)};
    color: ${(p) => (p.$saved ? '#166534' : p.theme.mutedText)};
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

const SectionTitle = styled.h2`
    font-size: ${typography.sizes.medium};
    font-weight: 900;
    color: ${(p) => p.theme.text};
    text-transform: uppercase;
    letter-spacing: 0.08em;
    margin: 0 0 0.9rem;
    padding-bottom: 0.5rem;
    border-bottom: 2px solid ${(p) => p.theme.accent}40;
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

const FieldGrid = styled.div`
    display: grid;
    gap: 0.9rem;
    margin-bottom: 1.5rem;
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

const ListTable = styled.table`
    width: 100%;
    border-collapse: collapse;
    text-align: left;

    th {
        padding: 0.85rem 1.25rem;
        background: ${(p) => p.theme.background};
        font-size: ${typography.sizes.small};
        text-transform: uppercase;
        color: ${(p) => p.theme.mutedText};
        letter-spacing: 0.05em;
    }

    td {
        padding: 0.85rem 1.25rem;
        border-bottom: 1px solid ${(p) => p.theme.background};
        font-size: ${typography.sizes.small};
        color: ${(p) => p.theme.text};
    }

    tr:hover td {
        background: ${(p) => p.theme.background}80;
    }
`;

const EntryTitle = styled.div`
    font-weight: 700;
`;

const EntrySource = styled.div`
    font-size: 0.75rem;
    color: ${(p) => p.theme.mutedText};
`;

const RowActions = styled.div`
    display: flex;
    gap: 0.75rem;

    button,
    a {
        display: inline-flex;
        align-items: center;
        border: none;
        background: transparent;
        cursor: pointer;
        color: ${(p) => p.theme.mutedText};
        text-decoration: none;

        &:hover {
            color: ${(p) => p.theme.accent};
        }
    }
`;

const ListHeaderRow = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1.25rem 1.25rem 1rem;
`;

const DownloadAllLink = styled.a`
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.5rem 0.9rem;
    border-radius: 0.6rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    color: ${(p) => p.theme.text};
    font-size: ${typography.sizes.small};
    font-weight: 700;
    text-decoration: none;

    &:hover {
        border-color: ${(p) => p.theme.accent};
        color: ${(p) => p.theme.accent};
    }
`;

const DownloadAllButton = styled(DownloadAllLink).attrs({ as: 'button' })`
    background: transparent;
    font-family: inherit;
    cursor: pointer;
`;

const ExportModalOverlay = styled.div`
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.4);
    backdrop-filter: blur(2px);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
`;

const ExportModalContent = styled.div`
    background: ${(p) => p.theme.cardBg || '#ffffff'};
    padding: 1.75rem;
    border-radius: 1.25rem;
    width: 100%;
    max-width: 640px;
    max-height: 80vh;
    display: flex;
    flex-direction: column;
    box-shadow:
        0 20px 25px -5px rgba(0, 0, 0, 0.1),
        0 10px 10px -5px rgba(0, 0, 0, 0.04);

    .modal-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 1rem;
        flex-shrink: 0;

        h3 {
            margin: 0;
            font-size: ${typography.sizes.medium};
        }
    }
`;

const ExportModalBody = styled.div`
    overflow-y: auto;
    flex: 1;
    min-height: 0;
    border: 1px solid ${(p) => p.theme.mutedText}30;
    border-radius: 0.75rem;
    padding: 0.75rem;
    font-family: monospace;
    font-size: ${typography.sizes.small};
`;

const ExportSessionFolder = styled.div`
    font-weight: 700;
    margin-bottom: 0.5rem;
    color: ${(p) => p.theme.text};
`;

const ExportEntryFolder = styled.div`
    margin: 0.6rem 0 0.15rem 1rem;
    font-weight: 700;
    color: ${(p) => p.theme.text};
`;

const ExportFileRow = styled.div`
    margin-left: 2rem;
    color: ${(p) => p.theme.mutedText};
`;

const ExportModalFooter = styled.div`
    display: flex;
    justify-content: flex-end;
    gap: 0.75rem;
    margin-top: 1.25rem;
    flex-shrink: 0;
`;

const ExportCancelButton = styled.button`
    background: transparent;
    border: 1px solid rgba(0, 0, 0, 0.15);
    padding: 0.6rem 1.2rem;
    border-radius: 0.75rem;
    font-weight: 600;
    font-size: ${typography.sizes.small};
    cursor: pointer;
    color: ${(p) => p.theme.mutedText};

    &:hover {
        background: rgba(0, 0, 0, 0.03);
    }
`;

const ProgressTrack = styled.div`
    width: 100%;
    height: 0.5rem;
    border-radius: 999px;
    background: ${(p) => p.theme.mutedText}25;
    overflow: hidden;
    margin-top: 0.5rem;
`;

const ProgressFill = styled.div<{ $percent: number }>`
    height: 100%;
    width: ${(p) => p.$percent}%;
    background: ${(p) => p.theme.accent};
    transition: width 0.2s ease-out;
`;

// Mirrors AnnotationController::annotationZipFolder() so the export preview
// shows the same folder name the actual zip will use.
function annotationZipFolder(item: AnnotationListItem): string {
    const base = item.sourceFilename || item.title;

    if (base) {
        const safe = base
            .replace(/[^A-Za-z0-9_\-/]+/g, '_')
            .replace(/^\/+|\/+$/g, '')
            .replace(/\.\.\//g, '');

        if (safe !== '') {
            return safe;
        }
    }

    return `annotation-${item.id}`;
}

export default function AdminAnnotate() {
    const { t } = useTranslation();
    const page = usePage<PageProps>();
    const annotations = page.props.annotations ?? [];
    const batches = page.props.batches ?? [];
    const upload = useSyncExternalStore(subscribeBatchUpload, getBatchUploadSnapshot);

    const [screen, setScreen] = useState<'landing' | 'editor' | 'list' | 'jobs' | 'job'>(
        () => (page.props.openAnnotation ? 'editor' : 'landing'),
    );
    // Set when the editor was opened from a specimen's gallery card (deep
    // link with ?sheet_id=) rather than the general annotations list — saving
    // with "Save & Update Sheet" marks the annotation done, which pushes the
    // edited fields back onto that herbarium_sheets row (see
    // AnnotationController::syncToHerbariumSheet()).
    const [linkedSheetId, setLinkedSheetId] = useState<number | null>(
        () => page.props.openAnnotation?.herbariumSheetId ?? null,
    );
    const [showExportPreview, setShowExportPreview] = useState(false);
    const [mode, setMode] = useState<'single' | 'batch'>('single');
    const [batchEntries, setBatchEntries] = useState<BatchEntry[]>([]);
    const [batchName, setBatchName] = useState('');
    const [prefillKey, setPrefillKey] = useState('field_validation');
    // The batch-import guide sidebar shows until dismissed once in this browser.
    const [showBatchGuide, setShowBatchGuide] = useState(() => {
        try {
            return localStorage.getItem('annotateBatchGuideDismissed') !== '1';
        } catch {
            return true;
        }
    });
    const setBatchGuideOpen = (open: boolean) => {
        setShowBatchGuide(open);
        try {
            if (open) localStorage.removeItem('annotateBatchGuideDismissed');
            else localStorage.setItem('annotateBatchGuideDismissed', '1');
        } catch {
            // storage blocked: the guide just comes back next visit
        }
    };
    const [activeJob, setActiveJob] = useState<ActiveJob | null>(null);
    // 'saved' filters the entry list below to just what's been saved so far,
    // so hitting "View saved entries" shows exactly that instead of the
    // mixed draft/saved list.
    const [entryFilter, setEntryFilter] = useState<'all' | 'saved'>('all');
    const entryListRef = useRef<HTMLDivElement>(null);
    const [autosaveState, setAutosaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
    const [batchFolderMessage, setBatchFolderMessage] = useState<
        string | null
    >(null);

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

    const [zoomScale, setZoomScale] = useState(1);
    const [position, setPosition] = useState({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);

    const [isSaving, setIsSaving] = useState(false);
    const [isLoadingDetail, setIsLoadingDetail] = useState(false);
    const [statusMsg, setStatusMsg] = useState<{
        type: 'success' | 'error';
        text: string;
    } | null>(null);

    const originalImageInputRef = useRef<HTMLInputElement>(null);
    const concatImageInputRef = useRef<HTMLInputElement>(null);
    const folderInputRef = useRef<HTMLInputElement>(null);
    // Serialised {title, rawText, fields} as last loaded from / written to the
    // server, so autosave only fires for real edits.
    const lastSavedRef = useRef('');
    // Pace of this sitting, for the annotation time estimate.
    const paceRef = useRef<{ startedAt: number | null; saved: number }>({ startedAt: null, saved: 0 });
    const uploadWasRunningRef = useRef(false);

    useEffect(() => {
        setZoomScale(1);
        setPosition({ x: 0, y: 0 });
    }, [activeImageVersion, selectedId]);

    const resetForm = () => {
        setSelectedId(null);
        setLinkedSheetId(null);
        setSourceFilename('');
        setTitle('');
        setRawText('');
        setFields(emptyFields());
        setOriginalImageFile(null);
        setOriginalImagePreview(null);
        setRemoveExistingOriginalImage(false);
        setConcatImageFile(null);
        setConcatImagePreview(null);
        setRemoveExistingConcatImage(false);
        setActiveImageVersion('original');
        setStatusMsg(null);
        if (originalImageInputRef.current) originalImageInputRef.current.value = '';
        if (concatImageInputRef.current) concatImageInputRef.current.value = '';
    };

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

    const handleFolderChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const fileList = event.target.files;

        if (!fileList || fileList.length === 0) {
            setBatchEntries([]);
            setBatchFolderMessage(t('annotate.msg.noFiles'));
            if (folderInputRef.current) folderInputRef.current.value = '';
            return;
        }

        const entries = parseBatchFolder(fileList);
        setBatchEntries(entries);
        if (entries.length > 0) setBatchName(entries[0].path.split('/')[0]);
        setBatchFolderMessage(
            entries.length === 0
                ? t('annotate.msg.noRawOcr', {
                      n: fileList.length,
                      file: RAW_OCR_FILENAME,
                  })
                : null,
        );
        if (folderInputRef.current) folderInputRef.current.value = '';
    };

    const applyAnnotationDetail = (detail: AnnotationDetail) => {
        setSelectedId(detail.id);
        setLinkedSheetId(detail.herbariumSheetId ?? null);
        setSourceFilename(detail.sourceFilename ?? '');
        setTitle(detail.title ?? '');
        setRawText(detail.rawOcrText);
        const loadedFields = emptyFields();
        FIELD_ORDER.forEach((key) => {
            loadedFields[key] = detail.editedDetails[key] ?? '';
        });
        setFields(loadedFields);
        lastSavedRef.current = JSON.stringify({
            title: detail.title ?? '',
            rawText: detail.rawOcrText,
            fields: loadedFields,
        });
        setAutosaveState('idle');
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

    const loadAnnotation = async (id: number) => {
        setIsLoadingDetail(true);
        setStatusMsg(null);
        try {
            const response = await fetch(`/api/annotations/${id}`, {
                headers: { Accept: 'application/json' },
                credentials: 'same-origin',
            });
            if (!response.ok) {
                throw new Error(t('annotate.msg.loadFailed'));
            }
            const detail = (await response.json()) as AnnotationDetail;
            applyAnnotationDetail(detail);
        } catch (error) {
            setStatusMsg({
                type: 'error',
                text:
                    error instanceof Error
                        ? error.message
                        : t('annotate.msg.loadFailed'),
            });
        } finally {
            setIsLoadingDetail(false);
        }
    };

    const startNewAnnotation = () => {
        resetForm();
        setScreen('editor');
    };

    const editAnnotationFromList = async (id: number) => {
        await loadAnnotation(id);
        setScreen('editor');
    };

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
        if (screen === 'job' || options?.markSaved) formData.append('status', 'saved');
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

            if (screen === 'job' && selectedId !== null) {
                await finishJobEntry(selectedId);
            } else if (linkedSheetId !== null && options?.markSaved) {
                // Opened from a specimen's gallery card and the annotator
                // pushed the correction onto the live sheet — go back to
                // that sheet's own detail page rather than the catalogue.
                router.visit(`/plant-details?sheet_id=${linkedSheetId}`);
            } else if (linkedSheetId !== null) {
                // Draft save only - stay in the editor so the annotator can
                // keep working instead of being bounced off the page.
                setStatusMsg({
                    type: 'success',
                    text: payload.message || t('annotate.msg.saved'),
                });
            } else {
                resetForm();
                setStatusMsg({
                    type: 'success',
                    text: payload.message || t('annotate.msg.saved'),
                });
                setScreen('list');
                router.reload({ only: ['annotations'] });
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

    const handleDelete = async (id: number) => {
        if (!window.confirm(t('annotate.msg.deleteConfirm'))) {
            return;
        }

        try {
            const response = await fetch(`/api/annotations/${id}`, {
                method: 'DELETE',
                headers: {
                    Accept: 'application/json',
                    'X-XSRF-TOKEN': resolveXsrfCookie(),
                },
                credentials: 'same-origin',
            });

            if (!response.ok) {
                throw new Error(t('annotate.msg.deleteFailed'));
            }

            if (selectedId === id) resetForm();
            router.reload({ only: ['annotations'] });
        } catch (error) {
            setStatusMsg({
                type: 'error',
                text:
                    error instanceof Error
                        ? error.message
                        : t('annotate.msg.deleteFailed'),
            });
        }
    };

    // ─── Batch jobs: upload, autosave, revisit ──────────────────────────────

    const formSnapshot = JSON.stringify({ title, rawText, fields });

    useEffect(() => {
        if (upload.batchId !== null) router.reload({ only: ['batches'] });
    }, [upload.batchId]);

    useEffect(() => {
        if (uploadWasRunningRef.current && !upload.isUploading) {
            router.reload({ only: ['batches'] });
        }
        uploadWasRunningRef.current = upload.isUploading;
    }, [upload.isUploading]);

    const startJobUpload = () => {
        const name = batchName.trim() || t('annotate.msg.untitledBatch');
        startBatchUpload(name, batchEntries, prefillKey);
        setBatchEntries([]);
        setBatchName('');
        setScreen('jobs');
    };

    const saveDraft = async (id: number, snapshot: string) => {
        setAutosaveState('saving');
        const formData = new FormData();
        formData.append('_method', 'PUT');
        formData.append('raw_ocr_text', rawText);
        formData.append('source_filename', sourceFilename);
        formData.append('title', title);
        Object.entries(fields).forEach(([key, value]) => {
            formData.append(`edited_details[${key}]`, value);
        });

        try {
            await apiFetch(`/api/annotations/${id}`, { method: 'POST', body: formData });
            lastSavedRef.current = snapshot;
            setAutosaveState('saved');
        } catch {
            setAutosaveState('error');
        }
    };

    const hasUnsavedJobEdits =
        screen === 'job' &&
        selectedId !== null &&
        !isLoadingDetail &&
        rawText.trim() !== '' &&
        formSnapshot !== lastSavedRef.current;

    useEffect(() => {
        if (!hasUnsavedJobEdits || selectedId === null) return;
        const timer = window.setTimeout(() => void saveDraft(selectedId, formSnapshot), 1500);
        return () => window.clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [formSnapshot, hasUnsavedJobEdits, selectedId]);

    useEffect(() => {
        if (!hasUnsavedJobEdits) return;
        const warn = (event: BeforeUnloadEvent) => {
            event.preventDefault();
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [hasUnsavedJobEdits]);

    const flushAutosave = async () => {
        if (hasUnsavedJobEdits && selectedId !== null) {
            await saveDraft(selectedId, formSnapshot);
        }
    };

    const openJob = async (id: number) => {
        try {
            const job = (await apiFetch(`/api/annotation-batches/${id}`)) as ActiveJob;
            resetForm();
            paceRef.current = { startedAt: null, saved: 0 };
            setActiveJob(job);
            setScreen('job');
            const first = job.entries.find((entry) => entry.status === 'draft') ?? job.entries[0];
            if (first) await openJobEntry(first.id);
        } catch (error) {
            setStatusMsg({
                type: 'error',
                text: error instanceof Error ? error.message : t('annotate.msg.openBatchFailed'),
            });
        }
    };

    const openJobEntry = async (id: number) => {
        await flushAutosave();
        if (paceRef.current.startedAt === null) paceRef.current.startedAt = Date.now();
        await loadAnnotation(id);
    };

    const closeJob = async () => {
        await flushAutosave();
        resetForm();
        setActiveJob(null);
        setScreen('jobs');
        router.reload({ only: ['batches'] });
    };

    // Called once the server has marked an entry saved: update the list, then
    // move to the next draft (or back to an empty editor when none remain).
    const finishJobEntry = async (savedId: number) => {
        if (!activeJob) return;
        paceRef.current.saved += 1;
        const savedIndex = activeJob.entries.findIndex((entry) => entry.id === savedId);
        const entries = activeJob.entries.map((entry) =>
            entry.id === savedId ? { ...entry, status: 'saved' as const } : entry,
        );
        setActiveJob({ ...activeJob, entries });
        router.reload({ only: ['annotations', 'batches'] });

        const next =
            entries.find((entry, i) => entry.status === 'draft' && i > savedIndex) ??
            entries.find((entry) => entry.status === 'draft');
        if (next) {
            await loadAnnotation(next.id);
            setStatusMsg({ type: 'success', text: t('annotate.msg.savedNext') });
        } else {
            resetForm();
            setStatusMsg({ type: 'success', text: t('annotate.msg.savedAll') });
        }
    };

    const deleteJob = async (id: number) => {
        if (!window.confirm(t('annotate.msg.deleteBatchConfirm'))) {
            return;
        }
        try {
            await apiFetch(`/api/annotation-batches/${id}`, { method: 'DELETE' });
            router.reload({ only: ['annotations', 'batches'] });
        } catch (error) {
            setStatusMsg({
                type: 'error',
                text: error instanceof Error ? error.message : t('annotate.msg.deleteBatchFailed'),
            });
        }
    };

    const handleZoomIn = () => setZoomScale((prev) => Math.min(prev + 0.25, 3));
    const handleZoomOut = () =>
        setZoomScale((prev) => Math.max(prev - 0.25, 1));

    const handleMouseDown = () => {
        if (zoomScale > 1) setIsDragging(true);
    };
    const handleMouseMove = (e: React.MouseEvent) => {
        if (isDragging && zoomScale > 1) {
            setPosition((prev) => ({
                x: prev.x + e.movementX,
                y: prev.y + e.movementY,
            }));
        }
    };
    const handleMouseUp = () => setIsDragging(false);

    const activePreview =
        activeImageVersion === 'original'
            ? originalImagePreview
            : concatImagePreview;

    const jobSaved = activeJob?.entries.filter((entry) => entry.status === 'saved').length ?? 0;
    const jobTotal = activeJob?.total ?? 0;
    const jobEta = formatEta(
        paceRef.current.startedAt,
        paceRef.current.saved,
        paceRef.current.saved + (jobTotal - jobSaved),
    );
    const selectedJobEntrySaved =
        activeJob?.entries.find((entry) => entry.id === selectedId)?.status === 'saved';
    const autosaveLabel =
        autosaveState === 'saving'
            ? t('annotate.autosave.saving')
            : autosaveState === 'error'
              ? t('annotate.autosave.error')
              : hasUnsavedJobEdits
                ? t('annotate.autosave.unsaved')
                : autosaveState === 'saved'
                  ? t('annotate.autosave.saved')
                  : '';

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent $gap="2rem" $overflowY="auto">
                <Header>
                    <h1>{t('annotate.title')}</h1>
                    <p>{t('annotate.subtitle')}</p>
                </Header>

                {screen !== 'landing' && (
                    <BackButton
                        type="button"
                        onClick={() => void (screen === 'job' ? closeJob() : setScreen('landing'))}
                    >
                        <ArrowLeft size={16} />
                        {screen === 'job' ? t('annotate.backToBatches') : t('annotate.backToMenu')}
                    </BackButton>
                )}

                {(screen === 'list' || screen === 'jobs') && (
                    <ModeToggleRow>
                        <ModeButton
                            type="button"
                            $active={screen === 'list'}
                            onClick={() => setScreen('list')}
                        >
                            {t('annotate.viewToggle.individual')}
                        </ModeButton>
                        <ModeButton
                            type="button"
                            $active={screen === 'jobs'}
                            onClick={() => setScreen('jobs')}
                        >
                            {t('annotate.viewToggle.perBatch')}
                        </ModeButton>
                    </ModeToggleRow>
                )}

                {screen === 'landing' && (
                    <MenuGrid>
                        <MenuCard type="button" onClick={startNewAnnotation}>
                            <MenuIcon>
                                <FilePlus2 size={22} />
                            </MenuIcon>
                            <MenuTitle>{t('annotate.menu.startTitle')}</MenuTitle>
                            <MenuDescription>
                                {t('annotate.menu.startDesc')}
                            </MenuDescription>
                        </MenuCard>

                        <MenuCard
                            type="button"
                            onClick={() => setScreen('list')}
                        >
                            <MenuIcon>
                                <List size={22} />
                            </MenuIcon>
                            <MenuTitle>{t('annotate.menu.viewAllTitle')}</MenuTitle>
                            <MenuDescription>
                                {t('annotate.menu.viewAllDesc')}
                            </MenuDescription>
                            <MenuCount>
                                {t('annotate.menu.savedCount', { n: annotations.length })}
                            </MenuCount>
                        </MenuCard>

                        <MenuCard type="button" onClick={() => setScreen('jobs')}>
                            <MenuIcon>
                                <Layers size={22} />
                            </MenuIcon>
                            <MenuTitle>{t('annotate.menu.batchesTitle')}</MenuTitle>
                            <MenuDescription>
                                {t('annotate.menu.batchesDesc')}
                            </MenuDescription>
                            <MenuCount>
                                {batches.length === 1
                                    ? t('annotate.menu.batchCountOne')
                                    : t('annotate.menu.batchCountMany', { n: batches.length })}
                            </MenuCount>
                        </MenuCard>
                    </MenuGrid>
                )}

                {(screen === 'editor' || screen === 'job') && (
                <>
                {screen === 'job' && activeJob && (
                    <BatchPanel>
                        <BatchHeaderRow>
                            <SectionTitle style={{ margin: 0 }}>{activeJob.name}</SectionTitle>
                            <span style={{ fontWeight: 800 }}>
                                {t('annotate.job.savedProgress', { saved: jobSaved, total: jobTotal })}
                                {jobEta ? ` · ${jobEta}` : ''}
                            </span>
                        </BatchHeaderRow>
                        <ProgressTrack style={{ marginTop: 0, marginBottom: '1rem' }}>
                            <ProgressFill $percent={jobTotal ? (jobSaved / jobTotal) * 100 : 0} />
                        </ProgressTrack>
                        {activeJob.entries.length < jobTotal && (
                            <StatusBanner $type="error" style={{ marginTop: 0, marginBottom: '1rem' }}>
                                <span>
                                    {upload.isUploading && upload.batchId === activeJob.id
                                        ? t('annotate.job.stillUploading')
                                        : t('annotate.job.uploadIncomplete', {
                                              n: activeJob.entries.length,
                                              total: jobTotal,
                                          })}
                                </span>
                            </StatusBanner>
                        )}
                        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem' }}>
                            <ModeButton type="button" $active={entryFilter === 'all'} onClick={() => setEntryFilter('all')}>
                                {t('annotate.job.filterAll', { n: activeJob.entries.length })}
                            </ModeButton>
                            <ModeButton type="button" $active={entryFilter === 'saved'} onClick={() => setEntryFilter('saved')}>
                                {t('annotate.job.filterSaved', { n: jobSaved })}
                            </ModeButton>
                        </div>
                        <EntryList ref={entryListRef}>
                            {(entryFilter === 'saved'
                                ? activeJob.entries.filter((entry) => entry.status === 'saved')
                                : activeJob.entries
                            ).map((entry) => (
                                <EntryRow
                                    key={entry.id}
                                    type="button"
                                    $active={selectedId === entry.id}
                                    onClick={() => void openJobEntry(entry.id)}
                                    title={entry.sourceFilename ?? undefined}
                                >
                                    <span className="path">
                                        {entry.title || entry.sourceFilename || `#${entry.id}`}
                                    </span>
                                    <EntryBadge $saved={entry.status === 'saved'}>
                                        {entry.status === 'saved' ? t('annotate.job.saved') : t('annotate.job.draft')}
                                    </EntryBadge>
                                </EntryRow>
                            ))}
                            {entryFilter === 'saved' && jobSaved === 0 && (
                                <MenuDescription style={{ padding: '0.75rem 0.9rem' }}>
                                    {t('annotate.job.noSavedYet')}
                                </MenuDescription>
                            )}
                        </EntryList>
                    </BatchPanel>
                )}

                {screen === 'editor' && (
                <ModeToggleRow>
                    <ModeButton
                        type="button"
                        $active={mode === 'single'}
                        onClick={() => setMode('single')}
                    >
                        {t('annotate.editor.pasteSingle')}
                    </ModeButton>
                    <ModeButton
                        type="button"
                        $active={mode === 'batch'}
                        onClick={() => setMode('batch')}
                    >
                        {t('annotate.editor.importBatch')}
                    </ModeButton>
                </ModeToggleRow>
                )}

                {screen === 'editor' && mode === 'batch' && (
                    <BatchImportLayout>
                    <BatchPanel style={{ marginBottom: 0 }}>
                        <BatchHeaderRow>
                            <SectionTitle style={{ margin: 0 }}>
                                {t('annotate.editor.batchFolder', { n: batchEntries.length })}
                            </SectionTitle>
                            {!showBatchGuide && (
                                <GuideTextButton
                                    type="button"
                                    onClick={() => setBatchGuideOpen(true)}
                                >
                                    {t('annotate.editor.guide.reopen')}
                                </GuideTextButton>
                            )}
                            <PrimaryButton
                                type="button"
                                style={{ padding: '0.6rem 1rem', width: 'auto' }}
                                onClick={() => folderInputRef.current?.click()}
                            >
                                <FolderOpen
                                    size={16}
                                    style={{
                                        marginRight: '0.4rem',
                                        verticalAlign: 'text-bottom',
                                    }}
                                />
                                {t('annotate.editor.chooseFolder')}
                            </PrimaryButton>
                            <input
                                type="file"
                                hidden
                                multiple
                                ref={folderInputRef}
                                onChange={handleFolderChange}
                                {...{ webkitdirectory: 'true', directory: 'true' }}
                            />
                        </BatchHeaderRow>

                        {batchFolderMessage && (
                            <StatusBanner $type="error" style={{ marginTop: 0, marginBottom: '1rem' }}>
                                <span>{batchFolderMessage}</span>
                                <StatusBannerCloseBtn type="button" onClick={() => setBatchFolderMessage(null)} aria-label={t('annotate.closeMessage')}>
                                    <X size={14} />
                                </StatusBannerCloseBtn>
                            </StatusBanner>
                        )}

                        {batchEntries.length > 0 && (
                            <>
                                <EntryList>
                                    {batchEntries.map((entry) => (
                                        <EntryRow
                                            key={entry.path}
                                            type="button"
                                            $active={false}
                                            style={{ cursor: 'default' }}
                                            title={entry.path}
                                        >
                                            <span className="path">{entry.path}</span>
                                            <EntryBadge $saved={false}>
                                                {entry.originalFile || entry.concatFile
                                                    ? t('annotate.editor.images')
                                                    : t('annotate.editor.textOnly')}
                                            </EntryBadge>
                                        </EntryRow>
                                    ))}
                                </EntryList>
                                <div
                                    style={{
                                        display: 'flex',
                                        gap: '0.75rem',
                                        marginTop: '1rem',
                                        alignItems: 'center',
                                        flexWrap: 'wrap',
                                    }}
                                >
                                    <FieldInput
                                        type="text"
                                        value={batchName}
                                        onChange={(e) => setBatchName(e.target.value)}
                                        placeholder={t('annotate.editor.batchNamePlaceholder')}
                                        style={{ flex: 1, minWidth: '220px' }}
                                    />
                                    <FieldInput
                                        type="text"
                                        value={prefillKey}
                                        onChange={(e) => setPrefillKey(e.target.value)}
                                        placeholder={t('annotate.editor.prefillPlaceholder')}
                                        title={t('annotate.editor.prefillTitle')}
                                        style={{ flex: 1, minWidth: '220px' }}
                                    />
                                    <PrimaryButton
                                        type="button"
                                        style={{ padding: '0.6rem 1rem', width: 'auto' }}
                                        onClick={startJobUpload}
                                        disabled={upload.isUploading}
                                    >
                                        <Upload
                                            size={16}
                                            style={{ marginRight: '0.4rem', verticalAlign: 'text-bottom' }}
                                        />
                                        {t('annotate.editor.uploadBatch', { n: batchEntries.length })}
                                    </PrimaryButton>
                                </div>
                                {upload.isUploading && (
                                    <MenuDescription style={{ marginTop: '0.75rem' }}>
                                        {t('annotate.editor.anotherUploading')}
                                    </MenuDescription>
                                )}
                            </>
                        )}
                    </BatchPanel>
                    {showBatchGuide && (
                        <GuideSidebar>
                            <GuideHeading>
                                <Info size={16} />
                                {t('annotate.editor.guide.title')}
                            </GuideHeading>

                            <GuideSection>
                                <h4>{t('annotate.editor.guide.folderHeading')}</h4>
                                <ul>
                                    <li>{t('annotate.editor.guide.folderRawOcr')}</li>
                                    <li>{t('annotate.editor.guide.folderConcat')}</li>
                                    <li>{t('annotate.editor.guide.folderOriginal')}</li>
                                    <li>{t('annotate.editor.guide.folderJson')}</li>
                                </ul>
                            </GuideSection>

                            <GuideSection>
                                <h4>{t('annotate.editor.guide.prefillHeading')}</h4>
                                <ul>
                                    <li>{t('annotate.editor.guide.prefillDefault')}</li>
                                    <li>{t('annotate.editor.guide.prefillFields')}</li>
                                    <li>{t('annotate.editor.guide.prefillShape')}</li>
                                    <li>{t('annotate.editor.guide.prefillBlank')}</li>
                                </ul>
                            </GuideSection>

                            <GuideTextButton
                                type="button"
                                onClick={() => setBatchGuideOpen(false)}
                            >
                                {t('annotate.editor.guide.dismiss')}
                            </GuideTextButton>
                        </GuideSidebar>
                    )}
                    </BatchImportLayout>
                )}

                {screen === 'editor' && selectedId !== null && (
                    <EditingBanner>
                        <span>
                            {t('annotate.editor.editing', { id: selectedId })}
                            {sourceFilename ? ` — ${sourceFilename}` : ''}
                        </span>
                        <button type="button" onClick={resetForm}>
                            {t('annotate.editor.startNew')}
                        </button>
                    </EditingBanner>
                )}

                {(screen === 'editor' || selectedId !== null) && (
                <LayoutGrid>
                    <LeftColumn>
                        <SectionTitle>{t('annotate.editor.specimenImage')}</SectionTitle>

                        <ImageStage
                            onMouseDown={handleMouseDown}
                            onMouseMove={handleMouseMove}
                            onMouseUp={handleMouseUp}
                            onMouseLeave={handleMouseUp}
                        >
                            {activePreview ? (
                                <>
                                    <ZoomControls>
                                        <ZoomButton
                                            onClick={handleZoomIn}
                                            title={t('annotate.zoomIn')}
                                            disabled={zoomScale >= 3}
                                        >
                                            <Plus size={14} />
                                        </ZoomButton>
                                        <ZoomButton
                                            onClick={handleZoomOut}
                                            title={t('annotate.zoomOut')}
                                            disabled={zoomScale <= 1}
                                        >
                                            <Minus size={14} />
                                        </ZoomButton>
                                        <ResetZoomButton
                                            onClick={() => {
                                                setZoomScale(1);
                                                setPosition({ x: 0, y: 0 });
                                            }}
                                            title={t('annotate.resetZoom')}
                                            aria-label={t('annotate.resetZoom')}
                                            disabled={
                                                zoomScale === 1 &&
                                                position.x === 0 &&
                                                position.y === 0
                                            }
                                        >
                                            <RotateCcw size={14} />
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
                                        $scale={zoomScale}
                                        $x={position.x}
                                        $y={position.y}
                                        $isDragging={isDragging}
                                        draggable={false}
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
                        <SectionTitle>{t('annotate.editor.titleLabel')}</SectionTitle>
                        <FieldInput
                            type="text"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder={t('annotate.editor.titlePlaceholder')}
                            style={{ marginBottom: '1.25rem' }}
                        />

                        <SectionTitle>{t('annotate.editor.rawOcr')}</SectionTitle>

                        <RawTextArea
                            value={rawText}
                            onChange={(e) => setRawText(e.target.value)}
                            placeholder={t('annotate.editor.rawPlaceholder')}
                            disabled={isLoadingDetail}
                            style={{ marginBottom: '1.5rem' }}
                        />

                        <SectionTitle>{t('annotate.editor.structured')}</SectionTitle>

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

                        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                            <PrimaryButton
                                onClick={() => handleSave()}
                                disabled={isSaving || isLoadingDetail}
                            >
                                {isSaving
                                    ? t('annotate.saving')
                                    : screen === 'job'
                                      ? selectedJobEntrySaved
                                          ? t('annotate.editor.saveNextDraft')
                                          : t('annotate.editor.markSavedNext')
                                      : linkedSheetId !== null
                                        ? t('annotate.editor.saveDraft')
                                        : selectedId !== null
                                          ? t('annotate.editor.update')
                                          : t('annotate.editor.save')}
                            </PrimaryButton>

                            {linkedSheetId !== null && screen !== 'job' && (
                                <PrimaryButton
                                    onClick={() => handleSave({ markSaved: true })}
                                    disabled={isSaving || isLoadingDetail}
                                    style={{ background: '#166534' }}
                                    title={t('annotate.editor.updateSheetTitle')}
                                >
                                    {isSaving
                                        ? t('annotate.saving')
                                        : t('annotate.editor.saveAndUpdateSheet')}
                                </PrimaryButton>
                            )}
                        </div>

                        {screen === 'job' && (
                            <EditingBanner style={{ marginTop: '0.75rem', marginBottom: 0 }}>
                                <span>{t('annotate.job.savedProgress', { saved: jobSaved, total: jobTotal })}</span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setEntryFilter('saved');
                                        entryListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                    }}
                                >
                                    {t('annotate.job.viewSaved')}
                                </button>
                            </EditingBanner>
                        )}

                        {screen === 'job' && autosaveLabel && (
                            <MenuDescription style={{ marginTop: '0.6rem' }}>{autosaveLabel}</MenuDescription>
                        )}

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

                {screen === 'job' && selectedId === null && (
                    <MenuDescription>
                        {statusMsg ? statusMsg.text : t('annotate.job.pickEntry')}
                    </MenuDescription>
                )}
                </>
                )}

                {screen === 'list' && (
                <GlassCard style={{ overflow: 'hidden' }}>
                    <ListHeaderRow>
                        <SectionTitle style={{ margin: 0 }}>
                            {t('annotate.list.title')}
                        </SectionTitle>
                        {annotations.length > 0 && (
                            <DownloadAllButton
                                type="button"
                                onClick={() => setShowExportPreview(true)}
                            >
                                <Download size={14} />
                                {t('annotate.list.downloadAll')}
                            </DownloadAllButton>
                        )}
                    </ListHeaderRow>

                    <ListTable>
                        <thead>
                            <tr>
                                <th>{t('annotate.list.entry')}</th>
                                <th>{t('annotate.list.annotator')}</th>
                                <th>{t('annotate.list.images')}</th>
                                <th>{t('annotate.created')}</th>
                                <th>{t('annotate.actions')}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {annotations.length === 0 ? (
                                <tr>
                                    <td colSpan={5} style={{ textAlign: 'center', padding: '2rem' }}>
                                        {t('annotate.list.empty')}
                                    </td>
                                </tr>
                            ) : (
                                annotations.map((item) => (
                                    <tr key={item.id}>
                                        <td>
                                            <EntryTitle>
                                                <FileText
                                                    size={14}
                                                    style={{
                                                        marginRight: '0.4rem',
                                                        verticalAlign: 'text-bottom',
                                                    }}
                                                />
                                                {item.title ||
                                                    item.sourceFilename ||
                                                    t('annotate.list.pastedText')}
                                            </EntryTitle>
                                            {item.title && item.sourceFilename && (
                                                <EntrySource>
                                                    {item.sourceFilename}
                                                </EntrySource>
                                            )}
                                        </td>
                                        <td>{item.annotatorName ?? '—'}</td>
                                        <td>
                                            {[
                                                item.hasOriginalImage && t('annotate.editor.versionOriginal'),
                                                item.hasConcatImage && t('annotate.editor.versionConcat'),
                                            ]
                                                .filter(Boolean)
                                                .join(', ') || '—'}
                                        </td>
                                        <td>{item.createdAt ?? '—'}</td>
                                        <td>
                                            <RowActions>
                                                <a
                                                    href={`/api/annotations/${item.id}/export`}
                                                    title={t('annotate.list.downloadJson')}
                                                >
                                                    <Download size={16} />
                                                </a>
                                                <button
                                                    type="button"
                                                    title={t('annotate.edit')}
                                                    onClick={() =>
                                                        void editAnnotationFromList(item.id)
                                                    }
                                                >
                                                    <Pencil size={16} />
                                                </button>
                                                <button
                                                    type="button"
                                                    title={t('annotate.delete')}
                                                    onClick={() => void handleDelete(item.id)}
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            </RowActions>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </ListTable>
                </GlassCard>
                )}

                {screen === 'jobs' && (
                <GlassCard style={{ overflow: 'hidden' }}>
                    <ListHeaderRow>
                        <SectionTitle style={{ margin: 0 }}>{t('annotate.batches.title')}</SectionTitle>
                        <DownloadAllButton type="button" onClick={startNewAnnotation}>
                            <Upload size={14} />
                            {t('annotate.batches.newBatch')}
                        </DownloadAllButton>
                    </ListHeaderRow>

                    {upload.isUploading && upload.batchId === null && (
                        <MenuDescription style={{ padding: '1rem 1.25rem 0' }}>
                            {t('annotate.batches.creating')}
                        </MenuDescription>
                    )}

                    {!upload.isUploading && upload.failures.length > 0 && (
                        <StatusBanner $type="error" style={{ margin: '1rem 1.25rem 0' }}>
                            <span>
                                {t('annotate.batches.problems', { n: upload.failures.length })}
                                {upload.failures.slice(0, 3).join('; ')}
                                {upload.failures.length > 3 ? '…' : ''}
                            </span>
                            <StatusBannerCloseBtn type="button" onClick={dismissBatchUploadResult} aria-label={t('annotate.dismiss')}>
                                <X size={14} />
                            </StatusBannerCloseBtn>
                        </StatusBanner>
                    )}

                    {statusMsg && (
                        <StatusBanner $type={statusMsg.type} style={{ margin: '1rem 1.25rem 0' }}>
                            <span>{statusMsg.text}</span>
                            <StatusBannerCloseBtn type="button" onClick={() => setStatusMsg(null)} aria-label={t('annotate.closeMessage')}>
                                <X size={14} />
                            </StatusBannerCloseBtn>
                        </StatusBanner>
                    )}

                    <ListTable>
                        <thead>
                            <tr>
                                <th>{t('annotate.batches.batch')}</th>
                                <th>{t('annotate.batches.progress')}</th>
                                <th>{t('annotate.created')}</th>
                                <th>{t('annotate.actions')}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {batches.length === 0 ? (
                                <tr>
                                    <td colSpan={4} style={{ textAlign: 'center', padding: '2rem' }}>
                                        {t('annotate.batches.empty')}
                                    </td>
                                </tr>
                            ) : (
                                batches.map((batch) => {
                                    const uploading = upload.isUploading && upload.batchId === batch.id;
                                    const incomplete = !uploading && batch.uploaded < batch.total;
                                    const percent = uploading
                                        ? (upload.completed / upload.total) * 100
                                        : batch.total
                                          ? (batch.saved / batch.total) * 100
                                          : 0;
                                    const eta = uploading
                                        ? formatEta(upload.startedAt, upload.completed, upload.total)
                                        : null;
                                    return (
                                        <tr key={batch.id}>
                                            <td>
                                                <EntryTitle>{batch.name}</EntryTitle>
                                                <EntrySource>#{batch.id}</EntrySource>
                                            </td>
                                            <td style={{ minWidth: '220px' }}>
                                                {uploading
                                                    ? `${t('annotate.batches.uploading', {
                                                          saved: upload.completed,
                                                          total: upload.total,
                                                      })}${eta ? ` · ${eta}` : ''}`
                                                    : t('annotate.batches.annotated', {
                                                          saved: batch.saved,
                                                          total: batch.total,
                                                      })}
                                                <ProgressTrack>
                                                    <ProgressFill $percent={percent} />
                                                </ProgressTrack>
                                                {incomplete && (
                                                    <EntrySource>
                                                        {t('annotate.batches.incomplete', {
                                                            uploaded: batch.uploaded,
                                                            total: batch.total,
                                                        })}
                                                    </EntrySource>
                                                )}
                                            </td>
                                            <td>{batch.createdAt ?? '—'}</td>
                                            <td>
                                                <RowActions>
                                                    {batch.saved > 0 && (
                                                        <a
                                                            href={`/api/annotation-batches/${batch.id}/export`}
                                                            title={t('annotate.batches.downloadBatch')}
                                                        >
                                                            <Download size={16} />
                                                        </a>
                                                    )}
                                                    <button
                                                        type="button"
                                                        title={t('annotate.open')}
                                                        onClick={() => void openJob(batch.id)}
                                                        disabled={uploading}
                                                    >
                                                        <Pencil size={16} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        title={t('annotate.delete')}
                                                        onClick={() => void deleteJob(batch.id)}
                                                        disabled={uploading}
                                                    >
                                                        <Trash2 size={16} />
                                                    </button>
                                                </RowActions>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </ListTable>
                </GlassCard>
                )}

                {showExportPreview && (
                    <ExportModalOverlay
                        onClick={() => setShowExportPreview(false)}
                    >
                        <ExportModalContent
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="modal-header">
                                <h3>
                                    {annotations.length === 1
                                        ? t('annotate.export.titleOne')
                                        : t('annotate.export.titleMany', {
                                              n: annotations.length,
                                          })}
                                </h3>
                                <ToolbarButton
                                    type="button"
                                    onClick={() =>
                                        setShowExportPreview(false)
                                    }
                                >
                                    <X size={16} />
                                </ToolbarButton>
                            </div>

                            <ExportModalBody>
                                <ExportSessionFolder>
                                    annotations-export-&lt;timestamp&gt;/
                                </ExportSessionFolder>
                                {annotations.map((item) => (
                                    <div key={item.id}>
                                        <ExportEntryFolder>
                                            {annotationZipFolder(item)}/
                                        </ExportEntryFolder>
                                        <ExportFileRow>
                                            raw_ocr.txt
                                        </ExportFileRow>
                                        <ExportFileRow>
                                            raw_ocr_cleaned.txt
                                        </ExportFileRow>
                                        <ExportFileRow>
                                            labels.json
                                        </ExportFileRow>
                                        {item.hasOriginalImage && (
                                            <ExportFileRow>
                                                original.*
                                            </ExportFileRow>
                                        )}
                                        {item.hasConcatImage && (
                                            <ExportFileRow>
                                                concat.*
                                            </ExportFileRow>
                                        )}
                                    </div>
                                ))}
                            </ExportModalBody>

                            <ExportModalFooter>
                                <ExportCancelButton
                                    type="button"
                                    onClick={() =>
                                        setShowExportPreview(false)
                                    }
                                >
                                    {t('annotate.export.cancel')}
                                </ExportCancelButton>
                                <PrimaryButton
                                    type="button"
                                    onClick={() => {
                                        window.location.href =
                                            '/api/annotations/export';
                                        setShowExportPreview(false);
                                    }}
                                >
                                    {t('annotate.export.downloadZip')}
                                </PrimaryButton>
                            </ExportModalFooter>
                        </ExportModalContent>
                    </ExportModalOverlay>
                )}

                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
