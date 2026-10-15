import { router, usePage } from '@inertiajs/react';
import {
    ArrowLeft,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Circle,
    Download,
    FilePlus2,
    FileText,
    FolderOpen,
    HelpCircle,
    ImagePlus,
    Layers,
    List,
    Pencil,
    RotateCcw,
    Sparkles,
    Trash2,
    Upload,
    X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { Pagination } from '@/components/pagination';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from '@/components/ui/sheet';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
    dismissBatchUploadResult,
    formatEta,
    getBatchUploadSnapshot,
    startBatchUpload,
    subscribeBatchUpload,
} from '@/lib/annotationBatchUploadManager';
import { resolveXsrfCookie } from '@/lib/csrf';
import { emptyFields, FIELD_ORDER } from '@/lib/herbariumFields';
import type { CanonicalFieldKey } from '@/lib/herbariumFields';
import { useTranslation } from '@/lib/i18n';
import { filesFromDrop } from '@/lib/imageFiles';
import {
    getPcdUploadSnapshot,
    setPcdImageUploadedListener,
    startPcdUpload,
    subscribePcdUpload,
} from '@/lib/pcdUploadManager';
import type { PcdUploadedImage } from '@/lib/pcdUploadManager';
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
    done: number;
    createdAt: string | null;
};

