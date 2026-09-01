import { router, usePage } from '@inertiajs/react';
import {
    ArrowLeft,
    Download,
    FilePlus2,
    FileText,
    FolderOpen,
    ImagePlus,
    List,
    Pencil,
    Trash2,
    X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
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

type CanonicalFieldKey =
    | 'species'
    | 'genus'
    | 'family'
    | 'country'
    | 'region'
    | 'locality'
    | 'elevation'
    | 'coordinates'
    | 'institution'
    | 'collector'
    | 'collection_date';

const FIELD_ORDER: CanonicalFieldKey[] = [
    'species',
    'genus',
    'family',
    'country',
    'region',
    'locality',
    'elevation',
    'coordinates',
    'institution',
    'collector',
    'collection_date',
];

const FIELD_LABELS: Record<CanonicalFieldKey, string> = {
    species: 'Species',
    genus: 'Genus',
    family: 'Family',
    country: 'Country',
    region: 'Region',
    locality: 'Locality',
    elevation: 'Elevation',
    coordinates: 'Coordinates',
    institution: 'Institution',
    collector: 'Collector',
    collection_date: 'Collection Date',
};

const emptyFields = (): Record<CanonicalFieldKey, string> =>
    FIELD_ORDER.reduce(
        (acc, key) => {
            acc[key] = '';
            return acc;
        },
        {} as Record<CanonicalFieldKey, string>,
    );

// Matches the digitisation_pipeline OCR output layout: one folder per
// specimen containing raw_ocr.txt (the text fed to the VLM), concat.jpg
// (the concatenated region crops the VLM actually saw), and optionally
// other pipeline artifacts (qwen_output.txt, metrics.json, ...) we ignore.
const RAW_OCR_FILENAME = 'raw_ocr.txt';
const CONCAT_FILENAME = 'concat.jpg';
const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png'];

type BatchEntry = {
    path: string;
    rawOcrFile: File;
    concatFile: File | null;
    originalFile: File | null;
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
            files.find((file) => file.name.toLowerCase() === CONCAT_FILENAME) ??
            null;
        const originalFile =
            files.find(
                (file) =>
                    file !== concatFile &&
                    IMAGE_EXTENSIONS.some((ext) =>
                        file.name.toLowerCase().endsWith(ext),
                    ),
            ) ?? null;

        entries.push({ path: folderPath, rawOcrFile, concatFile, originalFile });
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

type AnnotationDetail = {
    id: number;
    sourceFilename: string | null;
    title: string | null;
    rawOcrText: string;
    editedDetails: Record<string, string>;
    originalImageUrl: string | null;
    concatImageUrl: string | null;
};

type PageProps = {
    annotations?: AnnotationListItem[];
};

function resolveCsrfToken(): string {
    const metaToken = document
        .querySelector('meta[name="csrf-token"]')
        ?.getAttribute('content')
        ?.trim();
    if (metaToken) return metaToken;

    const xsrfCookie = document.cookie
        .split('; ')
        .find((cookie) => cookie.startsWith('XSRF-TOKEN='))
        ?.split('=')
        .slice(1)
        .join('=');
    return xsrfCookie ? decodeURIComponent(xsrfCookie) : '';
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
    padding: 0.9rem;
    border-radius: 0.9rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    background: ${(p) => p.theme.background};
    color: ${(p) => p.theme.text};
    font-family: 'Consolas', 'Courier New', monospace;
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
    padding: 1.25rem 1.25rem 0;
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

export default function AdminAnnotate() {
    const page = usePage<PageProps>();
    const annotations = page.props.annotations ?? [];

    const [screen, setScreen] = useState<'landing' | 'editor' | 'list'>(
        'landing',
    );
    const [mode, setMode] = useState<'single' | 'batch'>('single');
    const [batchEntries, setBatchEntries] = useState<BatchEntry[]>([]);
    const [selectedBatchPath, setSelectedBatchPath] = useState<string | null>(
        null,
    );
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

    useEffect(() => {
        setZoomScale(1);
        setPosition({ x: 0, y: 0 });
    }, [activeImageVersion, selectedId, selectedBatchPath]);

    const resetForm = () => {
        setSelectedId(null);
        setSelectedBatchPath(null);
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
            setSelectedBatchPath(null);
            setBatchFolderMessage(
                'No files were returned by the browser for that folder — the selection may have been cancelled, or the folder may be empty.',
            );
            if (folderInputRef.current) folderInputRef.current.value = '';
            return;
        }

        const entries = parseBatchFolder(fileList);
        setBatchEntries(entries);
        setSelectedBatchPath(null);
        setBatchFolderMessage(
            entries.length === 0
                ? `Scanned ${fileList.length} file(s), but none of the subfolders contained a ${RAW_OCR_FILENAME} file.`
                : null,
        );
        if (folderInputRef.current) folderInputRef.current.value = '';
    };

    const loadAnnotation = async (id: number) => {
        setIsLoadingDetail(true);
        setStatusMsg(null);
        try {
            const response = await fetch(`/api/admin/annotations/${id}`, {
                headers: { Accept: 'application/json' },
                credentials: 'same-origin',
            });
            if (!response.ok) {
                throw new Error('Failed to load annotation.');
            }
            const detail = (await response.json()) as AnnotationDetail;

            setSelectedId(detail.id);
            setSourceFilename(detail.sourceFilename ?? '');
            setTitle(detail.title ?? '');
            setRawText(detail.rawOcrText);
            setFields(() => {
                const next = emptyFields();
                FIELD_ORDER.forEach((key) => {
                    next[key] = detail.editedDetails[key] ?? '';
                });
                return next;
            });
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
        } catch (error) {
            setStatusMsg({
                type: 'error',
                text:
                    error instanceof Error
                        ? error.message
                        : 'Failed to load annotation.',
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

    const selectBatchEntry = async (entry: BatchEntry) => {
        setSelectedBatchPath(entry.path);

        const existing = annotations.find((a) => a.sourceFilename === entry.path);
        if (existing) {
            await loadAnnotation(existing.id);
            return;
        }

        resetForm();
        setSelectedBatchPath(entry.path);
        setSourceFilename(entry.path);

        const reader = new FileReader();
        reader.onload = () => {
            setRawText(typeof reader.result === 'string' ? reader.result : '');
        };
        reader.readAsText(entry.rawOcrFile);

        if (entry.concatFile) {
            setConcatImageFile(entry.concatFile);
            setConcatImagePreview(URL.createObjectURL(entry.concatFile));
        }
        if (entry.originalFile) {
            setOriginalImageFile(entry.originalFile);
            setOriginalImagePreview(URL.createObjectURL(entry.originalFile));
        }
        setActiveImageVersion(
            pickDefaultVersion(entry.originalFile !== null, entry.concatFile !== null),
        );
    };

    const handleSave = async () => {
        if (!rawText.trim()) {
            setStatusMsg({
                type: 'error',
                text: 'Raw OCR text is required.',
            });
            return;
        }

        setIsSaving(true);
        setStatusMsg(null);

        const formData = new FormData();
        formData.append('raw_ocr_text', rawText);
        formData.append('source_filename', sourceFilename);
        formData.append('title', title);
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

        const csrfToken = resolveCsrfToken();
        const url =
            selectedId !== null
                ? `/api/admin/annotations/${selectedId}`
                : '/api/admin/annotations';
        if (selectedId !== null) {
            formData.append('_method', 'PUT');
        }

        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': csrfToken,
                },
                credentials: 'same-origin',
                body: formData,
            });

            const payload = await response.json().catch(() => ({}));

            if (!response.ok) {
                throw new Error(payload.message || 'Failed to save annotation.');
            }

            resetForm();
            setStatusMsg({
                type: 'success',
                text: payload.message || 'Annotation saved.',
            });
            router.reload({ only: ['annotations'] });
        } catch (error) {
            setStatusMsg({
                type: 'error',
                text:
                    error instanceof Error
                        ? error.message
                        : 'Failed to save annotation.',
            });
        } finally {
            setIsSaving(false);
        }
    };

    const handleDelete = async (id: number) => {
        if (!window.confirm('Delete this annotation? This cannot be undone.')) {
            return;
        }

        try {
            const response = await fetch(`/api/admin/annotations/${id}`, {
                method: 'DELETE',
                headers: {
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': resolveCsrfToken(),
                },
                credentials: 'same-origin',
            });

            if (!response.ok) {
                throw new Error('Failed to delete annotation.');
            }

            if (selectedId === id) resetForm();
            router.reload({ only: ['annotations'] });
        } catch (error) {
            setStatusMsg({
                type: 'error',
                text:
                    error instanceof Error
                        ? error.message
                        : 'Failed to delete annotation.',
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

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent $gap="2rem" $overflowY="auto">
                <Header>
                    <h1>Manual OCR Annotation</h1>
                    <p>Hand-label raw OCR text for training data</p>
                </Header>

                {screen !== 'landing' && (
                    <BackButton type="button" onClick={() => setScreen('landing')}>
                        <ArrowLeft size={16} />
                        Back to menu
                    </BackButton>
                )}

                {screen === 'landing' && (
                    <MenuGrid>
                        <MenuCard type="button" onClick={startNewAnnotation}>
                            <MenuIcon>
                                <FilePlus2 size={22} />
                            </MenuIcon>
                            <MenuTitle>Start Annotation</MenuTitle>
                            <MenuDescription>
                                Paste raw OCR text or import a batch folder,
                                then hand-label the structured fields.
                            </MenuDescription>
                        </MenuCard>

                        <MenuCard
                            type="button"
                            onClick={() => setScreen('list')}
                        >
                            <MenuIcon>
                                <List size={22} />
                            </MenuIcon>
                            <MenuTitle>View All Annotations</MenuTitle>
                            <MenuDescription>
                                Browse, edit, or delete previously saved
                                annotations.
                            </MenuDescription>
                            <MenuCount>
                                {annotations.length} saved
                            </MenuCount>
                        </MenuCard>
                    </MenuGrid>
                )}

                {screen === 'editor' && (
                <>
                <ModeToggleRow>
                    <ModeButton
                        type="button"
                        $active={mode === 'single'}
                        onClick={() => setMode('single')}
                    >
                        Paste / Upload Single
                    </ModeButton>
                    <ModeButton
                        type="button"
                        $active={mode === 'batch'}
                        onClick={() => setMode('batch')}
                    >
                        Import Batch Folder
                    </ModeButton>
                </ModeToggleRow>

                {mode === 'batch' && (
                    <BatchPanel>
                        <BatchHeaderRow>
                            <SectionTitle style={{ margin: 0 }}>
                                Batch Folder ({batchEntries.length} found)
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
                                Choose Folder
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
                                {batchFolderMessage}
                            </StatusBanner>
                        )}

                        {batchEntries.length > 0 && (
                            <EntryList>
                                {batchEntries.map((entry) => {
                                    const saved = annotations.some(
                                        (a) => a.sourceFilename === entry.path,
                                    );
                                    return (
                                        <EntryRow
                                            key={entry.path}
                                            type="button"
                                            $active={selectedBatchPath === entry.path}
                                            onClick={() => void selectBatchEntry(entry)}
                                            title={entry.path}
                                        >
                                            <span className="path">{entry.path}</span>
                                            <EntryBadge $saved={saved}>
                                                {saved ? 'Saved' : 'New'}
                                            </EntryBadge>
                                        </EntryRow>
                                    );
                                })}
                            </EntryList>
                        )}
                    </BatchPanel>
                )}

                {selectedId !== null && (
                    <EditingBanner>
                        <span>
                            Editing annotation #{selectedId}
                            {sourceFilename ? ` — ${sourceFilename}` : ''}
                        </span>
                        <button type="button" onClick={resetForm}>
                            Start New Annotation
                        </button>
                    </EditingBanner>
                )}

                <LayoutGrid>
                    <LeftColumn>
                        <SectionTitle>Specimen Image</SectionTitle>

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
                                            title="Zoom In"
                                            disabled={zoomScale >= 3}
                                        >
                                            +
                                        </ZoomButton>
                                        <ZoomButton
                                            onClick={handleZoomOut}
                                            title="Zoom Out"
                                            disabled={zoomScale <= 1}
                                        >
                                            −
                                        </ZoomButton>
                                        <ResetZoomButton
                                            onClick={() => {
                                                setZoomScale(1);
                                                setPosition({ x: 0, y: 0 });
                                            }}
                                            title="Reset Zoom"
                                            disabled={
                                                zoomScale === 1 &&
                                                position.x === 0 &&
                                                position.y === 0
                                            }
                                        >
                                            RESET
                                        </ResetZoomButton>
                                    </ZoomControls>

                                    <StageImage
                                        src={activePreview}
                                        alt={`${activeImageVersion} specimen`}
                                        $scale={zoomScale}
                                        $x={position.x}
                                        $y={position.y}
                                        $isDragging={isDragging}
                                        draggable={false}
                                    />
                                </>
                            ) : (
                                <PlaceholderLabel>
                                    No {activeImageVersion} image
                                </PlaceholderLabel>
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
                                            ? 'Replace image'
                                            : 'Attach image'
                                    }
                                >
                                    <ImagePlus size={16} />
                                </ToolbarButton>
                                {activePreview && (
                                    <RemoveToolbarButton
                                        type="button"
                                        onClick={handleRemoveActiveImage}
                                        title="Remove image"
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
                                    Original{originalImagePreview ? '' : ' (empty)'}
                                </VersionPill>
                                <VersionPill
                                    type="button"
                                    $active={activeImageVersion === 'concat'}
                                    onClick={() => setActiveImageVersion('concat')}
                                >
                                    Concat{concatImagePreview ? '' : ' (empty)'}
                                </VersionPill>
                            </VersionToggleRow>
                        </ImageStage>
                    </LeftColumn>

                    <RightColumn>
                        <SectionTitle>Title / Label</SectionTitle>
                        <FieldInput
                            type="text"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder="Relabel or tag this entry, e.g. species + collector"
                            style={{ marginBottom: '1.25rem' }}
                        />

                        <SectionTitle>Raw OCR Text</SectionTitle>

                        <RawTextArea
                            value={rawText}
                            onChange={(e) => setRawText(e.target.value)}
                            placeholder="Paste raw OCR text here, or pick an entry from a batch folder…"
                            disabled={isLoadingDetail}
                            style={{ marginBottom: '1.5rem' }}
                        />

                        <SectionTitle>Structured Fields</SectionTitle>

                        <FieldGrid>
                            {FIELD_ORDER.map((key) => (
                                <div key={key}>
                                    <FieldLabel htmlFor={`field-${key}`}>
                                        {FIELD_LABELS[key]}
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

                        <PrimaryButton
                            onClick={handleSave}
                            disabled={isSaving || isLoadingDetail}
                        >
                            {isSaving
                                ? 'Saving…'
                                : selectedId !== null
                                  ? 'Update Annotation'
                                  : 'Save Annotation'}
                        </PrimaryButton>

                        {statusMsg && (
                            <StatusBanner $type={statusMsg.type}>
                                {statusMsg.text}
                            </StatusBanner>
                        )}
                    </RightColumn>
                </LayoutGrid>
                </>
                )}

                {screen === 'list' && (
                <GlassCard style={{ overflow: 'hidden' }}>
                    <ListHeaderRow>
                        <SectionTitle style={{ margin: 0 }}>
                            Saved Annotations
                        </SectionTitle>
                        {annotations.length > 0 && (
                            <DownloadAllLink href="/api/admin/annotations/export">
                                <Download size={14} />
                                Download All
                            </DownloadAllLink>
                        )}
                    </ListHeaderRow>

                    <ListTable>
                        <thead>
                            <tr>
                                <th>Entry</th>
                                <th>Annotator</th>
                                <th>Images</th>
                                <th>Created</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {annotations.length === 0 ? (
                                <tr>
                                    <td colSpan={5} style={{ textAlign: 'center', padding: '2rem' }}>
                                        No annotations saved yet.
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
                                                    'Pasted text'}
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
                                                item.hasOriginalImage && 'Original',
                                                item.hasConcatImage && 'Concat',
                                            ]
                                                .filter(Boolean)
                                                .join(', ') || '—'}
                                        </td>
                                        <td>{item.createdAt ?? '—'}</td>
                                        <td>
                                            <RowActions>
                                                <a
                                                    href={`/api/admin/annotations/${item.id}/export`}
                                                    title="Download JSON"
                                                >
                                                    <Download size={16} />
                                                </a>
                                                <button
                                                    type="button"
                                                    title="Edit"
                                                    onClick={() =>
                                                        void editAnnotationFromList(item.id)
                                                    }
                                                >
                                                    <Pencil size={16} />
                                                </button>
                                                <button
                                                    type="button"
                                                    title="Delete"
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

                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
