import { router, usePage } from '@inertiajs/react';
import { ChevronDown, Minus, Plus, Scan } from 'lucide-react';
import QRCode from 'qrcode';
import React, { useEffect, useRef, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { useImagePanZoom } from '@/hooks/use-image-pan-zoom';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { UploadIconBadge } from '@/components/upload-icon-badge';
import { WorkflowStepper } from '@/components/workflow-stepper';
import { formatDisplayDateTime } from '@/lib/formatDisplayDateTime';
import { buildMainWorkflowProgress } from '@/lib/workflow-progress';
import { resolveXsrfCookie } from '@/lib/csrf';
import { useTranslation } from '@/lib/i18n';
import {
    ACCEPT,
    MAX_FILE_MB,
    filesFromDrop,
    filterImages,
} from '@/lib/imageFiles';
import {
    PageContainer,
    MainContent,
    GlassCard as SharedGlassCard,
    PageHeader as Header,
    ResetZoomButton,
    ZoomButton,
    typography,
} from '@/styles/shared';

const pulse = keyframes`
  0% { opacity: 1; }
  50% { opacity: 0.5; }
  100% { opacity: 1; }
`;

const HeaderRow = styled.div`
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1.5rem;

    @media (max-width: 900px) {
        flex-direction: column;
        align-items: stretch;
    }
`;

const PipelinePanel = styled.section`
    background: ${(props) => props.theme.cardBg};
    border-radius: 0.85rem;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
    padding: 0.6rem;
    min-width: 22rem;
`;

const PipelineTrigger = styled.button`
    flex-shrink: 0;
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.25rem;
    padding: 0.4rem 0.8rem;
    border-radius: 999px;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    background: ${(props) => props.theme.cardBg};
    color: ${(props) => props.theme.text};
    font-size: ${typography.sizes.small};
    font-weight: 700;
    cursor: pointer;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    transition: border-color 0.15s ease;

    &:hover {
        border-color: ${(props) => props.theme.mutedText}70;
    }

    svg {
        transition: transform 0.2s ease;
        color: ${(props) => props.theme.mutedText};
    }

    &[data-state='open'] svg {
        transform: rotate(180deg);
    }
`;

const PipelineDot = styled.span<{ $allOn: boolean }>`
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    background: ${(props) => (props.$allOn ? '#16a34a' : '#d97706')};
`;

const PipelineBox = styled.div`
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1px;
    background: ${(props) => props.theme.mutedText}20;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    border-radius: 0.65rem;
    overflow: hidden;
`;

const PipelineRow = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    padding: 0.55rem 0.9rem;
    background: ${(props) => props.theme.background};

    label {
        font-size: ${typography.sizes.small};
        font-weight: 800;
        color: ${(props) => props.theme.mutedText};
        text-transform: uppercase;
        letter-spacing: 0.06em;
        white-space: nowrap;
    }
`;

const PipelineRowHead = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
`;

const PipelineValue = styled.span<{ $enabled: boolean }>`
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    text-align: right;
    color: ${(props) => (props.$enabled ? '#16a34a' : props.theme.mutedText)};
`;

const PipelineMeta = styled.span`
    font-size: ${typography.sizes.small};
    color: ${(props) => props.theme.mutedText};
`;

const LayoutGrid = styled.div`
    display: flex;
    gap: 3rem;
    flex: 1;
    min-height: 0;
    width: 100%;
    padding-bottom: 2rem;
`;

const GlassCard = styled(SharedGlassCard)`
    display: flex;
    flex-direction: column;
`;

const LeftColumn = styled(GlassCard)`
    flex: 1;
    padding: 1rem;
`;

const RightColumn = styled(GlassCard)`
    flex: 1.2;
    padding: 1.5rem;
`;

const PhoneUploadButton = styled.button`
    margin-bottom: 1rem;
    padding: 0.6rem 1rem;
    border-radius: 0.75rem;
    border: 1px solid ${(props) => props.theme.mutedText};
    background: transparent;
    color: ${(props) => props.theme.text};
    font-weight: 600;
    font-size: 0.85rem;
    cursor: pointer;
    width: 100%;

    &:hover {
        border-color: ${(props) => props.theme.accent};
    }

    &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }
`;

const QrImage = styled.img`
    display: block;
    margin: 0 auto;
    width: 220px;
    height: 220px;
    border-radius: 0.75rem;
    background: #fff;
    padding: 0.75rem;
`;

const ScanLinkText = styled.p`
    font-size: 0.75rem;
    word-break: break-all;
    text-align: center;
    color: ${(props) => props.theme.mutedText};
`;

const SectionTitle = styled.h2`
    font-size: ${typography.sizes.small};
    font-weight: 800;
    color: ${(props) => props.theme.mutedText};
    text-transform: uppercase;
    letter-spacing: 0.05em;
`;

const DropzoneLabel = styled.label`
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    border: 2px dashed ${(props) => props.theme.mutedText};
    border-radius: 1.5rem;
    background: ${(props) => props.theme.cardBg};
    cursor: pointer;
    transition: all 0.2s ease;
    margin-bottom: 1.5rem;

    &:hover {
        background: ${(props) => props.theme.background};
        border-color: ${(props) => props.theme.accent};
    }

    span.text {
        margin-top: 1rem;
        color: ${(props) => props.theme.mutedText};
        font-size: ${typography.sizes.small};
        font-weight: 600;
    }
`;

const ThumbnailRow = styled.div`
    display: flex;
    gap: 1rem;
    margin: 1rem 0 1.5rem 0;
    flex-wrap: wrap;
    max-height: 16rem; /* big folder batches scroll instead of pushing the page down */
    overflow-y: auto;
`;

const ThumbBox = styled.div<{ $isActive: boolean }>`
    width: 3.5rem;
    height: 3.5rem;
    background: ${(props) => props.theme.background};
    border-radius: 0.75rem;
    border: 2px solid
        ${(props) => (props.$isActive ? props.theme.accent : 'transparent')};
    cursor: pointer;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all 0.2s;

    &:hover {
        border-color: ${(props) =>
            props.$isActive ? props.theme.accent : props.theme.mutedText};
    }

    img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }
`;

const ThumbImage = styled.img<{ $rotation: number }>`
    width: ${({ $rotation }) => ($rotation % 180 === 0 ? '100%' : '82%')};
    height: ${({ $rotation }) => ($rotation % 180 === 0 ? '100%' : '82%')};
    object-fit: cover;
    transform: ${({ $rotation }) => `rotate(${$rotation}deg)`};
    transform-origin: center;
`;

const PreviewContainer = styled.div`
    flex: 1;
    height: 580px;
    position: relative;
    background: ${(props) => props.theme.background};
    border-radius: 1rem;
    border: 1px solid
        ${(props) =>
            props.theme.background === '#f3f4f6' ? '#f3f4f6' : '#374151'};
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    margin-bottom: 1.5rem;
    container-type: size;
`;

const PreviewImage = styled.img<{
    $rotation: number;
    $scale: number;
    $x: number;
    $y: number;
    $isDragging: boolean;
}>`
    height: ${({ $rotation }) => ($rotation % 180 === 0 ? '100%' : '84cqw')};
    width: ${({ $rotation }) => ($rotation % 180 === 0 ? '100%' : '84cqh')};
    object-fit: contain;
    transform: ${({ $rotation, $scale, $x, $y }) =>
        `translate(${$x}px, ${$y}px) rotate(${$rotation}deg) scale(${$scale})`};
    transform-origin: center;
    transition: ${({ $isDragging }) =>
        $isDragging ? 'none' : 'transform 0.2s ease-out'};
    cursor: ${({ $scale }) => ($scale > 1 ? 'grab' : 'default')};

    &:active {
        cursor: ${({ $scale }) => ($scale > 1 ? 'grabbing' : 'default')};
    }
`;

const EmptyPreviewText = styled.span`
    font-size: ${typography.sizes.large};
    font-weight: 900;
    color: ${(props) => props.theme.mutedText}30;
    text-transform: uppercase;
`;

const ImageLabel = styled.div`
    position: absolute;
    bottom: 1rem;
    left: 1rem;
    background: ${(props) => props.theme.cardBg};
    padding: 0.4rem 0.8rem;
    border-radius: 4px;
    border: 1px solid ${(props) => props.theme.mutedText}40;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    color: ${(props) => props.theme.text};
    text-transform: uppercase;
`;

const ValidationBadge = styled.div`
    position: absolute;
    bottom: 1rem;
    right: 1rem;
    background: ${(props) => props.theme.cardBg};
    padding: 1rem;
    border-radius: 0.75rem;
    border: 1px solid ${(props) => props.theme.mutedText}40;
    box-shadow: 0 10px 15px rgba(0, 0, 0, 0.1);
    min-width: 150px;
`;

const ValidationTitle = styled.div`
    font-size: ${typography.sizes.small};
    font-weight: 800;
    color: ${(props) => props.theme.mutedText};
    text-transform: uppercase;
    margin-bottom: 0.5rem;
    border-bottom: 1px solid ${(props) => props.theme.mutedText}20;
    padding-bottom: 0.2rem;
`;

const StatusText = styled.div<{ $tone: 'neutral' | 'success' | 'danger' }>`
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    color: ${(props) => props.theme.text};

    .dot {
        width: 8px;
        height: 8px;
        background: ${(props) =>
            props.$tone === 'success'
                ? '#10b981'
                : props.$tone === 'danger'
                  ? '#ef4444'
                  : props.theme.mutedText};
        border-radius: 50%;
        animation: ${pulse} 2s infinite;
    }

    .highlight {
        color: ${(props) =>
            props.$tone === 'success'
                ? '#059669'
                : props.$tone === 'danger'
                  ? '#dc2626'
                  : props.theme.mutedText};
        margin-left: auto;
    }
`;

const OrientationText = styled.div`
    margin-top: 0.45rem;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    text-transform: uppercase;
    color: ${(props) => props.theme.mutedText};
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;

    .value {
        color: #065f46;
        font-weight: 800;
    }
`;

const NextButton = styled.button`
    width: 100%;
    background: ${(props) => props.theme.secondaryGreen};
    color: white;
    padding: 1.1rem;
    border-radius: 0.75rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.15em;
    font-size: ${typography.sizes.small};
    border: none;
    cursor: pointer;
    transition: background 0.2s;

    &:hover:not(:disabled) {
        background: ${(props) => props.theme.accent};
    }

    &:disabled {
        opacity: 0.55;
        cursor: not-allowed;
    }
`;

const RunNameInput = styled.input`
    width: 100%;
    padding: 0.65rem 0.9rem;
    border-radius: 0.6rem;
    border: 1.5px solid ${(props) => props.theme.mutedText}40;
    font-size: ${typography.sizes.small};
    font-weight: 600;
    color: ${(props) => props.theme.text};
    outline: none;
    margin-bottom: 0.75rem;
    box-sizing: border-box;

    &::placeholder {
        color: ${(props) => props.theme.mutedText};
    }
    &:focus {
        border-color: ${(props) => props.theme.accent};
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
    max-width: 100%;
    box-sizing: border-box;
    overflow-wrap: break-word;
    word-break: break-word;
    max-height: 6rem;
    overflow-y: auto;
`;

const DeleteButton = styled.button`
    position: absolute;
    top: 0.75rem;
    right: 0.75rem;
    width: 2rem;
    height: 2rem;
    background: ${(props) => props.theme.cardBg};
    color: ${(props) => props.theme.text};
    border: 1px solid ${(props) => props.theme.mutedText}40;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: ${typography.sizes.large};
    line-height: 1;
    cursor: pointer;
    z-index: 10;
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
    transition:
        background 0.2s,
        color 0.2s,
        border-color 0.2s;

    &:hover {
        background: #fee2e2;
        color: #991b1b;
        border-color: #fecaca;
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

const ForceAcceptButton = styled.button`
    margin-top: 0.5rem;
    width: 100%;
    padding: 0.4rem 0.5rem;
    background: #fef3c7;
    color: #92400e;
    border: 1px solid #fcd34d;
    border-radius: 0.4rem;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    cursor: pointer;

    &:hover {
        background: #fde68a;
        border-color: #f59e0b;
    }
`;

const OverrideBadge = styled.div`
    margin-top: 0.35rem;
    padding: 0.3rem 0.5rem;
    background: #fef3c7;
    color: #92400e;
    border: 1px solid #fcd34d;
    border-radius: 0.4rem;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
    text-align: center;
`;

export default function Digitisation() {
    const { t } = useTranslation();

    type PipelineSettingsProps = {
        iqc_enabled?: boolean;
        cc_enabled?: boolean;
        ocr_enabled?: boolean;
        herbascan_enabled?: boolean;
    };

    type PageProps = {
        pipelineSettings?: PipelineSettingsProps;
        auth?: { user?: { id: number; name?: string } | null };
    };

    type SlotIqcState = 'idle' | 'queued' | 'running' | 'accepted' | 'rejected';

    type JobImageResult = {
        image_id?: number | null;
        original_filename?: string | null;
        iqc_status?: string | null;
        iqc_decision?: string | null;
        iqc_reasons?: Array<{
            code?: string | null;
            message?: string | null;
        }> | null;
        exif_orientation?: number | null;
        normalized_rotation?: number | null;
        manual_rotation?: number | null;
        user_override_decision?: string | null;
        effective_rotation?: number | null;
    };

    type JobStatusPayload = {
        status?: string | null;
        herbascan_status?: string | null;
        iqc_status?: string | null;
        ocr_status?: string | null;
        ocr_progress_step?: string | null;
        progress_step?: string | null;
        herbascan_progress_step?: string | null;
        error_message?: string | null;
        images?: JobImageResult[];
    };

    const page = usePage<PageProps>();
    const iqcEnabled = page.props.pipelineSettings?.iqc_enabled ?? true;
    const pipelineStages: Array<{
        key: keyof PipelineSettingsProps;
        label: string;
    }> = [
        { key: 'iqc_enabled', label: t('digitisation.pipeline.iqc') },
        { key: 'cc_enabled', label: t('digitisation.pipeline.cc') },
        { key: 'ocr_enabled', label: t('digitisation.pipeline.ocr') },
        {
            key: 'herbascan_enabled',
            label: t('digitisation.pipeline.herbascan'),
        },
    ];
    const pipelineEnabledCount = pipelineStages.filter(
        ({ key }) => page.props.pipelineSettings?.[key] ?? true,
    ).length;

    const [images, setImages] = useState<(string | null)[]>([null]);
    const [files, setFiles] = useState<(File | null)[]>([null]);
    const [activeIndex, setActiveIndex] = useState(0);
    const [runName, setRunName] = useState('');
    const [statusMsg, setStatusMsg] = useState<{
        type: 'success' | 'error';
        text: string;
    } | null>(null);
    const [slotStates, setSlotStates] = useState<Record<number, SlotIqcState>>(
        {},
    );

    const [phoneUploadOpen, setPhoneUploadOpen] = useState(false);
    const [phoneUploadLoading, setPhoneUploadLoading] = useState(false);
    const [phoneUploadError, setPhoneUploadError] = useState<string | null>(
        null,
    );
    const [scanUrl, setScanUrl] = useState<string | null>(null);
    const [scanQrImage, setScanQrImage] = useState<string | null>(null);
    const [scanStatus, setScanStatus] = useState<{
        connected: boolean;
        photoCount: number;
        thumbnail: string | null;
    }>({ connected: false, photoCount: 0, thumbnail: null });

    const currentUser = page.props.auth?.user ?? null;

    // Live connect/photo-taken pings from the phone, pushed over the same
    // Reverb/Echo channel pattern job status updates already use.
    useEffect(() => {
        if (!phoneUploadOpen) return;
        if (!window.Echo) {
            console.error(
                'mobile-scan: window.Echo is not initialized (check VITE_REVERB_APP_KEY / restart npm run dev)',
            );
            return;
        }
        if (!currentUser?.user_id) {
            console.error(
                'mobile-scan: currentUser.user_id is missing',
                currentUser,
            );
            return;
        }
        setScanStatus({ connected: false, photoCount: 0, thumbnail: null });
        const channelName = `mobile-scan.user.${currentUser.user_id}`;
        console.log('mobile-scan: subscribing to', channelName);
        const channel = window.Echo.private(channelName);
        channel.listen(
            'MobileScanStatusUpdated',
            (e: { photo_count?: number; thumbnail?: string | null }) => {
                console.log('mobile-scan: received event', e);
                setScanStatus({
                    connected: true,
                    photoCount: e.photo_count ?? 0,
                    thumbnail: e.thumbnail ?? null,
                });
            },
        );
        channel.error((err: unknown) => {
            console.error('mobile-scan: channel subscription error', err);
        });
        return () => {
            window.Echo?.leave(channelName);
        };
    }, [phoneUploadOpen, currentUser?.user_id]);

    const [captureRequesting, setCaptureRequesting] = useState(false);

    const requestPhoneCapture = async () => {
        setCaptureRequesting(true);
        try {
            const res = await fetch('/api/mobile-scan-link/capture', {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'X-XSRF-TOKEN': resolveXsrfCookie(),
                },
            });
            if (!res.ok) {
                console.error(
                    'requestPhoneCapture failed',
                    res.status,
                    await res.text(),
                );
            }
        } catch (err) {
            console.error('requestPhoneCapture network error', err);
        } finally {
            // Simple debounce against double-clicks; the phone picks the
            // command up on its next ~1s poll, so there's nothing precise
            // to wait on here.
            setTimeout(() => setCaptureRequesting(false), 2000);
        }
    };

    const openPhoneUpload = async () => {
        setPhoneUploadOpen(true);
        setPhoneUploadLoading(true);
        setPhoneUploadError(null);
        setScanUrl(null);
        setScanQrImage(null);

        try {
            const response = await fetch('/api/mobile-scan-link', {
                headers: { Accept: 'application/json' },
            });

            if (!response.ok) {
                throw new Error(
                    response.status === 401
                        ? t('digitisation.msg.phoneLoginRequired')
                        : t('digitisation.msg.phoneLinkFailed'),
                );
            }

            const data = await response.json();
            setScanUrl(data.url);
            setScanQrImage(await QRCode.toDataURL(data.url, { width: 220 }));
        } catch (err) {
            setPhoneUploadError(
                err instanceof Error
                    ? err.message
                    : t('digitisation.msg.somethingWrong'),
            );
        } finally {
            setPhoneUploadLoading(false);
        }
    };
    const [slotFailureStages, setSlotFailureStages] = useState<
        Record<number, FailureStage>
    >({});
    const [slotImageIds, setSlotImageIds] = useState<Record<number, number>>(
        {},
    );
    const [slotManualRotations, setSlotManualRotations] = useState<
        Record<number, number | null>
    >({});
    const [slotUserOverrides, setSlotUserOverrides] = useState<
        Record<number, 'accept' | null>
    >({});
    const [currentJobId, setCurrentJobId] = useState<string | null>(null);
    const [isValidating, setIsValidating] = useState(false);
    const [isSubmittingBatch, setIsSubmittingBatch] = useState(false);
    const [workflowSnapshot, setWorkflowSnapshot] = useState({
        iqcStatus: 'pending',
        ocrStatus: 'pending',
        herbascanStatus: 'pending',
        ocrProgressStep: null as string | null,
        herbascanProgressStep: null as string | null,
    });

    const fileInputRef = useRef<HTMLInputElement>(null);
    const pollIntervalRef = useRef<number | null>(null);

    const stopPolling = () => {
        if (pollIntervalRef.current !== null) {
            const intervalId = pollIntervalRef.current;
            window.clearInterval(intervalId);
            pollIntervalRef.current = null;
        }
    };

    useEffect(() => {
        return () => stopPolling();
    }, []);

    const resetIqcState = () => {
        stopPolling();
        setSlotStates({});
        setSlotFailureStages({});
        setSlotImageIds({});
        setSlotManualRotations({});
        setSlotUserOverrides({});
        setCurrentJobId(null);
        setIsValidating(false);
        setIsSubmittingBatch(false);
        setWorkflowSnapshot({
            iqcStatus: 'pending',
            ocrStatus: 'pending',
            herbascanStatus: 'pending',
            ocrProgressStep: null,
            herbascanProgressStep: null,
        });
    };

    const patchImageCorrection = async (
        slotIndex: number,
        body: { rotation?: number; override_decision?: string },
    ) => {
        const imageId = slotImageIds[slotIndex];
        if (!imageId || !currentJobId) return;

        const csrfToken = resolveXsrfCookie();
        try {
            const response = await fetch(
                `/api/digitisation/jobs/${encodeURIComponent(currentJobId)}/images/${imageId}/correction`,
                {
                    method: 'PATCH',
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
                    credentials: 'include',
                    body: JSON.stringify(body),
                },
            );

            if (!response.ok) return;

            if ('rotation' in body && typeof body.rotation === 'number') {
                setSlotManualRotations((prev) => ({
                    ...prev,
                    [slotIndex]: body.rotation!,
                }));
            }

            if (
                'override_decision' in body &&
                body.override_decision === 'accept'
            ) {
                setSlotUserOverrides((prev) => ({
                    ...prev,
                    [slotIndex]: 'accept',
                }));
                setSlotStates((prev) => ({
                    ...prev,
                    [slotIndex]: 'accepted' as SlotIqcState,
                }));
            }
        } catch {
            // silently ignore — user can retry
        }
    };

    const handleRotateCW = () => {
        const base = slotManualRotations[activeIndex] ?? 0;
        const next = (base + 90) % 360;
        void patchImageCorrection(activeIndex, { rotation: next });
    };

    const handleRotateCCW = () => {
        const base = slotManualRotations[activeIndex] ?? 0;
        const next = (base + 270) % 360;
        void patchImageCorrection(activeIndex, { rotation: next });
    };

    const handleForceAccept = () => {
        void patchImageCorrection(activeIndex, { override_decision: 'accept' });
    };

    type FailureStage =
        | 'decode'
        | 'resolution'
        | 'blur'
        | 'brisque'
        | 'brisqueScoring'
        | 'quality';

    const failureStageFromReasons = (
        reasons?: JobImageResult['iqc_reasons'],
    ): FailureStage => {
        const codes = (Array.isArray(reasons) ? reasons : []).map((reason) =>
            (reason?.code ?? '').toLowerCase(),
        );

        if (codes.includes('decode_failed')) return 'decode';
        if (codes.includes('resolution_hard_fail')) return 'resolution';
        if (codes.includes('blur_detected')) return 'blur';
        if (codes.includes('brisque_threshold_fail')) return 'brisque';
        if (
            codes.includes('brisque_failed') ||
            codes.includes('brisque_unavailable')
        )
            return 'brisqueScoring';

        return 'quality';
    };

    const badgeLabelForFailureStage = (stage?: FailureStage) => {
        if (!stage) return t('digitisation.badge.rejected');
        return t(`digitisation.badge.${stage}`);
    };

    const labelForState = (state: SlotIqcState) => {
        if (state === 'accepted')
            return {
                text: t('digitisation.badge.clear'),
                tone: 'success' as const,
            };
        if (state === 'rejected')
            return {
                text: badgeLabelForFailureStage(slotFailureStages[activeIndex]),
                tone: 'danger' as const,
            };
        if (state === 'running' || state === 'queued')
            return {
                text: t('digitisation.badge.checking'),
                tone: 'neutral' as const,
            };
        return {
            text: files[activeIndex]
                ? t('digitisation.badge.waiting')
                : t('digitisation.badge.noImage'),
            tone: 'neutral' as const,
        };
    };

    const formatRotationCorrection = (value: number): string => {
        if (value === 90) return t('digitisation.rotation.cw');
        if (value === 180) return t('digitisation.rotation.half');
        if (value === 270) return t('digitisation.rotation.ccw');
        return t('digitisation.rotation.other', { n: value });
    };

    const pollIqcStatus = (jobId: string, activeSlots: number[]) => {
        const poll = async () => {
            try {
                const response = await fetch(
                    `/api/digitisation/jobs/${encodeURIComponent(jobId)}/status`,
                    {
                        method: 'GET',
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
                        payload.message ||
                            t('digitisation.msg.iqcStatusFailed'),
                    );
                }

                const typedPayload = payload as JobStatusPayload;
                const latestIqcStatus = (
                    (typedPayload.iqc_status as string | null) ?? ''
                ).toLowerCase();
                const imageResults = Array.isArray(typedPayload.images)
                    ? (typedPayload.images as JobImageResult[])
                    : [];

                setWorkflowSnapshot({
                    iqcStatus: (
                        typedPayload.iqc_status ?? 'pending'
                    ).toLowerCase(),
                    ocrStatus: (
                        typedPayload.ocr_status ?? 'pending'
                    ).toLowerCase(),
                    herbascanStatus: (
                        typedPayload.herbascan_status ??
                        typedPayload.status ??
                        'pending'
                    ).toLowerCase(),
                    ocrProgressStep: typedPayload.ocr_progress_step ?? null,
                    herbascanProgressStep:
                        typedPayload.herbascan_progress_step ??
                        typedPayload.progress_step ??
                        null,
                });

                const nextStates: Record<number, SlotIqcState> = {};
                const nextFailureStages: Record<number, FailureStage> = {};
                const nextImageIds: Record<number, number> = {};
                const nextManualRotations: Record<number, number | null> = {};
                const nextUserOverrides: Record<number, 'accept' | null> = {};

                activeSlots.forEach((slotIndex, imageIndex) => {
                    const imageResult = imageResults[imageIndex];
                    const decision = (
                        imageResult?.iqc_decision ?? ''
                    ).toLowerCase();
                    const override = (
                        imageResult?.user_override_decision ?? ''
                    ).toLowerCase();

                    if (typeof imageResult?.image_id === 'number') {
                        nextImageIds[slotIndex] = imageResult.image_id;
                    }

                    if (typeof imageResult?.manual_rotation === 'number') {
                        nextManualRotations[slotIndex] =
                            imageResult.manual_rotation;
                    }

                    if (override === 'accept') {
                        nextUserOverrides[slotIndex] = 'accept';
                    }

                    const effectivelyAccepted =
                        decision === 'accept' || override === 'accept';

                    if (effectivelyAccepted) {
                        nextStates[slotIndex] = 'accepted';
                    } else if (decision === 'reject') {
                        nextStates[slotIndex] = 'rejected';
                        nextFailureStages[slotIndex] = failureStageFromReasons(
                            imageResult?.iqc_reasons,
                        );
                    } else if (
                        latestIqcStatus === 'running' ||
                        latestIqcStatus === 'dispatching' ||
                        latestIqcStatus === 'queued' ||
                        latestIqcStatus === 'pending'
                    ) {
                        nextStates[slotIndex] = 'running';
                    } else {
                        nextStates[slotIndex] = 'queued';
                    }
                });

                setSlotStates(nextStates);
                setSlotFailureStages(nextFailureStages);
                setSlotImageIds(nextImageIds);
                setSlotManualRotations(nextManualRotations);
                setSlotUserOverrides(nextUserOverrides);

                if (
                    latestIqcStatus === 'completed' ||
                    latestIqcStatus === 'failed'
                ) {
                    stopPolling();
                    setIsValidating(false);

                    const rejectedDetails = imageResults
                        .map((img, index) => {
                            if (
                                (img.iqc_decision ?? '').toLowerCase() !==
                                'reject'
                            )
                                return null;

                            const name =
                                typeof img.original_filename === 'string' &&
                                img.original_filename !== ''
                                    ? img.original_filename
                                    : t('digitisation.msg.imageN', {
                                          n: index + 1,
                                      });
                            const stage = failureStageFromReasons(
                                img.iqc_reasons,
                            );

                            return t('digitisation.msg.failedAt', {
                                name,
                                stage: t(`digitisation.stage.${stage}`),
                            });
                        })
                        .filter((value): value is string => value !== null);

                    const accepted = imageResults.filter(
                        (img) =>
                            (img.iqc_decision ?? '').toLowerCase() === 'accept',
                    ).length;

                    if (accepted > 0) {
                        if (rejectedDetails.length > 0) {
                            setStatusMsg({
                                type: 'error',
                                text: t(
                                    'digitisation.msg.rejectedSomeAccepted',
                                    {
                                        list: rejectedDetails.join(', '),
                                    },
                                ),
                            });
                        } else {
                            setStatusMsg({
                                type: 'success',
                                text: iqcEnabled
                                    ? t('digitisation.msg.allPassed')
                                    : t('digitisation.msg.allUploadedNoIqc'),
                            });
                        }
                    } else {
                        setStatusMsg({
                            type: 'error',
                            text:
                                rejectedDetails.length > 0
                                    ? t('digitisation.msg.rejectedList', {
                                          list: rejectedDetails.join(', '),
                                      })
                                    : payload.error_message ||
                                      t('digitisation.msg.allRejected'),
                        });
                    }
                }
            } catch (error) {
                stopPolling();
                setIsValidating(false);
                setStatusMsg({
                    type: 'error',
                    text:
                        error instanceof Error
                            ? error.message
                            : t('digitisation.msg.trackFailed'),
                });
            }
        };

        void poll();
        stopPolling();
        pollIntervalRef.current = window.setInterval(() => {
            void poll();
        }, 2000);
    };

    const submitForIqc = async (nextFiles: (File | null)[]) => {
        const uploadEntries = nextFiles
            .map((file, index) => ({ file, index }))
            .filter(
                (entry): entry is { file: File; index: number } =>
                    entry.file !== null,
            );

        if (uploadEntries.length === 0) {
            resetIqcState();
            setStatusMsg({
                type: 'error',
                text: t('digitisation.msg.uploadAtLeastOne'),
            });
            return;
        }

        const activeSlots = uploadEntries.map((entry) => entry.index);
        const name =
            runName.trim() ||
            t('digitisation.msg.runFallback', {
                date: formatDisplayDateTime(new Date()),
            });
        const csrfToken = resolveXsrfCookie();

        // XAMPP caps a request at 20 files / 40 MB, so send the batch in
        // chunks that append to one job; only the last one starts IQC.
        const chunks: File[][] = [];
        let chunkBytes = 0;
        uploadEntries.forEach(({ file }) => {
            const last = chunks[chunks.length - 1];
            if (!last || last.length >= 10 || chunkBytes + file.size > 30e6) {
                chunks.push([]);
                chunkBytes = 0;
            }
            chunks[chunks.length - 1].push(file);
            chunkBytes += file.size;
        });

        stopPolling();
        setCurrentJobId(null);
        setIsValidating(true);
        setStatusMsg({
            type: 'success',
            text: iqcEnabled
                ? t('digitisation.msg.uploadingProgress', {
                      done: 0,
                      n: uploadEntries.length,
                  })
                : t('digitisation.msg.uploadingOnly', {
                      n: uploadEntries.length,
                  }),
        });
        setSlotStates(
            Object.fromEntries(
                activeSlots.map((slot) => [
                    slot,
                    (iqcEnabled ? 'queued' : 'idle') as SlotIqcState,
                ]),
            ),
        );
        setWorkflowSnapshot({
            iqcStatus: 'queued',
            ocrStatus: 'pending',
            herbascanStatus: 'pending',
            ocrProgressStep: null,
            herbascanProgressStep: 'upload_received',
        });

        try {
            let newJobId: string | undefined;
            let sent = 0;

            for (const [i, chunk] of chunks.entries()) {
                const data = new FormData();
                data.append('run_name', name);
                data.append('finalize', i === chunks.length - 1 ? '1' : '0');
                if (newJobId) data.append('job_id', newJobId);
                chunk.forEach((file) => data.append('files[]', file));

                const response = await fetch('/digitisation', {
                    method: 'POST',
                    headers: {
                        Accept: 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                        ...(csrfToken !== ''
                            ? {
                                  'X-XSRF-TOKEN': csrfToken,
                              }
                            : {}),
                    },
                    credentials: 'include',
                    body: data,
                });

                const payload = await response.json().catch(() => ({}));

                if (!response.ok) {
                    throw new Error(
                        payload.message || t('digitisation.msg.uploadFailed'),
                    );
                }

                newJobId = payload.job_id as string | undefined;

                if (!newJobId) {
                    throw new Error(t('digitisation.msg.noJobId'));
                }

                sent += chunk.length;
                if (i < chunks.length - 1) {
                    setStatusMsg({
                        type: 'success',
                        text: t('digitisation.msg.uploadingProgress', {
                            done: sent,
                            n: uploadEntries.length,
                        }),
                    });
                }
            }

            if (!newJobId) {
                throw new Error(t('digitisation.msg.noJobId'));
            }

            // Every chunk is on the server; only now is the quality check running.
            if (iqcEnabled) {
                setStatusMsg({
                    type: 'success',
                    text: t('digitisation.msg.uploadedRunning', {
                        n: uploadEntries.length,
                    }),
                });
            }

            setCurrentJobId(newJobId);
            pollIqcStatus(newJobId, activeSlots);
        } catch (error) {
            setIsValidating(false);
            setStatusMsg({
                type: 'error',
                text:
                    error instanceof Error
                        ? error.message
                        : t('digitisation.msg.uploadFailed'),
            });
        }
    };

    // Place picked/dropped files into the slots and upload them straight away.
    const stageFiles = (incoming: File[]) => {
        const { accepted, skipped, oversized } = filterImages(incoming);

        if (accepted.length === 0) {
            if (oversized > 0) {
                setStatusMsg({
                    type: 'error',
                    text: t('digitisation.msg.filesTooLarge', {
                        n: oversized,
                        mb: MAX_FILE_MB,
                    }),
                });
            } else if (skipped > 0) {
                setStatusMsg({
                    type: 'error',
                    text: t('digitisation.msg.noImagesInSelection', {
                        n: skipped,
                    }),
                });
            }
            return;
        }

        // A pick after an upload has started begins a fresh batch (the old
        // files already belong to their own job and must not be re-uploaded).
        const startFresh = currentJobId !== null;
        if (startFresh) resetIqcState();

        const nextImages = startFresh ? [] : [...images];
        const nextFiles = startFresh ? [] : [...files];
        let cursor = 0;
        let firstNew = -1;

        accepted.forEach((file) => {
            // Fill empty slots first, then extend.
            while (cursor < nextFiles.length && nextFiles[cursor] !== null) {
                cursor++;
            }
            if (cursor === nextFiles.length) {
                nextImages.push(null);
                nextFiles.push(null);
            }
            nextImages[cursor] = URL.createObjectURL(file);
            nextFiles[cursor] = file;
            if (firstNew < 0) firstNew = cursor;
        });

        setImages(nextImages);
        setFiles(nextFiles);
        setActiveIndex(firstNew);
        setStatusMsg(
            oversized > 0
                ? {
                      type: 'error',
                      text: t('digitisation.msg.filesTooLarge', {
                          n: oversized,
                          mb: MAX_FILE_MB,
                      }),
                  }
                : skipped > 0
                  ? {
                        type: 'success',
                        text: t('digitisation.msg.nonImagesSkipped', {
                            n: skipped,
                        }),
                    }
                  : null,
        );
        void submitForIqc(nextFiles);
    };

    const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        stageFiles(event.target.files ? Array.from(event.target.files) : []);
        // Reset so picking the same files/folder again re-fires onChange.
        event.target.value = '';
    };

    const handleDrop = async (event: React.DragEvent<HTMLElement>) => {
        event.preventDefault();
        stageFiles(await filesFromDrop(event.dataTransfer));
    };

    const handleNextStep = () => {
        const hasAccepted = Object.entries(slotStates).some(
            ([idx, value]) =>
                Boolean(files[Number(idx)]) && value === 'accepted',
        );

        if (!hasAccepted) {
            setStatusMsg({
                type: 'error',
                text: t('digitisation.msg.waitValidation'),
            });
            return;
        }

        if (!currentJobId) {
            setStatusMsg({
                type: 'error',
                text: t('digitisation.msg.noValidatedBatch'),
            });
            return;
        }

        setIsSubmittingBatch(true);
        setWorkflowSnapshot((current) => ({
            ...current,
            ocrStatus: 'queued',
            ocrProgressStep: 'ocr_queued',
            herbascanProgressStep:
                current.herbascanProgressStep ??
                'quality_check_pass_dual_submitted',
        }));

        const csrfToken = resolveXsrfCookie();
        void fetch(
            `/api/digitisation/jobs/${encodeURIComponent(currentJobId)}/submit`,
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
                credentials: 'include',
                body: JSON.stringify({}),
            },
        )
            .then(async (response) => {
                const payload = await response.json().catch(() => ({}));
                if (!response.ok) {
                    throw new Error(
                        payload.message || t('digitisation.msg.batchFailed'),
                    );
                }

                const rejectedImages = Array.isArray(payload.rejected_images)
                    ? (payload.rejected_images as string[])
                    : [];
                const warnings = Array.isArray(payload.warnings)
                    ? (payload.warnings as string[])
                    : [];

                if (rejectedImages.length > 0 || warnings.length > 0) {
                    const notices = [
                        rejectedImages.length > 0
                            ? t('digitisation.msg.rejectedReupload', {
                                  list: rejectedImages.join(', '),
                              })
                            : null,
                        ...warnings,
                    ].filter((notice): notice is string => notice !== null);

                    setStatusMsg({
                        type: 'error',
                        text: `${notices.join(' ')} ${t('digitisation.msg.acceptedSubmittedSuffix')}`,
                    });
                } else {
                    setStatusMsg({
                        type: 'success',
                        text:
                            payload.message ||
                            t('digitisation.msg.acceptedSubmitted'),
                    });
                }

                router.visit(
                    `/digitisation1?job_id=${encodeURIComponent(currentJobId)}`,
                );
            })
            .catch((error: unknown) => {
                setStatusMsg({
                    type: 'error',
                    text:
                        error instanceof Error
                            ? error.message
                            : t('digitisation.msg.batchFailed'),
                });
            })
            .finally(() => {
                setIsSubmittingBatch(false);
            });
    };

    const removeImageSlot = (index: number) => {
        if (images.length <= 1) {
            setImages([null]);
            setFiles([null]);
            resetIqcState();
            return;
        }
        const newImages = images.filter((_, i) => i !== index);
        const newFiles = files.filter((_, i) => i !== index);
        setImages(newImages);
        setFiles(newFiles);
        setActiveIndex(Math.max(0, index - 1));

        stopPolling();
        setCurrentJobId(null);
        setIsValidating(false);

        setSlotStates((prev) => {
            const next: Record<number, SlotIqcState> = {};
            Object.entries(prev).forEach(([rawKey, value]) => {
                const key = Number(rawKey);
                if (key === index) {
                    return;
                }

                const shiftedKey = key > index ? key - 1 : key;
                next[shiftedKey] = value;
            });

            return next;
        });

        setSlotImageIds((prev) => {
            const next: Record<number, number> = {};
            Object.entries(prev).forEach(([rawKey, value]) => {
                const key = Number(rawKey);
                if (key === index) return;
                next[key > index ? key - 1 : key] = value;
            });
            return next;
        });

        setSlotManualRotations((prev) => {
            const next: Record<number, number | null> = {};
            Object.entries(prev).forEach(([rawKey, value]) => {
                const key = Number(rawKey);
                if (key === index) return;
                next[key > index ? key - 1 : key] = value;
            });
            return next;
        });

        setSlotUserOverrides((prev) => {
            const next: Record<number, 'accept' | null> = {};
            Object.entries(prev).forEach(([rawKey, value]) => {
                const key = Number(rawKey);
                if (key === index) return;
                next[key > index ? key - 1 : key] = value;
            });
            return next;
        });

        if (!newFiles.some(Boolean)) {
            resetIqcState();
            setStatusMsg(null);
            return;
        }

        setStatusMsg({
            type: 'error',
            text: t('digitisation.msg.imageSetChanged'),
        });
        void submitForIqc(newFiles);
    };

    const activeState = slotStates[activeIndex] ?? 'idle';
    const badge = labelForState(activeState);
    // The browser already applies EXIF orientation, so only the user's own turn is added on top.
    const activeManualRotation = slotManualRotations[activeIndex] ?? null;
    const activeRotationCorrection = activeManualRotation ?? 0;
    const activeUserOverride = slotUserOverrides[activeIndex] ?? null;
    const iqcCompleted =
        workflowSnapshot.iqcStatus === 'completed' ||
        workflowSnapshot.iqcStatus === 'failed';
    const showRotationControls =
        images[activeIndex] !== null &&
        iqcCompleted &&
        slotImageIds[activeIndex] !== undefined;
    const showForceAccept =
        showRotationControls &&
        activeState === 'rejected' &&
        activeUserOverride !== 'accept';
    const filledIndices = files
        .map((file, index) => ({ file, index }))
        .filter((item) => item.file !== null)
        .map((item) => item.index);
    const acceptedSlots = filledIndices.filter(
        (index) => slotStates[index] === 'accepted',
    ).length;
    const rejectedSlots = filledIndices.filter(
        (index) => slotStates[index] === 'rejected',
    ).length;
    const pendingSlots = filledIndices.filter((index) => {
        const state = slotStates[index];
        return (
            !state ||
            state === 'queued' ||
            state === 'running' ||
            state === 'idle'
        );
    }).length;
    const isValidatingAny = isValidating;
    const canProceed = acceptedSlots > 0;
    const workflowProgress = buildMainWorkflowProgress({
        hasUploadedImages: files.some((file) => file !== null),
        iqcStatus: workflowSnapshot.iqcStatus,
        ocrStatus: workflowSnapshot.ocrStatus,
        herbascanStatus: workflowSnapshot.herbascanStatus,
    });

    // Reset image
    const panZoom = useImagePanZoom();
    const { reset: resetZoom } = panZoom;

    useEffect(() => {
        resetZoom();
    }, [activeIndex, resetZoom]);

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                <Header style={{ paddingBottom: 0 }}>
                    <h1>{t('digitisation.title')}</h1>
                    <HeaderRow>
                        <p style={{ flex: 1, minWidth: 0 }}>
                            {t('digitisation.subtitle')}
                        </p>

                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <PipelineTrigger type="button">
                                    <PipelineDot
                                        $allOn={
                                            pipelineEnabledCount ===
                                            pipelineStages.length
                                        }
                                    />
                                    {t('digitisation.pipeline.summary', {
                                        on: pipelineEnabledCount,
                                        total: pipelineStages.length,
                                    })}
                                    <ChevronDown size={14} />
                                </PipelineTrigger>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                                align="end"
                                sideOffset={8}
                                className="border-0 bg-transparent p-0 shadow-none"
                            >
                                <PipelinePanel>
                                    <PipelineBox>
                                        {pipelineStages.map(
                                            ({ key, label }) => {
                                                const enabled =
                                                    page.props
                                                        .pipelineSettings?.[
                                                        key
                                                    ] ?? true;
                                                return (
                                                    <PipelineRow key={key}>
                                                        <PipelineRowHead>
                                                            <label>
                                                                {label}
                                                            </label>
                                                            <PipelineValue
                                                                $enabled={
                                                                    enabled
                                                                }
                                                            >
                                                                {enabled
                                                                    ? t(
                                                                          'digitisation.pipeline.on',
                                                                      )
                                                                    : t(
                                                                          'digitisation.pipeline.off',
                                                                      )}
                                                            </PipelineValue>
                                                        </PipelineRowHead>
                                                        {!enabled && (
                                                            <PipelineMeta>
                                                                {t(
                                                                    'digitisation.pipeline.disabledByAdmin',
                                                                )}
                                                            </PipelineMeta>
                                                        )}
                                                    </PipelineRow>
                                                );
                                            },
                                        )}
                                    </PipelineBox>
                                </PipelinePanel>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </HeaderRow>
                </Header>

                <WorkflowStepper
                    steps={workflowProgress.steps.map((step) => ({
                        ...step,
                        label: t(`digitisation.steps.s${step.id}`),
                    }))}
                />

                <LayoutGrid>
                    <LeftColumn>
                        <PreviewContainer>
                            {images[activeIndex] ? (
                                <>
                                    <DeleteButton
                                        onClick={() =>
                                            removeImageSlot(activeIndex)
                                        }
                                    >
                                        &times;
                                    </DeleteButton>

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
                                            aria-label={t(
                                                'digitisation.resetZoom',
                                            )}
                                            disabled={panZoom.isDefault}
                                        >
                                            <Scan size={14} />
                                        </ResetZoomButton>
                                        {showRotationControls && (
                                            <>
                                                <ZoomButton
                                                    onClick={handleRotateCCW}
                                                    title={t(
                                                        'digitisation.rotateCcw',
                                                    )}
                                                    style={{
                                                        fontSize:
                                                            typography.sizes
                                                                .small,
                                                    }}
                                                >
                                                    ↺
                                                </ZoomButton>
                                                <ZoomButton
                                                    onClick={handleRotateCW}
                                                    title={t(
                                                        'digitisation.rotateCw',
                                                    )}
                                                    style={{
                                                        fontSize:
                                                            typography.sizes
                                                                .small,
                                                    }}
                                                >
                                                    ↻
                                                </ZoomButton>
                                            </>
                                        )}
                                    </ZoomControls>

                                    <PreviewImage
                                        src={images[activeIndex]!}
                                        alt={t(
                                            'digitisation.uploadedImageAlt',
                                            {
                                                n: activeIndex + 1,
                                            },
                                        )}
                                        $rotation={activeRotationCorrection}
                                        $scale={panZoom.scale}
                                        $x={panZoom.position.x}
                                        $y={panZoom.position.y}
                                        $isDragging={panZoom.isDragging}
                                        {...panZoom.bind}
                                        style={panZoom.style}
                                    />
                                    <ImageLabel>
                                        {t('digitisation.imageLabel', {
                                            n: activeIndex + 1,
                                        })}
                                    </ImageLabel>
                                </>
                            ) : (
                                <EmptyPreviewText>
                                    {t('digitisation.emptyImage', {
                                        n: activeIndex + 1,
                                    })}
                                </EmptyPreviewText>
                            )}

                            <ValidationBadge>
                                <ValidationTitle>
                                    {t('digitisation.validation')}
                                </ValidationTitle>

                                {iqcEnabled ? (
                                    <StatusText $tone={badge.tone}>
                                        <span className="dot" />
                                        {t('digitisation.quality')}
                                        <span className="highlight">
                                            {badge.text}
                                        </span>
                                    </StatusText>
                                ) : (
                                    <StatusText $tone="neutral">
                                        <span className="dot" />
                                        {t('digitisation.quality')}
                                        <span className="highlight">
                                            {t('digitisation.badge.disabled')}
                                        </span>
                                    </StatusText>
                                )}

                                {activeRotationCorrection > 0 ? (
                                    <OrientationText>
                                        {t('digitisation.orientation')}
                                        <span className="value">
                                            {activeManualRotation !== null
                                                ? t('digitisation.manual', {
                                                      rotation:
                                                          formatRotationCorrection(
                                                              activeManualRotation,
                                                          ),
                                                  })
                                                : t('digitisation.corrected', {
                                                      rotation:
                                                          formatRotationCorrection(
                                                              activeRotationCorrection,
                                                          ),
                                                  })}
                                        </span>
                                    </OrientationText>
                                ) : null}

                                {showForceAccept && (
                                    <ForceAcceptButton
                                        onClick={handleForceAccept}
                                        title={t(
                                            'digitisation.forceAcceptTitle',
                                        )}
                                    >
                                        {t('digitisation.forceAccept')}
                                    </ForceAcceptButton>
                                )}

                                {activeUserOverride === 'accept' &&
                                    activeState === 'accepted' && (
                                        <OverrideBadge>
                                            {t('digitisation.overrideActive')}
                                        </OverrideBadge>
                                    )}
                            </ValidationBadge>
                        </PreviewContainer>
                    </LeftColumn>

                    <RightColumn>
                        <SectionTitle>
                            {t('digitisation.singleOrMultiple')}
                        </SectionTitle>

                        {images.some(Boolean) && (
                            <ThumbnailRow>
                                {images.map((img, i) =>
                                    img ? (
                                        <ThumbBox
                                            key={i}
                                            $isActive={activeIndex === i}
                                            onClick={() => setActiveIndex(i)}
                                        >
                                            <ThumbImage
                                                src={img}
                                                alt={t(
                                                    'digitisation.specimenAlt',
                                                    { n: i + 1 },
                                                )}
                                                $rotation={
                                                    slotManualRotations[i] ?? 0
                                                }
                                            />
                                        </ThumbBox>
                                    ) : null,
                                )}
                            </ThumbnailRow>
                        )}

                        <DropzoneLabel
                            onDragOver={(event) => event.preventDefault()}
                            onDrop={(event) => void handleDrop(event)}
                        >
                            <input
                                type="file"
                                hidden
                                accept={ACCEPT}
                                multiple
                                onChange={handleFileChange}
                                ref={fileInputRef}
                            />

                            <UploadIconBadge size="small" />
                            <span className="text">
                                {t('digitisation.clickToUpload')}
                            </span>
                        </DropzoneLabel>

                        <PhoneUploadButton
                            type="button"
                            onClick={openPhoneUpload}
                            disabled={!currentUser}
                            title={
                                currentUser
                                    ? undefined
                                    : t('digitisation.phoneLoginTitle')
                            }
                        >
                            {t('digitisation.uploadFromPhone')}
                        </PhoneUploadButton>

                        <Dialog
                            open={phoneUploadOpen}
                            onOpenChange={setPhoneUploadOpen}
                        >
                            <DialogContent>
                                <DialogHeader>
                                    <DialogTitle>
                                        {t('digitisation.scanTitle')}
                                    </DialogTitle>
                                    <DialogDescription>
                                        {t('digitisation.scanDesc')}
                                    </DialogDescription>
                                </DialogHeader>

                                {phoneUploadLoading && (
                                    <p>{t('digitisation.generatingLink')}</p>
                                )}
                                {phoneUploadError && (
                                    <p style={{ color: '#c0392b' }}>
                                        {phoneUploadError}
                                    </p>
                                )}
                                {scanQrImage && scanUrl && (
                                    <>
                                        <QrImage
                                            src={scanQrImage}
                                            alt={t('digitisation.qrAlt')}
                                        />
                                        <ScanLinkText>{scanUrl}</ScanLinkText>
                                        <p
                                            style={{
                                                fontSize: '0.85rem',
                                                marginTop: '0.5rem',
                                            }}
                                        >
                                            {scanStatus.connected
                                                ? scanStatus.photoCount === 1
                                                    ? t(
                                                          'digitisation.phoneConnectedOne',
                                                      )
                                                    : t(
                                                          'digitisation.phoneConnectedMany',
                                                          {
                                                              n: scanStatus.photoCount,
                                                          },
                                                      )
                                                : t(
                                                      'digitisation.waitingPhone',
                                                  )}
                                        </p>
                                        {scanStatus.thumbnail && (
                                            <img
                                                src={scanStatus.thumbnail}
                                                alt={t(
                                                    'digitisation.liveViewAlt',
                                                )}
                                                style={{
                                                    width: 240,
                                                    height: 240,
                                                    objectFit: 'cover',
                                                    borderRadius: 8,
                                                    marginTop: '0.5rem',
                                                }}
                                            />
                                        )}
                                        <button
                                            type="button"
                                            onClick={requestPhoneCapture}
                                            disabled={
                                                !scanStatus.connected ||
                                                captureRequesting
                                            }
                                            style={{ marginTop: '0.5rem' }}
                                        >
                                            {captureRequesting
                                                ? t('digitisation.capturing')
                                                : t(
                                                      'digitisation.captureFromHere',
                                                  )}
                                        </button>
                                    </>
                                )}
                            </DialogContent>
                        </Dialog>

                        <RunNameInput
                            type="text"
                            placeholder={t('digitisation.runNamePlaceholder')}
                            value={runName}
                            onChange={(e) => setRunName(e.target.value)}
                        />

                        <NextButton
                            onClick={handleNextStep}
                            disabled={
                                !canProceed ||
                                isSubmittingBatch ||
                                isValidatingAny
                            }
                        >
                            {isSubmittingBatch
                                ? t('digitisation.submittingBatch')
                                : canProceed
                                  ? t('digitisation.nextStep')
                                  : isValidatingAny
                                    ? iqcEnabled
                                        ? t('digitisation.validating')
                                        : t('digitisation.uploading')
                                    : iqcEnabled
                                      ? t('digitisation.waitingValidation')
                                      : t('digitisation.waitingUpload')}
                        </NextButton>

                        {statusMsg && (
                            <StatusBanner $type={statusMsg.type}>
                                {statusMsg.text}
                            </StatusBanner>
                        )}

                        {iqcEnabled && filledIndices.length > 0 && (
                            <div
                                style={{
                                    marginTop: '0.65rem',
                                    fontSize: typography.sizes.small,
                                    color: '#64748b',
                                    fontWeight: 700,
                                }}
                            >
                                {t('digitisation.counts', {
                                    accepted: acceptedSlots,
                                    rejected: rejectedSlots,
                                    checking: pendingSlots,
                                })}
                            </div>
                        )}
                    </RightColumn>
                </LayoutGrid>
                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