type JobEntry = {
    id: number;
    sourceFilename: string | null;
    title: string | null;
    status: 'draft' | 'done';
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

// ─── PCD (Plant Component Detector) annotation ──────────────────────────────
const PCD_PAGE_SIZE = 10;
// Must match the `max` rule in PcdAnnotationController::store (KB there).
const PCD_MAX_UPLOAD_MB = 100;

// Comparable snapshot of the boxes — used to tell whether the editor has
// unsaved changes (undo history can't: it isn't cleared by Save).
const pcdBoxesSig = (boxes: { classId: number; xCenter: number; yCenter: number; width: number; height: number }[]) =>
    JSON.stringify(boxes.map((b) => [b.classId, b.xCenter, b.yCenter, b.width, b.height]));

// Matches herbascan/detection/detectors.py's PLANT_CLASSES in the Herbascan
// repo (D:\Github\Herbascan) — the PCD model's fixed class list. Each class's
// description lives in the i18n dictionaries under annotate.pcd.classDesc.<name>.
type PcdClassName =
    | 'leaf_whole'
    | 'leaf_partial'
    | 'leaflet'
    | 'seed_fruit_one'
    | 'seed_fruit_many'
    | 'flower_one'
    | 'flower_many'
    | 'bud'
    | 'specimen'
    | 'roots'
    | 'wood';

const PCD_CLASSES: { id: number; name: PcdClassName; color: string }[] = [
    { id: 0, name: 'leaf_whole', color: '#22c55e' },
    { id: 1, name: 'leaf_partial', color: '#84cc16' },
    { id: 2, name: 'leaflet', color: '#10b981' },
    { id: 3, name: 'seed_fruit_one', color: '#f59e0b' },
    { id: 4, name: 'seed_fruit_many', color: '#d97706' },
    { id: 5, name: 'flower_one', color: '#ec4899' },
    { id: 6, name: 'flower_many', color: '#db2777' },
    { id: 7, name: 'bud', color: '#f472b6' },
    { id: 8, name: 'specimen', color: '#3b82f6' },
    { id: 9, name: 'roots', color: '#a16207' },
    { id: 10, name: 'wood', color: '#78350f' },
];

const pcdClassById = (id: number) => PCD_CLASSES.find((c) => c.id === id) ?? PCD_CLASSES[0];

// Condensed from the LeafMachine2 PLANT ontology field guide — edge cases for
// telling leaf_whole/leaf_partial/leaflet apart, the classes that aren't
// unambiguous by sight alone. The "seen" text is annotate.pcd.edge.<key>.
const PCD_EDGE_CASES: { key: 'e1' | 'e2' | 'e3' | 'e4' | 'e5' | 'e6'; cls: string }[] = [
    { key: 'e1', cls: 'leaf_whole' },
    { key: 'e2', cls: 'leaf_partial' },
    { key: 'e3', cls: 'leaf_partial' },
    { key: 'e4', cls: 'leaf_partial' },
    { key: 'e5', cls: 'skip' },
    { key: 'e6', cls: 'leaflet' },
];

type PcdBox = {
    id: string;
    classId: number;
    xCenter: number;
    yCenter: number;
    width: number;
    height: number;
};

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function pcdBoxFromCorners(left: number, top: number, right: number, bottom: number) {
    const l = clamp01(Math.min(left, right));
    const r = clamp01(Math.max(left, right));
    const t = clamp01(Math.min(top, bottom));
    const b = clamp01(Math.max(top, bottom));
    return { xCenter: (l + r) / 2, yCenter: (t + b) / 2, width: r - l, height: b - t };
}

function pcdBoxCorners(box: PcdBox) {
    return {
        left: box.xCenter - box.width / 2,
        top: box.yCenter - box.height / 2,
        right: box.xCenter + box.width / 2,
        bottom: box.yCenter + box.height / 2,
    };
}

type PcdCorners = { left: number; top: number; right: number; bottom: number };

type PcdMode = 'pan' | 'draw' | 'edit';

type PcdImageListItem = {
    id: number;
    originalFilename: string;
    uploadFolder: string | null;
    thumbnailUrl: string | null;
    width: number;
    height: number;
    split: 'train' | 'val' | 'test' | null;
    annotationCount: number;
    source: 'upload' | 'digitisation';
    jobId: string | null;
    jobName: string | null;
    verifiedAt: string | null;
    createdAt: string | null;
};

type PcdImageDetail = {
    id: number;
    originalFilename: string;
    width: number;
    height: number;
    split: 'train' | 'val' | 'test' | null;
    source: 'upload' | 'digitisation';
    verifiedAt: string | null;
    displayUrl: string;
    annotations: { id: number; classId: number; xCenter: number; yCenter: number; width: number; height: number }[];
};

type PcdDragState =
    | { type: 'draw'; startX: number; startY: number; curX: number; curY: number }
    | { type: 'move'; boxId: string; startMouseX: number; startMouseY: number; startBox: PcdBox }
    | { type: 'resize'; boxId: string; start: PcdCorners; edgeX: 'left' | 'right' | null; edgeY: 'top' | 'bottom' | null };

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

const LeftColumn = styled(GlassCard)`
    flex: 1;
    min-width: 320px;
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
`;

const RightColumn = styled(GlassCard)`
    flex: 1.2;
    min-width: 360px;
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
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
    height: 560px;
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

const PlaceholderLabel = styled.span`
    color: ${(p) => p.theme.mutedText};
    font-size: ${typography.sizes.large};
    font-weight: 800;
    text-transform: uppercase;
    opacity: 0.2;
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

// ─── PCD-specific styled components ─────────────────────────────────────────

const PcdModeToggle = styled(ToggleGroup)`
    [data-state='on'] {
        background: ${(p) => p.theme.accent};
        color: #fff;
    }
`;

const PcdLeftColumn = styled(LeftColumn)`
    flex: 1 1 520px;
    min-width: 0;
`;

const PcdRightColumn = styled(RightColumn)`
    flex: 0 0 380px;
    min-width: 0;
    position: sticky;
    top: 1rem;
`;

const PcdTitleRow = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
    margin-bottom: 1rem;
`;

const PcdFileTitle = styled.h2`
    margin: 0;
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: ${typography.sizes.medium};
    font-weight: 800;
    color: ${(p) => p.theme.text};
`;

const PcdStatusGroup = styled.div`
    display: flex;
    align-items: center;
    gap: 1rem;
    font-size: 0.8rem;
`;

const PcdNavRow = styled.div`
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin-bottom: 0.5rem;
    font-size: 0.85rem;
`;

const PcdStatusBadge = styled.span<{ $done: boolean }>`
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-weight: 700;
    color: ${(p) => (p.$done ? '#16a34a' : p.theme.mutedText)};
`;

const PcdEditorToolbar = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 1rem;
    flex-wrap: wrap;
`;

const PCD_STAGE_HEIGHT = 'clamp(460px, calc(100vh - 17rem), 900px)';

const PcdStage = styled.div`
    position: relative;
    height: ${PCD_STAGE_HEIGHT};
    background: ${(p) => p.theme.background};
    border-radius: 1rem;
    border: 1px solid ${(p) => p.theme.mutedText}20;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
`;

// The wrapper (not the <img>) carries pan/zoom so the SVG overlay scales in
// lockstep. Deliberately no object-fit:contain here (unlike the OCR tool's
// StageImage) — a tightly-wrapped inline-block keeps the SVG's box exactly
// equal to the image's rendered box, so percentage coordinates line up
// pixel-for-pixel with no letterbox math.
const PcdStageInner = styled.div<{ $scale: number; $x: number; $y: number; $isDragging: boolean; $cursor: string }>`
    position: relative;
    display: inline-block;
    max-width: 100%;
    max-height: 100%;
    transform: ${({ $scale, $x, $y }) => `translate(${$x}px, ${$y}px) scale(${$scale})`};
    transform-origin: center;
    transition: ${({ $isDragging }) => ($isDragging ? 'none' : 'transform 0.15s ease-out')};
    cursor: ${({ $cursor }) => $cursor};
`;

const PcdStageImg = styled.img`
    display: block;
    max-width: 100%;
    max-height: calc(${PCD_STAGE_HEIGHT} - 2rem);
    user-select: none;
`;

const PcdStageSvg = styled.svg`
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
`;

const PcdHandleCircle = styled.circle`
    fill: #fff;
    stroke: #1d4ed8;
    stroke-width: 1;
    cursor: nwse-resize;
`;

const PcdBoxRow = styled.div<{ $active: boolean }>`
    display: flex;
    align-items: center;
    gap: 0.55rem;
    padding: 0.2rem 0.6rem;
    border-radius: 0.5rem;
    background: ${(p) => (p.$active ? p.theme.accent + '15' : 'transparent')};
    box-shadow: inset 3px 0 0 ${(p) => (p.$active ? p.theme.accent : 'transparent')};
    cursor: pointer;

    &:hover {
        background: ${(p) => (p.$active ? p.theme.accent + '15' : p.theme.background)};
    }
`;

const PcdBoxIndex = styled.span`
    width: 1.4rem;
    flex-shrink: 0;
    text-align: right;
    font-size: 0.75rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: ${(p) => p.theme.mutedText};
`;

const PcdBoxDelete = styled.button`
    margin-left: auto;
    display: inline-flex;
    padding: 0.35rem;
    border: none;
    border-radius: 0.4rem;
    background: transparent;
    color: ${(p) => p.theme.mutedText};
    cursor: pointer;
    opacity: 0.5;

    ${PcdBoxRow}:hover &,
    &:focus-visible {
        opacity: 1;
    }

    &:hover {
        background: #fee2e2;
        color: #991b1b;
    }
`;

const PcdRowActions = styled.div`
    display: flex;
    align-items: center;
    gap: 0.5rem;
`;

const PcdAnnotateButton = styled.button`
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.4rem 0.85rem;
    border: none;
    border-radius: 0.6rem;
    background: ${(p) => p.theme.secondaryGreen};
    color: #fff;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    cursor: pointer;
    transition: background 0.2s;

    &:hover {
        background: ${(p) => p.theme.accent};
    }
`;

const PcdDeleteButton = styled.button`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.4rem;
    border: 1.5px solid #fecaca;
    border-radius: 0.6rem;
    background: transparent;
    color: #dc2626;
    cursor: pointer;
    transition: all 0.2s;

    &:hover {
        background: #fee2e2;
        border-color: #f87171;
        color: #991b1b;
    }
`;

const PcdBulkBar = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
    margin: 0.25rem 1.25rem 0.75rem;
    padding: 0.6rem 0.75rem 0.6rem 1rem;
    border-radius: 0.85rem;
    border: 1px solid ${(p) => p.theme.accent}40;
    background: ${(p) => p.theme.accent}12;

    .count {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        font-size: ${typography.sizes.small};
        font-weight: 800;
        color: ${(p) => p.theme.text};

        svg {
            color: ${(p) => p.theme.accent};
        }
    }

    .actions {
        display: flex;
        align-items: center;
        gap: 0.5rem;
    }
`;

const PcdBulkClear = styled.button`
    padding: 0.45rem 0.9rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    border-radius: 0.6rem;
    background: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    font-size: ${typography.sizes.small};
    font-weight: 700;
    cursor: pointer;

    &:hover {
        border-color: ${(p) => p.theme.accent};
        color: ${(p) => p.theme.accent};
    }
`;

const PcdBulkDelete = styled.button`
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.45rem 0.9rem;
    border: none;
    border-radius: 0.6rem;
    background: #dc2626;
    color: #fff;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    cursor: pointer;

    &:hover:not(:disabled) {
        background: #b91c1c;
    }

    &:disabled {
        opacity: 0.6;
        cursor: not-allowed;
    }
`;

const PcdChipRow = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-bottom: 0.9rem;
`;

const PcdChip = styled.button<{ $active: boolean; $color?: string }>`
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.25rem 0.65rem;
    border-radius: 999px;
    border: 1.5px solid ${(p) => (p.$active ? (p.$color ?? p.theme.accent) : p.theme.mutedText + '30')};
    background: ${(p) => (p.$active ? (p.$color ?? p.theme.accent) + '20' : 'transparent')};
    color: ${(p) => p.theme.text};
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;

    b {
        font-weight: 800;
        color: ${(p) => p.theme.mutedText};
    }

    &:hover {
        border-color: ${(p) => p.$color ?? p.theme.accent};
    }
`;

const PcdBoxSwatch = styled.span<{ $color: string }>`
    width: 0.8rem;
    height: 0.8rem;
    border-radius: 0.2rem;
    background: ${(p) => p.$color};
    flex-shrink: 0;
`;

// ─── Class guide (body of the guide sheet) ──────────────────────────────────

const guideLabel: React.CSSProperties = {
    fontSize: '0.7rem',
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    opacity: 0.55,
    margin: '0 0 0.4rem',
};

// One row per class (sample or tinted swatch tile + name + description), then the
// leaf rule as a callout, then the edge cases tucked away until asked for.
function PcdClassGuide({ samples }: { samples: Record<number, string> }) {
    const { t } = useTranslation();

    return (
        <div style={{ padding: '0 1rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <section>
                <h3 style={guideLabel}>{t('annotate.pcd.classes')}</h3>
                {PCD_CLASSES.map((c, i) => (
                    <div
                        key={c.id}
                        style={{
                            display: 'flex',
                            gap: '0.75rem',
                            alignItems: 'center',
                            padding: '0.6rem 0',
                            borderTop: i ? '1px solid var(--border)' : undefined,
                        }}
                    >
                        {samples[c.id] ? (
                            <img
                                src={samples[c.id]}
                                alt={c.name}
                                loading="lazy"
                                style={{
                                    width: 48,
                                    height: 48,
                                    flexShrink: 0,
                                    objectFit: 'cover',
                                    borderRadius: 8,
                                    boxShadow: `0 0 0 2px ${c.color}`,
                                }}
                            />
                        ) : (
                            <div
                                aria-hidden
                                style={{
                                    width: 48,
                                    height: 48,
                                    flexShrink: 0,
                                    borderRadius: 8,
                                    display: 'grid',
                                    placeItems: 'center',
                                    background: `color-mix(in srgb, ${c.color} 16%, transparent)`,
                                }}
                            >
                                <PcdBoxSwatch $color={c.color} style={{ width: '1rem', height: '1rem' }} />
                            </div>
                        )}
                        <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                                {c.name} <span style={{ fontWeight: 500, opacity: 0.45 }}>· {c.id}</span>
                            </div>
                            <div style={{ fontSize: '0.78rem', opacity: 0.7, lineHeight: 1.35 }}>
                                {t(`annotate.pcd.classDesc.${c.name}`)}
                            </div>
                        </div>
                    </div>
                ))}
            </section>

            <section
                style={{
                    borderRadius: 10,
                    padding: '0.75rem 0.9rem',
                    background: 'var(--muted)',
                    fontSize: '0.8rem',
                    lineHeight: 1.45,
                }}
            >
                <div style={{ fontWeight: 600, marginBottom: '0.35rem' }}>{t('annotate.pcd.traceQuestion')}</div>
                <p style={{ margin: '0 0 0.25rem' }}>
                    <b>{t('annotate.pcd.yes')}</b>
                    {t('annotate.pcd.yesBody')}
                </p>
                <p style={{ margin: 0 }}>
                    <b>{t('annotate.pcd.no')}</b>
                    {t('annotate.pcd.noBody')}
                </p>
            </section>

            <details>
                <summary style={{ ...guideLabel, margin: 0, cursor: 'pointer' }}>
                    {t('annotate.pcd.edgeCases')} ({PCD_EDGE_CASES.length})
                </summary>
                <div style={{ marginTop: '0.4rem' }}>
                    {PCD_EDGE_CASES.map((ec, i) => {
                        const cls = PCD_CLASSES.find((c) => c.name === ec.cls);
                        return (
                            <div
                                key={ec.key}
                                style={{
                                    display: 'flex',
                                    gap: '0.6rem',
                                    alignItems: 'baseline',
                                    padding: '0.45rem 0',
                                    borderTop: i ? '1px solid var(--border)' : undefined,
                                    fontSize: '0.78rem',
                                    lineHeight: 1.4,
                                }}
                            >
                                <span
                                    style={{
                                        flex: '0 0 6.5rem',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.4rem',
                                        fontWeight: 600,
                                        opacity: cls ? 1 : 0.55,
                                    }}
                                >
                                    {/* skip has no class colour; keep the swatch column so labels line up */}
                                    {cls ? <PcdBoxSwatch $color={cls.color} /> : <span style={{ width: '0.8rem', flexShrink: 0 }} />}
                                    {cls ? cls.name : t('annotate.pcd.skip')}
                                </span>
                                <span style={{ opacity: 0.8 }}>{t(`annotate.pcd.edge.${ec.key}`)}</span>
                            </div>
                        );
                    })}
                </div>
            </details>
        </div>
    );
}

const PcdBoxList = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    max-height: 420px;
    overflow-y: auto;
    margin-bottom: 1rem;
`;

const PcdActions = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    margin-top: auto;
    padding-top: 1rem;
    border-top: 1px solid ${(p) => p.theme.mutedText}20;
`;

const PcdSecondaryButton = styled.button`
    padding: 0.65rem 0.5rem;
    border-radius: 10px;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    background: transparent;
    color: ${(p) => p.theme.text};
    font-weight: 700;
    font-size: ${typography.sizes.small};
    cursor: pointer;

    &:hover:not(:disabled) {
        border-color: ${(p) => p.theme.accent};
        color: ${(p) => p.theme.accent};
    }

    &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }
`;

const PcdEmptyBoxHint = styled.p`
    font-size: ${typography.sizes.small};
    color: ${(p) => p.theme.mutedText};
    margin: 0 0 1.25rem;
`;

const PcdDropzone = styled.div<{ $active: boolean }>`
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
    padding: 1.5rem;
    margin-bottom: 1.5rem;
    border: 2px dashed ${(p) => (p.$active ? p.theme.accent : p.theme.mutedText + '60')};
    border-radius: 1rem;
    background: ${(p) => (p.$active ? p.theme.accent + '15' : 'transparent')};
    color: ${(p) => (p.$active ? p.theme.accent : p.theme.mutedText)};
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    transition: all 0.2s ease;
`;

const PcdThumb = styled.img`
    width: 56px;
    height: 56px;
    object-fit: cover;
    border-radius: 0.5rem;
    border: 1px solid ${(p) => p.theme.mutedText}30;
`;

const PcdProgressTrack = styled.div`
    width: 100%;
    height: 0.5rem;
    border-radius: 999px;
    background: ${(p) => p.theme.mutedText}25;
    overflow: hidden;
    margin-top: 0.5rem;
`;

const PcdProgressFill = styled.div<{ $percent: number }>`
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

// Deep link from the /job "Awaiting Detection Review" card:
// /manual-annotation?pcd_job=<external job id> opens the PCD list filtered
// to that digitisation job. Read once at mount (before the useState
// initialisers below) and stripped from the URL afterwards.
const initialPcdJobParam = (): string | null =>
    new URLSearchParams(window.location.search).get('pcd_job');

export default function AdminAnnotate() {
    const { t } = useTranslation();
    const page = usePage<PageProps>();
    const annotations = page.props.annotations ?? [];
    const batches = page.props.batches ?? [];
    const upload = useSyncExternalStore(subscribeBatchUpload, getBatchUploadSnapshot);

    // Reload-safety: a mid-upload page reload can't resume in-flight
    // requests (the browser aborts them), but it shouldn't also strand the
    // user back on the OCR landing screen looking like everything vanished
    // — restore whichever tab/screen they were on so they land back on the
    // PCD list showing whatever actually made it to the server.
    const [annotationType, setAnnotationType] = useState<'ocr' | 'pcd'>(
        () =>
            initialPcdJobParam()
                ? 'pcd'
                : page.props.openAnnotation
                  ? 'ocr'
                  : ((sessionStorage.getItem('annotate.annotationType') as 'ocr' | 'pcd' | null) ?? 'ocr'),
    );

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
    const [activeJob, setActiveJob] = useState<ActiveJob | null>(null);
    // 'done' filters the entry list below to just what's been saved so far,
    // so hitting "View saved entries" shows exactly that instead of the
    // mixed draft/done list.
    const [entryFilter, setEntryFilter] = useState<'all' | 'done'>('all');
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
    const paceRef = useRef<{ startedAt: number | null; done: number }>({ startedAt: null, done: 0 });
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

    const handleSave = async (options?: { markDone?: boolean }) => {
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
        if (screen === 'job' || options?.markDone) formData.append('status', 'done');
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
            } else if (linkedSheetId !== null) {
                // Opened from a specimen's gallery card — go back to it
                // (highlighted) rather than resetting into a blank "new
                // annotation" form, which has nothing to do with that sheet.
                router.visit(`/species?tab=specimens&highlight=${linkedSheetId}&saved=1`);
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
            paceRef.current = { startedAt: null, done: 0 };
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

    // Called once the server has marked an entry done: update the list, then
    // move to the next draft (or back to an empty editor when none remain).
    const finishJobEntry = async (doneId: number) => {
        if (!activeJob) return;
        paceRef.current.done += 1;
        const doneIndex = activeJob.entries.findIndex((entry) => entry.id === doneId);
        const entries = activeJob.entries.map((entry) =>
            entry.id === doneId ? { ...entry, status: 'done' as const } : entry,
        );
        setActiveJob({ ...activeJob, entries });
        router.reload({ only: ['annotations', 'batches'] });

        const next =
            entries.find((entry, i) => entry.status === 'draft' && i > doneIndex) ??
            entries.find((entry) => entry.status === 'draft');
        if (next) {
            await loadAnnotation(next.id);
            setStatusMsg({ type: 'success', text: t('annotate.msg.doneNext') });
        } else {
            resetForm();
            setStatusMsg({ type: 'success', text: t('annotate.msg.doneAll') });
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

    // ─── PCD annotation state/handlers ──────────────────────────────────────

    const [pcdImages, setPcdImages] = useState<PcdImageListItem[]>([]);
    // classId -> sample image URL for the class guide; classes without one are absent.
    const [pcdClassSamples, setPcdClassSamples] = useState<Record<number, string>>({});
    // Refetched on every open: the signed URLs expire after 15 minutes.
    const loadPcdClassSamples = async (open: boolean) => {
        if (!open) return;
        try {
            const payload = await apiFetch('/api/pcd-class-samples');
            const samples = payload.samples as { classId: number; url: string | null }[];
            setPcdClassSamples(
                Object.fromEntries(samples.filter((s) => s.url).map((s) => [s.classId, s.url as string])),
            );
        } catch {
            // Samples are a nicety; the guide still works without them.
        }
    };
    // Only 'list' is worth restoring — 'editor' needs pcdDetail for a
    // specific image, which isn't (and shouldn't be) persisted.
    const [pcdScreen, setPcdScreen] = useState<'landing' | 'editor' | 'list'>(
        () => (initialPcdJobParam() || sessionStorage.getItem('annotate.pcdScreen') === 'list' ? 'list' : 'landing'),
    );
    const [pcdSelectedImageId, setPcdSelectedImageId] = useState<number | null>(null);
    const [pcdDetail, setPcdDetail] = useState<PcdImageDetail | null>(null);
    const [pcdBoxes, setPcdBoxes] = useState<PcdBox[]>([]);
    const [pcdSelectedBoxId, setPcdSelectedBoxId] = useState<string | null>(null);
    const [pcdMode, setPcdMode] = useState<PcdMode>('edit');
    // CVAT-style: drawing is one-shot (back to edit after each box) unless sticky.
    const [pcdStickyDraw, setPcdStickyDraw] = useState(false);
    const [pcdSavedSig, setPcdSavedSig] = useState('[]');
    const [pcdClassFilter, setPcdClassFilter] = useState<number | 'all'>('all');

    const [pcdZoomScale, setPcdZoomScale] = useState(1);
    const [pcdPosition, setPcdPosition] = useState({ x: 0, y: 0 });
    const [pcdIsPanning, setPcdIsPanning] = useState(false);
    const pcdStageRef = useRef<HTMLDivElement>(null);
    const [pcdDrag, setPcdDrag] = useState<PcdDragState | null>(null);

    const [pcdIsLoadingDetail, setPcdIsLoadingDetail] = useState(false);
    const [pcdIsSaving, setPcdIsSaving] = useState(false);
    const [pcdIsInferring, setPcdIsInferring] = useState(false);
    const [pcdDragOver, setPcdDragOver] = useState(false);
    const [pcdShowDrop, setPcdShowDrop] = useState(false);
    const [pcdIsUploading, setPcdIsUploading] = useState(false);
    const [pcdUploadProgress, setPcdUploadProgress] = useState<{ completed: number; total: number } | null>(null);
    const [pcdStatusMsg, setPcdStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const [pcdSelectedIds, setPcdSelectedIds] = useState<Set<number>>(new Set());
    const [pcdFolderFilter, setPcdFolderFilter] = useState<string | 'all'>('all');
    // Separates manual uploads from images imported out of digitisation jobs'
    // detection review; the job filter only applies to the latter.
    const [pcdSourceFilter, setPcdSourceFilter] = useState<'all' | 'upload' | 'digitisation'>(() =>
        initialPcdJobParam() ? 'digitisation' : 'all',
    );
    const [pcdJobFilter, setPcdJobFilter] = useState<string | 'all'>(() => initialPcdJobParam() ?? 'all');
    const [pcdIsBulkActing, setPcdIsBulkActing] = useState(false);
    // Raw/unclamped page number — see pcdPage below for why this isn't used directly.
    const [pcdPageRaw, setPcdPageRaw] = useState(1);

    const pcdImgRef = useRef<HTMLImageElement>(null);
    const pcdUploadInputRef = useRef<HTMLInputElement>(null);

    // Undo/redo for pcdBoxes. Kept as refs (not state) since history entries
    // don't need to trigger re-renders on their own — only the pcdBoxes
    // assignments from undo/redo do. A move/resize drag pushes exactly one
    // entry per gesture (snapshotted at drag-start), not one per mousemove.
    const pcdHistoryRef = useRef<PcdBox[][]>([]);
    const pcdFutureRef = useRef<PcdBox[][]>([]);
    const pcdDragStartBoxesRef = useRef<PcdBox[] | null>(null);
    const pcdIdCounterRef = useRef(0);
    const nextPcdId = (prefix: string) => `${prefix}-${++pcdIdCounterRef.current}`;

    const resetPcdHistory = () => {
        pcdHistoryRef.current = [];
        pcdFutureRef.current = [];
    };

    const resetPcdEditor = () => {
        setPcdSelectedImageId(null);
        setPcdDetail(null);
        setPcdBoxes([]);
        setPcdSelectedBoxId(null);
        setPcdStatusMsg(null);
        resetPcdHistory();
    };

    const pushPcdHistory = (snapshot: PcdBox[]) => {
        pcdHistoryRef.current = [...pcdHistoryRef.current, snapshot].slice(-50);
        pcdFutureRef.current = [];
    };

    const undoPcdBoxes = () => {
        const history = pcdHistoryRef.current;
        if (history.length === 0) return;
        const previous = history[history.length - 1];
        pcdHistoryRef.current = history.slice(0, -1);
        pcdFutureRef.current = [...pcdFutureRef.current, pcdBoxes];
        setPcdBoxes(previous);
        setPcdSelectedBoxId(null);
    };

    const redoPcdBoxes = () => {
        const future = pcdFutureRef.current;
        if (future.length === 0) return;
        const next = future[future.length - 1];
        pcdFutureRef.current = future.slice(0, -1);
        pcdHistoryRef.current = [...pcdHistoryRef.current, pcdBoxes];
        setPcdBoxes(next);
        setPcdSelectedBoxId(null);
    };

    const loadPcdImages = async () => {
        try {
            const data = (await apiFetch('/api/pcd-images')) as { images: PcdImageListItem[] };
            setPcdImages(data.images);
            const stillPresent = new Set(data.images.map((img) => img.id));
            setPcdSelectedIds((prev) => {
                const filtered = new Set(Array.from(prev).filter((id) => stillPresent.has(id)));
                return filtered.size === prev.size ? prev : filtered;
            });
        } catch (error) {
            setPcdStatusMsg({ type: 'error', text: error instanceof Error ? error.message : t('annotate.pcd.msg.loadImagesFailed') });
        }
    };

    useEffect(() => {
        void loadPcdImages();
        // Drop the deep-link param so a reload doesn't re-apply the filter.
        if (initialPcdJobParam()) {
            window.history.replaceState(window.history.state, '', window.location.pathname);
        }
    }, []);

    // The actual upload batch runs in pcdUploadManager, independent of this
    // component's mount state (see that module for why) — this effect only
    // mirrors its progress into local state for rendering, and re-syncs
    // immediately on mount in case a batch is still running from a previous
    // visit to this page.
    const pcdWasUploadingRef = useRef(false);

    useEffect(() => {
        const syncFromManager = () => {
            const snapshot = getPcdUploadSnapshot();
            setPcdIsUploading(snapshot.isUploading);
            setPcdUploadProgress(
                snapshot.total > 0 ? { completed: snapshot.completed, total: snapshot.total } : null,
            );

            if (pcdWasUploadingRef.current && !snapshot.isUploading) {
                const succeeded = snapshot.total - snapshot.failures.length;
                if (snapshot.failures.length === 0) {
                    setPcdStatusMsg({ type: 'success', text: t('annotate.pcd.msg.uploadedN', { n: succeeded }) });
                } else {
                    const shown = snapshot.failures.slice(0, 3).join('; ');
                    const more =
                        snapshot.failures.length > 3
                            ? t('annotate.pcd.msg.more', { n: snapshot.failures.length - 3 })
                            : '';
                    setPcdStatusMsg({
                        type: 'error',
                        text: t('annotate.pcd.msg.uploadedPartial', {
                            done: succeeded,
                            total: snapshot.total,
                            list: shown,
                            more,
                        }),
                    });
                }
            }
            pcdWasUploadingRef.current = snapshot.isUploading;
        };

        syncFromManager();
        const unsubscribe = subscribePcdUpload(syncFromManager);
        setPcdImageUploadedListener((image: PcdUploadedImage) => {
            setPcdImages((prev) => [image, ...prev]);
        });

        return () => {
            unsubscribe();
            setPcdImageUploadedListener(null);
        };
    }, [t]);

    useEffect(() => {
        sessionStorage.setItem('annotate.annotationType', annotationType);
    }, [annotationType]);

    useEffect(() => {
        sessionStorage.setItem('annotate.pcdScreen', pcdScreen === 'editor' ? 'landing' : pcdScreen);
    }, [pcdScreen]);

    useEffect(() => {
        setPcdZoomScale(1);
        setPcdPosition({ x: 0, y: 0 });
    }, [pcdSelectedImageId]);

    const openPcdImage = async (id: number) => {
        setPcdIsLoadingDetail(true);
        setPcdStatusMsg(null);
        try {
            const data = (await apiFetch(`/api/pcd-images/${id}`)) as PcdImageDetail;
            setPcdSelectedImageId(id);
            setPcdDetail(data);
            const loadedBoxes = data.annotations.map((a) => ({
                id: `saved-${a.id}`,
                classId: a.classId,
                xCenter: a.xCenter,
                yCenter: a.yCenter,
                width: a.width,
                height: a.height,
            }));
            setPcdBoxes(loadedBoxes);
            setPcdSavedSig(pcdBoxesSig(loadedBoxes));
            setPcdSelectedBoxId(null);
            resetPcdHistory();
            setPcdScreen('editor');
        } catch (error) {
            setPcdStatusMsg({ type: 'error', text: error instanceof Error ? error.message : t('annotate.pcd.msg.loadImageFailed') });
        } finally {
            setPcdIsLoadingDetail(false);
        }
    };

    const isPcdImageFile = (file: File) =>
        file.type.startsWith('image/') || IMAGE_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext));

    // Picking a folder/files uploads every image inside it straight to the
    // server in the background (see pcdUploadManager) — nothing is staged or
    // annotatable client-side first. Only already-uploaded images can be
    // opened for annotation, via openPcdImage below.
    const handlePcdUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
        const fileList = event.target.files;
        if (!fileList || fileList.length === 0) return;

        const picked = Array.from(fileList);
        if (pcdUploadInputRef.current) pcdUploadInputRef.current.value = '';
        queuePcdFiles(picked);
    };

    const handlePcdDrop = async (event: React.DragEvent<HTMLElement>) => {
        event.preventDefault();
        setPcdDragOver(false);
        queuePcdFiles(await filesFromDrop(event.dataTransfer));
    };

    const queuePcdFiles = (picked: File[]) => {
        if (picked.length === 0) return;
        setPcdShowDrop(false);

        // Folder selection / drop returns every file in the tree, not just
        // images, and ignores the input's accept="image/*" hint.
        const pickedImageFiles = picked.filter(isPcdImageFile);
        const allImageFiles = pickedImageFiles.filter((file) => file.size <= PCD_MAX_UPLOAD_MB * 1024 * 1024);
        const tooLarge = pickedImageFiles.length - allImageFiles.length;

        if (getPcdUploadSnapshot().isUploading) {
            setPcdStatusMsg({ type: 'error', text: t('annotate.pcd.msg.alreadyUploading') });
            return;
        }

        // Re-picking the same folder after an interrupted batch (e.g. an
        // accidental page reload) should only upload what's actually missing
        // — the server (pcdImages, already loaded) is the source of truth for
        // what made it in, not any client-side progress state.
        const alreadyUploaded = new Set(pcdImages.map((img) => img.originalFilename));
        const files = allImageFiles.filter((file) => !alreadyUploaded.has(file.name));
        const skipped = allImageFiles.length - files.length;

        const tooLargeNote = tooLarge > 0 ? ` ${tooLarge} image(s) over ${PCD_MAX_UPLOAD_MB} MB were skipped.` : '';

        if (files.length === 0) {
            const reason =
                skipped > 0
                    ? t('annotate.pcd.msg.allAlreadyUploaded', { n: skipped })
                    : tooLarge > 0
                      ? ''
                      : t('annotate.pcd.msg.noImageFiles');
            setPcdStatusMsg({ type: 'error', text: (reason + tooLargeNote).trim() });
            return;
        }

        setPcdStatusMsg(
            skipped > 0 || tooLarge > 0
                ? {
                      type: 'success',
                      text: skipped > 0
                          ? t('annotate.pcd.msg.uploadingSkipped', { n: files.length, skipped }) + tooLargeNote
                          : `Uploading ${files.length} image(s)…${tooLargeNote}`,
                  }
                : null,
        );
        setPcdScreen('list');
        startPcdUpload(files);
    };

    const pcdBoxesToPayload = (boxes: PcdBox[]) =>
        boxes.map((b) => ({
            class_id: b.classId,
            x_center: b.xCenter,
            y_center: b.yCenter,
            width: b.width,
            height: b.height,
        }));

    const handlePcdSave = async (): Promise<boolean> => {
        if (pcdSelectedImageId === null) return false;
        setPcdIsSaving(true);
        setPcdStatusMsg(null);
        try {
            await apiFetch(`/api/pcd-images/${pcdSelectedImageId}/annotations`, {
                method: 'PUT',
                body: JSON.stringify({ boxes: pcdBoxesToPayload(pcdBoxes) }),
            });
            setPcdSavedSig(pcdBoxesSig(pcdBoxes));
            await loadPcdImages();
            setPcdStatusMsg({ type: 'success', text: t('annotate.pcd.msg.saved') });
            return true;
        } catch (error) {
            setPcdStatusMsg({ type: 'error', text: error instanceof Error ? error.message : t('annotate.pcd.msg.saveFailed') });
            return false;
        } finally {
            setPcdIsSaving(false);
        }
    };

    const handlePcdVerify = async () => {
        if (pcdSelectedImageId === null) return;

        if (pcdIsDirty) {
            const saved = await handlePcdSave();
            if (!saved) return;
        }

        setPcdIsSaving(true);
        setPcdStatusMsg(null);
        try {
            const data = (await apiFetch(`/api/pcd-images/${pcdSelectedImageId}/verify`, { method: 'PUT' })) as {
                resumed: boolean;
            };
            await openPcdImage(pcdSelectedImageId);
            await loadPcdImages();
            setPcdStatusMsg({
                type: 'success',
                text:
                    pcdDetail?.source === 'digitisation' && !data.resumed
                        ? 'Verified, but resuming digitisation failed — this image still counts as PCD training data.'
                        : 'Image verified.',
            });
        } catch (error) {
            setPcdStatusMsg({ type: 'error', text: error instanceof Error ? error.message : 'Verify failed.' });
        } finally {
            setPcdIsSaving(false);
        }
    };

    const handlePcdInfer = async () => {
        if (pcdSelectedImageId === null) return;
        setPcdIsInferring(true);
        setPcdStatusMsg(null);
        try {
            const data = (await apiFetch(`/api/pcd-images/${pcdSelectedImageId}/infer`, { method: 'POST' })) as {
                boxes: { classId: number; xCenter: number; yCenter: number; width: number; height: number }[];
            };
            pushPcdHistory(pcdBoxes);
            setPcdBoxes((prev) => [
                ...prev,
                ...data.boxes.map((b) => ({ id: nextPcdId('inferred'), ...b })),
            ]);
            setPcdStatusMsg({ type: 'success', text: t('annotate.pcd.msg.inferAdded', { n: data.boxes.length }) });
        } catch (error) {
            setPcdStatusMsg({ type: 'error', text: error instanceof Error ? error.message : t('annotate.pcd.msg.inferFailed') });
        } finally {
            setPcdIsInferring(false);
        }
    };

    const handlePcdDeleteImage = async (id: number) => {
        if (!window.confirm(t('annotate.pcd.msg.deleteConfirm'))) return;
        try {
            await apiFetch(`/api/pcd-images/${id}`, { method: 'DELETE' });
            if (pcdSelectedImageId === id) resetPcdEditor();
            setPcdSelectedIds((prev) => {
                if (!prev.has(id)) return prev;
                const next = new Set(prev);
                next.delete(id);
                return next;
            });
            await loadPcdImages();
        } catch (error) {
            setPcdStatusMsg({ type: 'error', text: error instanceof Error ? error.message : t('annotate.pcd.msg.deleteFailed') });
        }
    };

    // Images matching the folder filter (if any) — across every page. Bulk
    // actions operate on whatever's checked in pcdSelectedIds regardless of
    // page, but "select all" and the table body itself only ever look at
    // one page's slice of this (see pcdPagedImages below).
    const pcdFolderNames = useMemo(
        () => Array.from(new Set(pcdImages.map((img) => img.uploadFolder).filter((f): f is string => f !== null))).sort(),
        [pcdImages],
    );
    // One entry per digitisation job that has images in the PCD dataset.
    const pcdJobOptions = useMemo(() => {
        const jobs = new Map<string, string>();
        for (const img of pcdImages) {
            if (img.jobId) jobs.set(img.jobId, img.jobName || img.jobId);
        }
        return Array.from(jobs, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
    }, [pcdImages]);
    const pcdFilteredImages = useMemo(
        () =>
            pcdImages.filter(
                (img) =>
                    (pcdSourceFilter === 'all' || img.source === pcdSourceFilter) &&
                    (pcdJobFilter === 'all' || img.jobId === pcdJobFilter) &&
                    (pcdFolderFilter === 'all' ||
                        (pcdFolderFilter === '__none__' ? img.uploadFolder === null : img.uploadFolder === pcdFolderFilter)),
            ),
        [pcdImages, pcdFolderFilter, pcdSourceFilter, pcdJobFilter],
    );

    const pcdCurrentIdx = pcdFilteredImages.findIndex((img) => img.id === pcdSelectedImageId);
    const pcdPrevId = pcdCurrentIdx > 0 ? pcdFilteredImages[pcdCurrentIdx - 1].id : null;
    const pcdNextId =
        pcdCurrentIdx >= 0 && pcdCurrentIdx < pcdFilteredImages.length - 1 ? pcdFilteredImages[pcdCurrentIdx + 1].id : null;
    const pcdIsDirty = pcdBoxesSig(pcdBoxes) !== pcdSavedSig;

    const goToPcdImage = (id: number | null) => {
        if (id === null || pcdIsLoadingDetail) return;
        if (pcdIsDirty && !window.confirm('You have unsaved boxes on this image. Leave without saving?')) return;
        void openPcdImage(id);
    };

    const saveAndGoNextPcd = async () => {
        if (pcdNextId === null) return void handlePcdSave();
        if (await handlePcdSave()) void openPcdImage(pcdNextId);
    };

    const pcdTotalPages = Math.max(1, Math.ceil(pcdFilteredImages.length / PCD_PAGE_SIZE));
    // Clamped purely during render, never written back to pcdPageRaw —
    // deleting the last item on the last page (or switching folder filters)
    // can put the stored page number out of range, but the next explicit
    // Previous/Next click computes off this already-clamped value, so it
    // self-corrects without needing an effect to sync state back.
    const pcdPage = Math.min(pcdPageRaw, pcdTotalPages);
    const pcdPagedImages = useMemo(
        () => pcdFilteredImages.slice((pcdPage - 1) * PCD_PAGE_SIZE, pcdPage * PCD_PAGE_SIZE),
        [pcdFilteredImages, pcdPage],
    );

    const togglePcdSelection = (id: number) => {
        setPcdSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            return next;
        });
    };

    const pcdAllOnPageSelected =
        pcdPagedImages.length > 0 && pcdPagedImages.every((img) => pcdSelectedIds.has(img.id));

    const togglePcdSelectAllOnPage = () => {
        setPcdSelectedIds((prev) => {
            const next = new Set(prev);
            if (pcdAllOnPageSelected) {
                pcdPagedImages.forEach((img) => next.delete(img.id));
            } else {
                pcdPagedImages.forEach((img) => next.add(img.id));
            }
            return next;
        });
    };

    const handleBulkDeletePcdImages = async () => {
        const ids = Array.from(pcdSelectedIds);
        if (ids.length === 0) return;
        if (!window.confirm(t('annotate.pcd.msg.bulkDeleteConfirm', { n: ids.length }))) return;

        setPcdIsBulkActing(true);
        setPcdStatusMsg(null);
        try {
            const data = (await apiFetch('/api/pcd-images/bulk-delete', {
                method: 'POST',
                body: JSON.stringify({ ids }),
            })) as { message: string };
            if (ids.includes(pcdSelectedImageId ?? -1)) resetPcdEditor();
            setPcdSelectedIds(new Set());
            await loadPcdImages();
            setPcdStatusMsg({ type: 'success', text: data.message });
        } catch (error) {
            setPcdStatusMsg({ type: 'error', text: error instanceof Error ? error.message : t('annotate.pcd.msg.bulkDeleteFailed') });
        } finally {
            setPcdIsBulkActing(false);
        }
    };


    const pcdRelativePos = (e: React.MouseEvent) => {
        const rect = pcdImgRef.current!.getBoundingClientRect();
        return {
            x: clamp01((e.clientX - rect.left) / rect.width),
            y: clamp01((e.clientY - rect.top) / rect.height),
        };
    };

    const handlePcdStageMouseDown = (e: React.MouseEvent) => {
        // Middle-mouse drag pans in any mode (CVAT-style).
        if (e.button === 1) {
            e.preventDefault();
            setPcdIsPanning(true);
            return;
        }
        if (pcdMode === 'pan') {
            if (pcdZoomScale > 1) setPcdIsPanning(true);
            return;
        }
        if (pcdMode === 'draw') {
            const { x, y } = pcdRelativePos(e);
            setPcdDrag({ type: 'draw', startX: x, startY: y, curX: x, curY: y });
            setPcdSelectedBoxId(null);
            return;
        }
        // edit mode: clicking empty stage deselects; dragging it pans
        setPcdSelectedBoxId(null);
        if (pcdZoomScale > 1) setPcdIsPanning(true);
    };

    const handlePcdStageMouseMove = (e: React.MouseEvent) => {
        if (pcdIsPanning) {
            setPcdPosition((prev) => ({ x: prev.x + e.movementX, y: prev.y + e.movementY }));
            return;
        }
        if (!pcdDrag) return;

        if (pcdDrag.type === 'draw') {
            const { x, y } = pcdRelativePos(e);
            setPcdDrag({ ...pcdDrag, curX: x, curY: y });
        } else if (pcdDrag.type === 'move') {
            const rect = pcdImgRef.current!.getBoundingClientRect();
            const dx = (e.clientX - pcdDrag.startMouseX) / rect.width / pcdZoomScale;
            const dy = (e.clientY - pcdDrag.startMouseY) / rect.height / pcdZoomScale;
            const half = { w: pcdDrag.startBox.width / 2, h: pcdDrag.startBox.height / 2 };
            const xCenter = clamp01(pcdDrag.startBox.xCenter + dx);
            const yCenter = clamp01(pcdDrag.startBox.yCenter + dy);
            setPcdBoxes((prev) =>
                prev.map((b) =>
                    b.id === pcdDrag.boxId
                        ? {
                              ...b,
                              xCenter: Math.min(Math.max(xCenter, half.w), 1 - half.w),
                              yCenter: Math.min(Math.max(yCenter, half.h), 1 - half.h),
                          }
                        : b,
                ),
            );
        } else if (pcdDrag.type === 'resize') {
            // The grabbed edge(s) follow the mouse; everything else stays put.
            const { x, y } = pcdRelativePos(e);
            const c = { ...pcdDrag.start };
            if (pcdDrag.edgeX) c[pcdDrag.edgeX] = x;
            if (pcdDrag.edgeY) c[pcdDrag.edgeY] = y;
            setPcdBoxes((prev) =>
                prev.map((b) =>
                    b.id === pcdDrag.boxId ? { ...b, ...pcdBoxFromCorners(c.left, c.top, c.right, c.bottom) } : b,
                ),
            );
        }
    };

    const finishPcdDrag = () => {
        setPcdIsPanning(false);
        if (pcdDrag?.type === 'draw') {
            const box = pcdBoxFromCorners(pcdDrag.startX, pcdDrag.startY, pcdDrag.curX, pcdDrag.curY);
            if (box.width > 0.005 && box.height > 0.005) {
                pushPcdHistory(pcdBoxes);
                const id = nextPcdId('new');
                setPcdBoxes((prev) => [...prev, { id, classId: 0, ...box }]);
                setPcdSelectedBoxId(id);
                if (!pcdStickyDraw) setPcdMode('edit');
            }
        } else if (pcdDrag?.type === 'move' || pcdDrag?.type === 'resize') {
            if (pcdDragStartBoxesRef.current) {
                pushPcdHistory(pcdDragStartBoxesRef.current);
                pcdDragStartBoxesRef.current = null;
            }
        }
        setPcdDrag(null);
    };

    const startMovePcdBox = (e: React.MouseEvent, box: PcdBox) => {
        if (pcdMode !== 'edit') return;
        e.stopPropagation();
        setPcdSelectedBoxId(box.id);
        pcdDragStartBoxesRef.current = pcdBoxes;
        setPcdDrag({ type: 'move', boxId: box.id, startMouseX: e.clientX, startMouseY: e.clientY, startBox: box });
    };

    const startResizePcdBox = (
        e: React.MouseEvent,
        box: PcdBox,
        edgeX: 'left' | 'right' | null,
        edgeY: 'top' | 'bottom' | null,
    ) => {
        e.stopPropagation();
        pcdDragStartBoxesRef.current = pcdBoxes;
        setPcdDrag({ type: 'resize', boxId: box.id, start: pcdBoxCorners(box), edgeX, edgeY });
    };

    const updatePcdBoxClass = (boxId: string, classId: number) => {
        pushPcdHistory(pcdBoxes);
        setPcdBoxes((prev) => prev.map((b) => (b.id === boxId ? { ...b, classId } : b)));
    };

    const deletePcdBox = (boxId: string) => {
        pushPcdHistory(pcdBoxes);
        setPcdBoxes((prev) => prev.filter((b) => b.id !== boxId));
        if (pcdSelectedBoxId === boxId) setPcdSelectedBoxId(null);
    };

    const clearAllPcdBoxes = () => {
        if (pcdBoxes.length === 0) return;
        if (!window.confirm(t('annotate.pcd.msg.clearConfirm', { n: pcdBoxes.length }))) return;
        pushPcdHistory(pcdBoxes);
        setPcdBoxes([]);
        setPcdSelectedBoxId(null);
    };

    // Filtering is view-only — pcdBoxes (what gets saved) is never touched.
    const pcdVisibleBoxes = pcdClassFilter === 'all' ? pcdBoxes : pcdBoxes.filter((b) => b.classId === pcdClassFilter);

    const handlePcdClassFilterChange = (value: string) => {
        const next = value === 'all' ? 'all' : Number(value);
        setPcdClassFilter(next);

        const selected = pcdBoxes.find((b) => b.id === pcdSelectedBoxId);
        if (selected && next !== 'all' && selected.classId !== next) {
            setPcdSelectedBoxId(null);
        }
    };

    // Delete removes the selected box; Ctrl+Z/Ctrl+Y undo/redo. Only active
    // while the PCD editor is open, and ignored while typing in a field.
    useEffect(() => {
        if (annotationType !== 'pcd' || pcdScreen !== 'editor') return;

        const handleKeyDown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return;

            const key = e.key.toLowerCase();
            const plain = !e.ctrlKey && !e.metaKey && !e.altKey;

            if (e.key === 'Delete' && pcdSelectedBoxId) {
                e.preventDefault();
                deletePcdBox(pcdSelectedBoxId);
            } else if ((e.ctrlKey || e.metaKey) && key === 's') {
                e.preventDefault();
                void handlePcdSave();
            } else if (plain && key === 'n') {
                // N = draw one box; Shift+N = keep drawing until switched off.
                setPcdStickyDraw(e.shiftKey);
                setPcdMode('draw');
            } else if (plain && key === 'h') {
                setPcdMode('pan');
            } else if (plain && key === 'v') {
                setPcdMode('edit');
            } else if (plain && key === 'f') {
                goToPcdImage(pcdNextId);
            } else if (plain && key === 'd') {
                goToPcdImage(pcdPrevId);
            } else if (e.key === 'Escape') {
                setPcdSelectedBoxId(null);
                setPcdStickyDraw(false);
                setPcdMode('edit');
            } else if ((e.ctrlKey || e.metaKey) && key === 'z') {
                e.preventDefault();
                if (e.shiftKey) redoPcdBoxes();
                else undoPcdBoxes();
            } else if ((e.ctrlKey || e.metaKey) && key === 'y') {
                e.preventDefault();
                redoPcdBoxes();
            }
        };

        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    });

    // Mouse wheel zooms the stage. Native listener: React's onWheel is
    // passive, so it can't stop the page from scrolling underneath.
    useEffect(() => {
        const stage = pcdStageRef.current;
        if (!stage) return;

        const handleWheel = (e: WheelEvent) => {
            e.preventDefault();
            setPcdZoomScale((p) => Math.min(3, Math.max(0.25, p + (e.deltaY < 0 ? 0.25 : -0.25))));
        };

        stage.addEventListener('wheel', handleWheel, { passive: false });
        return () => stage.removeEventListener('wheel', handleWheel);
    });

    const jobDone = activeJob?.entries.filter((entry) => entry.status === 'done').length ?? 0;
    const jobTotal = activeJob?.total ?? 0;
    const jobEta = formatEta(
        paceRef.current.startedAt,
        paceRef.current.done,
        paceRef.current.done + (jobTotal - jobDone),
    );
    const selectedJobEntryDone =
        activeJob?.entries.find((entry) => entry.id === selectedId)?.status === 'done';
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
                {!(annotationType === 'pcd' && pcdScreen === 'editor') && (
                    <Header>
                        <h1>{t('annotate.title')}</h1>
                        <p>{t('annotate.subtitle')}</p>
                    </Header>
                )}

                {((annotationType === 'ocr' && screen === 'landing') ||
                    (annotationType === 'pcd' && pcdScreen === 'landing')) && (
                    <ModeToggleRow>
                        <ModeButton
                            type="button"
                            $active={annotationType === 'ocr'}
                            onClick={() => setAnnotationType('ocr')}
                        >
                            {t('annotate.tabs.ocr')}
                        </ModeButton>
                        <ModeButton
                            type="button"
                            $active={annotationType === 'pcd'}
                            onClick={() => setAnnotationType('pcd')}
                        >
                            {t('annotate.tabs.pcd')}
                        </ModeButton>
                    </ModeToggleRow>
                )}

                {annotationType === 'ocr' && (
                <>
                {screen !== 'landing' && (
                    <BackButton
                        type="button"
                        onClick={() => void (screen === 'job' ? closeJob() : setScreen('landing'))}
                    >
                        <ArrowLeft size={16} />
                        {screen === 'job' ? t('annotate.backToBatches') : t('annotate.backToMenu')}
                    </BackButton>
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
                                {t('annotate.job.doneProgress', { done: jobDone, total: jobTotal })}
                                {jobEta ? ` · ${jobEta}` : ''}
                            </span>
                        </BatchHeaderRow>
                        <PcdProgressTrack style={{ marginTop: 0, marginBottom: '1rem' }}>
                            <PcdProgressFill $percent={jobTotal ? (jobDone / jobTotal) * 100 : 0} />
                        </PcdProgressTrack>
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
                            <ModeButton type="button" $active={entryFilter === 'done'} onClick={() => setEntryFilter('done')}>
                                {t('annotate.job.filterSaved', { n: jobDone })}
                            </ModeButton>
                        </div>
                        <EntryList ref={entryListRef}>
                            {(entryFilter === 'done'
                                ? activeJob.entries.filter((entry) => entry.status === 'done')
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
                                    <EntryBadge $saved={entry.status === 'done'}>
                                        {entry.status === 'done' ? t('annotate.job.done') : t('annotate.job.draft')}
                                    </EntryBadge>
                                </EntryRow>
                            ))}
                            {entryFilter === 'done' && jobDone === 0 && (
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
                    <BatchPanel>
                        <BatchHeaderRow>
                            <SectionTitle style={{ margin: 0 }}>
                                {t('annotate.editor.batchFolder', { n: batchEntries.length })}
                            </SectionTitle>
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
                                            +
                                        </ZoomButton>
                                        <ZoomButton
                                            onClick={handleZoomOut}
                                            title={t('annotate.zoomOut')}
                                            disabled={zoomScale <= 1}
                                        >
                                            −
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
                                    <ImagePlus size={28} />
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
                                    <FieldInput
                                        id={`field-${key}`}
                                        type="text"
                                        value={fields[key]}
                                        onChange={(e) =>
                                            handleFieldChange(key, e.target.value)
                                        }
                                    />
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
                                      ? selectedJobEntryDone
                                          ? t('annotate.editor.saveNextDraft')
                                          : t('annotate.editor.markDoneNext')
                                      : linkedSheetId !== null
                                        ? t('annotate.editor.saveDraft')
                                        : selectedId !== null
                                          ? t('annotate.editor.update')
                                          : t('annotate.editor.save')}
                            </PrimaryButton>

                            {linkedSheetId !== null && screen !== 'job' && (
                                <PrimaryButton
                                    onClick={() => handleSave({ markDone: true })}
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
                                <span>{t('annotate.job.savedProgress', { done: jobDone, total: jobTotal })}</span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setEntryFilter('done');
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
                                          ? (batch.done / batch.total) * 100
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
                                                          done: upload.completed,
                                                          total: upload.total,
                                                      })}${eta ? ` · ${eta}` : ''}`
                                                    : t('annotate.batches.annotated', {
                                                          done: batch.done,
                                                          total: batch.total,
                                                      })}
                                                <PcdProgressTrack>
                                                    <PcdProgressFill $percent={percent} />
                                                </PcdProgressTrack>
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
                </>
                )}

                {annotationType === 'pcd' && (
                <>
                <input
                    type="file"
                    hidden
                    multiple
                    accept="image/*"
                    ref={pcdUploadInputRef}
                    onChange={handlePcdUpload}
                />

                {pcdScreen === 'editor' && (
                    <BackButton type="button" onClick={() => setPcdScreen('list')}>
                        <ArrowLeft size={16} />
                        {t('annotate.backToImages')}
                    </BackButton>
                )}

                {pcdScreen === 'list' && (
                    <BackButton type="button" onClick={() => setPcdScreen('landing')}>
                        <ArrowLeft size={16} />
                        {t('annotate.backToMenu')}
                    </BackButton>
                )}

                {pcdScreen !== 'editor' && pcdShowDrop && (
                    <ExportModalOverlay onClick={() => setPcdShowDrop(false)}>
                        <ExportModalContent onClick={(event) => event.stopPropagation()}>
                            <div className="modal-header">
                                <h3>{t('annotate.pcd.upload')}</h3>
                                <button
                                    type="button"
                                    aria-label="Close"
                                    onClick={() => setPcdShowDrop(false)}
                                    style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer' }}
                                >
                                    <X size={18} />
                                </button>
                            </div>
                            <PcdDropzone
                                $active={pcdDragOver}
                                style={{ cursor: 'pointer', marginBottom: 0, minHeight: '12rem' }}
                                onClick={() => pcdUploadInputRef.current?.click()}
                                onDragOver={(event) => {
                                    event.preventDefault();
                                    setPcdDragOver(true);
                                }}
                                onDragLeave={() => setPcdDragOver(false)}
                                onDrop={(event) => void handlePcdDrop(event)}
                            >
                                <Upload size={20} />
                                {t('annotate.pcd.dropzone')}
                            </PcdDropzone>
                        </ExportModalContent>
                    </ExportModalOverlay>
                )}

                {pcdScreen === 'landing' && (
                    <MenuGrid>
                        <MenuCard type="button" onClick={() => setPcdShowDrop(true)}>
                            <MenuIcon>
                                <FilePlus2 size={22} />
                            </MenuIcon>
                            <MenuTitle>{t('annotate.pcd.uploadImagesTitle')}</MenuTitle>
                            <MenuDescription>
                                {t('annotate.pcd.uploadImagesDesc')}
                            </MenuDescription>
                        </MenuCard>

                        <MenuCard type="button" onClick={() => setPcdScreen('list')}>
                            <MenuIcon>
                                <List size={22} />
                            </MenuIcon>
                            <MenuTitle>{t('annotate.pcd.browseTitle')}</MenuTitle>
                            <MenuDescription>
                                {t('annotate.pcd.browseDesc')}
                            </MenuDescription>
                            <MenuCount>{t('annotate.pcd.uploadedCount', { n: pcdImages.length })}</MenuCount>
                        </MenuCard>
                    </MenuGrid>
                )}

                {pcdIsUploading && pcdUploadProgress && (
                    <StatusBanner $type="success">
                        {t('annotate.pcd.uploadingProgress', {
                            done: pcdUploadProgress.completed,
                            total: pcdUploadProgress.total,
                        })}
                        <PcdProgressTrack>
                            <PcdProgressFill $percent={(pcdUploadProgress.completed / pcdUploadProgress.total) * 100} />
                        </PcdProgressTrack>
                    </StatusBanner>
                )}

                {pcdScreen === 'editor' && pcdDetail && (
                    <LayoutGrid>
                        <PcdLeftColumn>
                            <PcdTitleRow>
                                <PcdFileTitle title={pcdDetail.originalFilename}>{pcdDetail.originalFilename}</PcdFileTitle>
                                <PcdStatusGroup>
                                    <PcdStatusBadge $done={pcdBoxes.length > 0}>
                                        {pcdBoxes.length > 0 ? <CheckCircle2 size={14} /> : <Circle size={14} />}
                                        {pcdBoxes.length > 0 ? `Annotated (${pcdBoxes.length})` : 'Not annotated'}
                                        {pcdIsDirty && ' · unsaved'}
                                    </PcdStatusBadge>
                                    <PcdStatusBadge $done={!!pcdDetail.verifiedAt}>
                                        {pcdDetail.verifiedAt ? <CheckCircle2 size={14} /> : <Circle size={14} />}
                                        {pcdDetail.verifiedAt
                                            ? 'Verified'
                                            : pcdDetail.source === 'digitisation'
                                              ? 'Awaiting digitisation resume'
                                              : 'Not verified'}
                                    </PcdStatusBadge>
                                </PcdStatusGroup>
                            </PcdTitleRow>


                            <PcdEditorToolbar>
                            <PcdNavRow style={{ margin: 0 }}>
                                <ToolbarButton
                                    type="button"
                                    title="Previous image (D)"
                                    onClick={() => goToPcdImage(pcdPrevId)}
                                    disabled={pcdPrevId === null || pcdIsLoadingDetail}
                                >
                                    <ChevronLeft size={16} />
                                </ToolbarButton>
                                <span>
                                    {pcdCurrentIdx >= 0 ? pcdCurrentIdx + 1 : '–'} / {pcdFilteredImages.length}
                                </span>
                                <ToolbarButton
                                    type="button"
                                    title="Next image (F)"
                                    onClick={() => goToPcdImage(pcdNextId)}
                                    disabled={pcdNextId === null || pcdIsLoadingDetail}
                                >
                                    <ChevronRight size={16} />
                                </ToolbarButton>
                            </PcdNavRow>
                                <PcdModeToggle type="single" variant="outline" size="sm" value={pcdMode} onValueChange={(v) => v && setPcdMode(v as PcdMode)}>
                                    <ToggleGroupItem value="draw" title="N = one box, Shift+N = keep drawing">
                                        {t('annotate.pcd.draw')} (N){pcdStickyDraw && ' ∞'}
                                    </ToggleGroupItem>
                                    <ToggleGroupItem value="edit" title="V or Esc">{t('annotate.pcd.selectEdit')} (V)</ToggleGroupItem>
                                    <ToggleGroupItem value="pan" title="H">{t('annotate.pcd.pan')} (H)</ToggleGroupItem>
                                </PcdModeToggle>

                                <PrimaryButton
                                    style={{ padding: '0.5rem 1rem', width: 'auto', marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap', fontSize: '0.85rem' }}
                                    onClick={() => void handlePcdInfer()}
                                    disabled={pcdIsInferring}
                                >
                                    <Sparkles size={14} />
                                    {pcdIsInferring ? t('annotate.pcd.running') : t('annotate.pcd.runInference')}
                                </PrimaryButton>

                                <Sheet onOpenChange={loadPcdClassSamples}>
                                    <SheetTrigger asChild>
                                        <ToolbarButton type="button" title={t('annotate.pcd.classGuide')}>
                                            <HelpCircle size={16} />
                                        </ToolbarButton>
                                    </SheetTrigger>
                                    <SheetContent className="overflow-y-auto">
                                        <SheetHeader>
                                            <SheetTitle>{t('annotate.pcd.guideTitle')}</SheetTitle>
                                            <SheetDescription>
                                                {t('annotate.pcd.guideDesc')}
                                            </SheetDescription>
                                        </SheetHeader>

                                        <PcdClassGuide samples={pcdClassSamples} />
                                    </SheetContent>
                                </Sheet>
                            </PcdEditorToolbar>

                            <PcdStage
                                ref={pcdStageRef}
                                onMouseDown={handlePcdStageMouseDown}
                                onMouseMove={handlePcdStageMouseMove}
                                onMouseUp={finishPcdDrag}
                                onMouseLeave={finishPcdDrag}
                            >
                                {pcdIsLoadingDetail ? (
                                    <PlaceholderLabel>{t('annotate.pcd.loading')}</PlaceholderLabel>
                                ) : (
                                    <>
                                        <ZoomControls>
                                            <ZoomButton onClick={() => setPcdZoomScale((p) => Math.min(p + 0.25, 3))} title={t('annotate.zoomIn')} disabled={pcdZoomScale >= 3}>
                                                +
                                            </ZoomButton>
                                            <ZoomButton onClick={() => setPcdZoomScale((p) => Math.max(p - 0.25, 0.25))} title={t('annotate.zoomOut')} disabled={pcdZoomScale <= 0.25}>
                                                −
                                            </ZoomButton>
                                            <ResetZoomButton
                                                onClick={() => {
                                                    setPcdZoomScale(1);
                                                    setPcdPosition({ x: 0, y: 0 });
                                                }}
                                                title={t('annotate.resetZoom')}
                                                aria-label={t('annotate.resetZoom')}
                                                disabled={pcdZoomScale === 1 && pcdPosition.x === 0 && pcdPosition.y === 0}
                                            >
                                                <RotateCcw size={14} />
                                            </ResetZoomButton>
                                        </ZoomControls>

                                        <PcdStageInner
                                            $scale={pcdZoomScale}
                                            $x={pcdPosition.x}
                                            $y={pcdPosition.y}
                                            $isDragging={pcdIsPanning}
                                            $cursor={pcdMode === 'pan' ? (pcdZoomScale > 1 ? 'grab' : 'default') : pcdMode === 'draw' ? 'crosshair' : 'default'}
                                        >
                                            <PcdStageImg ref={pcdImgRef} src={pcdDetail.displayUrl} alt={pcdDetail.originalFilename} draggable={false} />
                                            <PcdStageSvg>
                                                {pcdVisibleBoxes.map((box) => {
                                                    const c = pcdBoxCorners(box);
                                                    const cls = pcdClassById(box.classId);
                                                    const active = box.id === pcdSelectedBoxId;
                                                    // Edit mode: fade everything but the selected box so
                                                    // its resize handles aren't lost among neighbours. Dimmed boxes
                                                    // ignore the mouse too, so they can't be hit by accident.
                                                    const dimmed = pcdMode === 'edit' && pcdSelectedBoxId !== null && !active;
                                                    return (
                                                        <g key={box.id} opacity={dimmed ? 0.2 : 1} style={{ transition: 'opacity 0.15s' }}>
                                                            <rect
                                                                x={`${c.left * 100}%`}
                                                                y={`${c.top * 100}%`}
                                                                width={`${box.width * 100}%`}
                                                                height={`${box.height * 100}%`}
                                                                fill={cls.color + '22'}
                                                                stroke={cls.color}
                                                                strokeWidth={active ? 1.5 : 0.75}
                                                                style={{ pointerEvents: pcdMode === 'edit' && !dimmed ? 'all' : 'none', cursor: 'move' }}
                                                                onMouseDown={(e) => startMovePcdBox(e, box)}
                                                            />
                                                            {active && pcdMode === 'edit' && (
                                                                <>
                                                                    {(
                                                                        [
                                                                            ['left', null, 'ew-resize', c.left, c.top, c.left, c.bottom],
                                                                            ['right', null, 'ew-resize', c.right, c.top, c.right, c.bottom],
                                                                            [null, 'top', 'ns-resize', c.left, c.top, c.right, c.top],
                                                                            [null, 'bottom', 'ns-resize', c.left, c.bottom, c.right, c.bottom],
                                                                        ] as const
                                                                    ).map(([ex, ey, cursor, x1, y1, x2, y2]) => (
                                                                        <line
                                                                            key={`${ex}-${ey}`}
                                                                            x1={`${x1 * 100}%`}
                                                                            y1={`${y1 * 100}%`}
                                                                            x2={`${x2 * 100}%`}
                                                                            y2={`${y2 * 100}%`}
                                                                            stroke="transparent"
                                                                            strokeWidth={8}
                                                                            style={{ cursor, pointerEvents: 'stroke' }}
                                                                            onMouseDown={(e) => startResizePcdBox(e, box, ex, ey)}
                                                                        />
                                                                    ))}
                                                                    {(
                                                                        [
                                                                            ['left', 'top', 'nwse-resize'],
                                                                            ['right', 'top', 'nesw-resize'],
                                                                            ['left', 'bottom', 'nesw-resize'],
                                                                            ['right', 'bottom', 'nwse-resize'],
                                                                        ] as const
                                                                    ).map(([gx, gy, cursor]) => (
                                                                        <PcdHandleCircle
                                                                            key={`${gx}-${gy}`}
                                                                            cx={`${c[gx] * 100}%`}
                                                                            cy={`${c[gy] * 100}%`}
                                                                            r={3.5}
                                                                            style={{ cursor }}
                                                                            onMouseDown={(e) => startResizePcdBox(e, box, gx, gy)}
                                                                        />
                                                                    ))}
                                                                </>
                                                            )}
                                                        </g>
                                                    );
                                                })}
                                                {pcdDrag?.type === 'draw' && (
                                                    <rect
                                                        x={`${Math.min(pcdDrag.startX, pcdDrag.curX) * 100}%`}
                                                        y={`${Math.min(pcdDrag.startY, pcdDrag.curY) * 100}%`}
                                                        width={`${Math.abs(pcdDrag.curX - pcdDrag.startX) * 100}%`}
                                                        height={`${Math.abs(pcdDrag.curY - pcdDrag.startY) * 100}%`}
                                                        fill="#3b82f622"
                                                        stroke="#3b82f6"
                                                        strokeDasharray="4 3"
                                                    />
                                                )}
                                            </PcdStageSvg>
                                        </PcdStageInner>
                                    </>
                                )}
                            </PcdStage>
                        </PcdLeftColumn>

                        <PcdRightColumn>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '0.9rem' }}>
                                <SectionTitle style={{ margin: 0 }}>{t('annotate.pcd.boxes', { n: pcdBoxes.length })}</SectionTitle>
                                {pcdBoxes.length > 0 && (
                                    <RemoveToolbarButton type="button" onClick={clearAllPcdBoxes} title={t('annotate.pcd.removeAll')}>
                                        <Trash2 size={16} />
                                    </RemoveToolbarButton>
                                )}
                            </div>

                            {pcdBoxes.length > 0 && (
                                <PcdChipRow>
                                    <PcdChip type="button" $active={pcdClassFilter === 'all'} onClick={() => handlePcdClassFilterChange('all')}>
                                        {t('annotate.pcd.showAll')} <b>{pcdBoxes.length}</b>
                                    </PcdChip>
                                    {PCD_CLASSES.filter((c) => pcdBoxes.some((b) => b.classId === c.id)).map((c) => (
                                        <PcdChip
                                            key={c.id}
                                            type="button"
                                            $active={pcdClassFilter === c.id}
                                            $color={c.color}
                                            onClick={() => handlePcdClassFilterChange(String(c.id))}
                                        >
                                            <PcdBoxSwatch $color={c.color} />
                                            {c.name} <b>{pcdBoxes.filter((b) => b.classId === c.id).length}</b>
                                        </PcdChip>
                                    ))}
                                </PcdChipRow>
                            )}

                            {pcdBoxes.length === 0 ? (
                                <PcdEmptyBoxHint>{t('annotate.pcd.emptyHint')}</PcdEmptyBoxHint>
                            ) : pcdVisibleBoxes.length === 0 ? (
                                <PcdEmptyBoxHint>
                                    {t('annotate.pcd.noMatch', {
                                        name: pcdClassById(pcdClassFilter as number).name,
                                    })}
                                </PcdEmptyBoxHint>
                            ) : (
                                <PcdBoxList>
                                    {/* With a box selected, the list shows only that box. */}
                                    {pcdVisibleBoxes
                                        .filter((b) => pcdSelectedBoxId === null || b.id === pcdSelectedBoxId)
                                        .map((box) => (
                                        <PcdBoxRow
                                            key={box.id}
                                            $active={box.id === pcdSelectedBoxId}
                                            onClick={() => setPcdSelectedBoxId(box.id)}
                                        >
                                            <PcdBoxIndex>{pcdBoxes.findIndex((b) => b.id === box.id) + 1}</PcdBoxIndex>
                                            <PcdBoxSwatch $color={pcdClassById(box.classId).color} />
                                            <Select value={String(box.classId)} onValueChange={(v) => updatePcdBoxClass(box.id, Number(v))}>
                                                <SelectTrigger size="sm" style={{ border: 'none', boxShadow: 'none', background: 'transparent', paddingLeft: 0 }}>
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {PCD_CLASSES.map((c) => (
                                                        <SelectItem key={c.id} value={String(c.id)}>
                                                            {c.name}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                            <PcdBoxDelete type="button" onClick={() => deletePcdBox(box.id)} title={t('annotate.pcd.deleteBox')}>
                                                <Trash2 size={14} />
                                            </PcdBoxDelete>
                                        </PcdBoxRow>
                                    ))}
                                </PcdBoxList>
                            )}

                            {pcdSelectedBoxId !== null && pcdVisibleBoxes.some((b) => b.id === pcdSelectedBoxId) && (
                                <EditingBanner>
                                    <span>{t('annotate.pcd.boxes', { n: pcdBoxes.length })}</span>
                                    <button type="button" onClick={() => setPcdSelectedBoxId(null)}>
                                        {t('annotate.pcd.showAllBoxes')}
                                    </button>
                                </EditingBanner>
                            )}

                            <PcdActions>
                                <PrimaryButton
                                    style={{ padding: '0.75rem' }}
                                    onClick={() => void handlePcdSave()}
                                    disabled={pcdIsSaving || pcdIsLoadingDetail}
                                >
                                    {pcdIsSaving ? t('annotate.saving') : `${t('annotate.pcd.save')} (Ctrl+S)`}
                                </PrimaryButton>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                                    <PcdSecondaryButton
                                        onClick={() => void saveAndGoNextPcd()}
                                        disabled={pcdIsSaving || pcdIsLoadingDetail || pcdNextId === null}
                                    >
                                        Save &amp; Next
                                    </PcdSecondaryButton>
                                    <PcdSecondaryButton
                                        onClick={() => void handlePcdVerify()}
                                        disabled={pcdIsSaving || pcdIsLoadingDetail || pcdBoxes.length === 0 || !!pcdDetail?.verifiedAt}
                                    >
                                        {pcdDetail?.verifiedAt
                                            ? 'Verified'
                                            : pcdDetail?.source === 'digitisation'
                                              ? 'Accept & Resume'
                                              : 'Verify'}
                                    </PcdSecondaryButton>
                                </div>
                            </PcdActions>

                            {pcdStatusMsg && (
                                <StatusBanner $type={pcdStatusMsg.type}>
                                    <span>{pcdStatusMsg.text}</span>
                                    <StatusBannerCloseBtn type="button" onClick={() => setPcdStatusMsg(null)} aria-label={t('annotate.closeMessage')}>
                                        <X size={14} />
                                    </StatusBannerCloseBtn>
                                </StatusBanner>
                            )}
                        </PcdRightColumn>
                    </LayoutGrid>
                )}

                {pcdScreen === 'list' && (
                    <GlassCard style={{ overflow: 'hidden' }}>
                        <ListHeaderRow>
                            <SectionTitle style={{ margin: 0 }}>{t('annotate.pcd.images')}</SectionTitle>
                            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                                <Select
                                    value={pcdSourceFilter}
                                    onValueChange={(v) => {
                                        setPcdSourceFilter(v as 'all' | 'upload' | 'digitisation');
                                        setPcdJobFilter('all');
                                        setPcdPageRaw(1);
                                    }}
                                >
                                    <SelectTrigger size="sm" style={{ minWidth: '11rem' }}>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">{t('annotate.pcd.allSources')}</SelectItem>
                                        <SelectItem value="upload">{t('annotate.pcd.sourceUpload')}</SelectItem>
                                        <SelectItem value="digitisation">{t('annotate.pcd.sourceDigitisation')}</SelectItem>
                                    </SelectContent>
                                </Select>
                                {pcdSourceFilter === 'digitisation' && pcdJobOptions.length > 0 && (
                                    <Select
                                        value={pcdJobFilter}
                                        onValueChange={(v) => {
                                            setPcdJobFilter(v);
                                            setPcdPageRaw(1);
                                        }}
                                    >
                                        <SelectTrigger size="sm" style={{ minWidth: '11rem' }}>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">{t('annotate.pcd.allJobs')}</SelectItem>
                                            {pcdJobOptions.map((job) => (
                                                <SelectItem key={job.id} value={job.id}>
                                                    {job.name}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                )}
                                {pcdFolderNames.length > 0 && (
                                    <Select
                                        value={pcdFolderFilter}
                                        onValueChange={(v) => {
                                            setPcdFolderFilter(v);
                                            setPcdPageRaw(1);
                                        }}
                                    >
                                        <SelectTrigger size="sm" style={{ minWidth: '11rem' }}>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">{t('annotate.pcd.allFolders')}</SelectItem>
                                            {pcdFolderNames.map((folder) => (
                                                <SelectItem key={folder} value={folder}>
                                                    {folder}
                                                </SelectItem>
                                            ))}
                                            {pcdImages.some((img) => img.uploadFolder === null) && (
                                                <SelectItem value="__none__">{t('annotate.pcd.noFolder')}</SelectItem>
                                            )}
                                        </SelectContent>
                                    </Select>
                                )}
                                <PrimaryButton
                                    style={{ padding: '0.5rem 1rem', width: 'auto' }}
                                    onClick={() => setPcdShowDrop(true)}
                                >
                                    {t('annotate.pcd.upload')}
                                </PrimaryButton>
                                {pcdImages.length > 0 && (
                                    <DownloadAllLink href="/api/pcd-images/export">
                                        <Download size={14} />
                                        {t('annotate.pcd.downloadYolo')}
                                    </DownloadAllLink>
                                )}
                            </div>
                        </ListHeaderRow>

                        {pcdSelectedIds.size > 0 && (
                            <PcdBulkBar>
                                <span className="count">
                                    <CheckCircle2 size={18} />
                                    {t('annotate.pcd.selected', { n: pcdSelectedIds.size })}
                                </span>
                                <div className="actions">
                                    <PcdBulkClear type="button" onClick={() => setPcdSelectedIds(new Set())}>
                                        {t('annotate.pcd.clear')}
                                    </PcdBulkClear>
                                    <PcdBulkDelete type="button" onClick={() => void handleBulkDeletePcdImages()} disabled={pcdIsBulkActing}>
                                        <Trash2 size={14} />
                                        {t('annotate.pcd.deleteSelected')}
                                    </PcdBulkDelete>
                                </div>
                            </PcdBulkBar>
                        )}

                        {pcdStatusMsg && (
                            <div style={{ padding: '0 1.25rem' }}>
                                <StatusBanner $type={pcdStatusMsg.type}>
                                    <span>{pcdStatusMsg.text}</span>
                                    <StatusBannerCloseBtn type="button" onClick={() => setPcdStatusMsg(null)} aria-label={t('annotate.closeMessage')}>
                                        <X size={14} />
                                    </StatusBannerCloseBtn>
                                </StatusBanner>
                            </div>
                        )}

                        <ListTable>
                            <thead>
                                <tr>
                                    <th style={{ width: '2.5rem' }}>
                                        <input
                                            type="checkbox"
                                            checked={pcdAllOnPageSelected}
                                            onChange={togglePcdSelectAllOnPage}
                                            aria-label={t('annotate.pcd.selectAllAria')}
                                        />
                                    </th>
                                    <th>{t('annotate.pcd.colImage')}</th>
                                    <th>{t('annotate.pcd.dimensions')}</th>
                                    <th>{t('annotate.pcd.colBoxes')}</th>
                                    <th>{t('annotate.pcd.split')}</th>
                                    <th>{t('annotate.pcd.folder')}</th>
                                    <th>{t('annotate.pcd.uploaded')}</th>
                                    <th>{t('annotate.actions')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {pcdPagedImages.length === 0 ? (
                                    <tr>
                                        <td colSpan={8} style={{ textAlign: 'center', padding: '2rem' }}>
                                            {pcdImages.length === 0
                                                ? t('annotate.pcd.noImages')
                                                : t('annotate.pcd.noImagesFolder')}
                                        </td>
                                    </tr>
                                ) : (
                                    pcdPagedImages.map((item) => (
                                        <tr key={item.id}>
                                            <td>
                                                <input
                                                    type="checkbox"
                                                    checked={pcdSelectedIds.has(item.id)}
                                                    onChange={() => togglePcdSelection(item.id)}
                                                    aria-label={t('annotate.pcd.selectAria', { name: item.originalFilename })}
                                                />
                                            </td>
                                            <td style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                                {item.thumbnailUrl && <PcdThumb src={item.thumbnailUrl} alt={item.originalFilename} />}
                                                {item.originalFilename}
                                            </td>
                                            <td>{item.width}×{item.height}</td>
                                            <td>
                                              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: '1.25rem', rowGap: '0.35rem' }}>
                                                <PcdStatusBadge $done={item.annotationCount > 0}>
                                                    {item.annotationCount > 0 ? <CheckCircle2 size={14} /> : <Circle size={14} />}
                                                    {item.annotationCount > 0 ? item.annotationCount : 'None'}
                                                </PcdStatusBadge>
                                                <PcdStatusBadge $done={!!item.verifiedAt}>
                                                    {item.verifiedAt ? <CheckCircle2 size={14} /> : <Circle size={14} />}
                                                    {item.verifiedAt
                                                        ? 'Verified'
                                                        : item.source === 'digitisation'
                                                          ? 'Awaiting resume'
                                                          : 'Unverified'}
                                                </PcdStatusBadge>
                                              </div>
                                            </td>
                                            <td style={{ textTransform: 'capitalize' }}>{item.split ?? '—'}</td>
                                            <td>{item.uploadFolder ?? '—'}</td>
                                            <td>{item.createdAt ?? '—'}</td>
                                            <td>
                                                <PcdRowActions>
                                                    <PcdAnnotateButton
                                                        type="button"
                                                        title={t('annotate.pcd.annotate')}
                                                        onClick={() => void openPcdImage(item.id)}
                                                    >
                                                        <Pencil size={14} />
                                                        {t('annotate.pcd.annotate')}
                                                    </PcdAnnotateButton>
                                                    <PcdDeleteButton type="button" title={t('annotate.delete')} aria-label={t('annotate.delete')} onClick={() => void handlePcdDeleteImage(item.id)}>
                                                        <Trash2 size={16} />
                                                    </PcdDeleteButton>
                                                </PcdRowActions>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </ListTable>

                        <Pagination
                            page={pcdPage}
                            totalPages={pcdTotalPages}
                            onChange={setPcdPageRaw}
                            style={{ margin: '1.25rem 0' }}
                        />
                    </GlassCard>
                )}
                </>
                )}

                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
