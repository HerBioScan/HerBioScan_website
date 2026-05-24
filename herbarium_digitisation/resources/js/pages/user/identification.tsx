import React, { useState, useRef, useEffect } from 'react';
import styled from 'styled-components';
import { AppSidebar } from '@/components/app-sidebar';
import { formatScientificName } from '@/lib/formatScientificName';
import { ChevronRight, X, Maximize2, Lock } from 'lucide-react';
// OR use Inertia's usePage
import { usePage } from '@inertiajs/react';
import {
    Card,
    CardTitle as CardHeading,
    EmptyStateText,
    MainContent,
    MutedText as CardSubtext,
    PageContainer,
    PageHeader as Header,
    PrimaryButton as ConfirmButton,
    ZoomButton,
} from '@/styles/shared';

const ContentGrid = styled.div`
    display: flex;
    align-items: stretch;
    gap: 2rem;
    max-width: 80rem;
    width: 100%;
    margin: 0;
    padding: 0 0 2.5rem 0;
`;

const LeftColumn = styled.div`
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2.5rem;
    min-height: 0;
`;

const RightColumn = styled.div`
    display: flex;
    flex-direction: column;
    width: 450px;
    flex-shrink: 0;
    gap: 1.5rem;
`;

const TabContainer = styled.div`
    position: absolute;
    top: -20px;
    right: 2.5rem;
    display: flex;
    gap: 0.5rem;
    z-index: 100;
`;

const TabButton = styled.button<{ $active: boolean }>`
    padding: 0.6rem 1.5rem;
    font-size: 0.75rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border-radius: 0.75rem;
    border: 1px solid
        ${(props) =>
            props.$active ? 'transparent' : props.theme.mutedText + '40'};
    background: ${(props) =>
        props.$active ? props.theme.accent : props.theme.cardBg};
    color: ${(props) => (props.$active ? '#ffffff' : props.theme.mutedText)};
    cursor: pointer;
    box-shadow: ${(props) =>
        props.$active ? 'none' : '0 2px 4px rgba(0,0,0,0.05)'};
    transition: all 0.2s ease-in-out;

    &:hover {
        background: ${(props) =>
            props.$active ? props.theme.accent : props.theme.navHover};
    }
`;

const Dropzone = styled.div<{ $canClick: boolean; $isHistoryView?: boolean }>`
    flex: 1;
    min-height: 0;
    background: ${(props) => props.theme.background};
    border: 1px solid
        ${(props) =>
            props.$isHistoryView
                ? props.theme.mutedText + '80'
                : props.theme.mutedText + '40'};
    border-radius: 1.25rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    cursor: ${(props) => (props.$canClick ? 'pointer' : 'default')};
    overflow: hidden;
    transition: all 0.2s;
    position: relative;

    ${(props) =>
        props.$isHistoryView &&
        `
    &::after {
      content: '';
      position: absolute;
      inset: 0;
      background: rgba(0,0,0,0.03);
      pointer-events: none;
    }
  `}
`;

const ReadOnlyBadge = styled.div`
    position: absolute;
    top: 1rem;
    right: 1rem;
    background: rgba(0, 0, 0, 0.6);
    backdrop-filter: blur(4px);
    color: white;
    font-size: 0.75rem;
    font-weight: 600;
    padding: 0.35rem 0.8rem;
    border-radius: 2rem;
    display: flex;
    align-items: center;
    gap: 0.4rem;
    z-index: 10;
    pointer-events: none;
    letter-spacing: 0.5px;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
`;

const ImageWrapper = styled.div`
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    width: 100%;
    align-self: stretch;
    display: flex;
    justify-content: center;
    padding: 1rem;
    align-items: center;
    box-sizing: border-box;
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

const PreviewImage = styled.img<{
    $scale: number;
    $x: number;
    $y: number;
    $isDragging: boolean;
}>`
    width: 100%;
    max-height: 100%;
    object-fit: contain;
    border-radius: 0.5rem;
    transition: ${(props) =>
        props.$isDragging
            ? 'none'
            : 'filter 0.3s ease, transform 0.2s ease-out'};
    transform: translate(${(props) => props.$x}px, ${(props) => props.$y}px)
        scale(${(props) => props.$scale});
    cursor: ${(props) => (props.$scale > 1 ? 'grab' : 'default')};

    &:active {
        cursor: ${(props) => (props.$scale > 1 ? 'grabbing' : 'default')};
    }
`;

const ResultsList = styled.div`
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    overflow-y: visible;
    padding: 15px 10px 15px 5px;
    overflow-x: visible;

    &::-webkit-scrollbar {
        width: 5px;
    }
    &::-webkit-scrollbar-thumb {
        background: ${(props) => props.theme.mutedText}40;
        border-radius: 20px;
    }
`;

const ResultCardContainer = styled.div`
    background: ${(props) => props.theme.cardBg};
    border-radius: 1.25rem;
    border: 1px solid ${(props) => props.theme.mutedText}20;
    transition: all 0.3s ease;
    overflow: visible;

    &:hover {
        border-color: ${(props) => props.theme.accent};
        // box-shadow: 0 8px 15px rgba(0, 0, 0, 0.05);
    }
`;

const ResultMainRow = styled.div`
    padding: 1rem;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    cursor: pointer;
`;

const ToggleIcon = styled.div<{ $isExpanded: boolean }>`
    color: ${(props) => props.theme.mutedText};
    transition: transform 0.3s ease;
    transform: rotate(${(props) => (props.$isExpanded ? '90deg' : '0deg')});
    display: flex;
    align-items: center;
`;

const SpeciesInfo = styled.div`
    flex: 1;
    h4 {
        font-size: 0.75rem;
        font-weight: 800;
        color: ${(props) => props.theme.mutedText};
        text-transform: uppercase;
        margin: 0;
    }
    p {
        font-size: 1.1rem;
        font-weight: 700;
        color: ${(props) => props.theme.text};
        margin: 2px 0;
    }
`;

const ScoreText = styled.span`
    color: ${(props) => props.theme.accent};
    font-weight: 800;
    font-size: 0.95rem;
`;

const ExpandedDetails = styled.div<{ $isExpanded: boolean }>`
    max-height: ${(props) => (props.$isExpanded ? '180px' : '0')};
    opacity: ${(props) => (props.$isExpanded ? '1' : '0')};
    padding: ${(props) =>
        props.$isExpanded ? '0 1rem 1.25rem 2.85rem' : '0 1rem 0 2.85rem'};
    transition: all 0.35s cubic-bezier(0.4, 0, 0.2, 1);
    background: ${(props) => props.theme.background}50;
`;

const ReferenceGrid = styled.div`
    display: flex;
    gap: 0.8rem;
    margin-top: 0.75rem;
`;

const RefSquare = styled.div`
    width: 65px;
    height: 65px;
    background: ${(props) => props.theme.background};
    border-radius: 10px;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    display: flex;
    align-items: center;
    justify-content: center;
    color: ${(props) => props.theme.mutedText};
    cursor: pointer;
    position: relative;
    transition: all 0.2s ease;

    &:hover {
        border-color: ${(props) => props.theme.accent};
        color: ${(props) => props.theme.accent};
        // background: #f0f4ee;
    }

    .hover-icon {
        position: absolute;
        opacity: 0;
        transition: opacity 0.2s;
    }

    &:hover .hover-icon {
        opacity: 1;
    }
`;

const ProgressBar = styled.div<{ $width: number }>`
    width: 100%;
    height: 5px;
    background: ${(props) => props.theme.mutedText}20;
    border-radius: 999px;
    overflow: hidden;
    margin-top: 0.5rem;

    div {
        width: ${(props) => props.$width}%;
        height: 100%;
        background: ${(props) => props.theme.secondaryGreen};
        transition: width 1s cubic-bezier(0.4, 0, 0.2, 1);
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
    background: ${(props) => props.theme.cardBg};
    padding: 2rem;
    border-radius: 2rem;
    max-width: 450px;
    width: 90%;
    position: relative;
    box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
    text-align: center;
`;

const ModalClose = styled.button`
    position: absolute;
    top: 1.25rem;
    right: 1.25rem;
    background: ${(props) => props.theme.background};
    border: none;
    border-radius: 50%;
    padding: 0.5rem;
    cursor: pointer;
    color: ${(props) => props.theme.mutedText};
    transition: all 0.2s;
    &:hover {
        background: #e5e7eb;
        color: ${(props) => props.theme.text};
    }
`;

const LegendContainer = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    max-height: 200px;
    overflow-y: auto;
    padding-right: 10px;
`;

const LegendItem = styled.div`
    display: flex;
    align-items: center;
    gap: 0.75rem;
    font-size: 0.75rem;
    font-weight: 600;
    color: ${(props) => props.theme.text};
    white-space: nowrap;
`;

const Dot = styled.span<{ color: string }>`
    width: 0.65rem;
    height: 0.65rem;
    background: ${(props) => props.color};
    border-radius: 50%;
    flex-shrink: 0;
`;

const DonutSegment = styled.circle`
    cursor: pointer;
    transition:
        opacity 0.2s ease,
        stroke-width 0.2s ease;
    pointer-events: visibleStroke;
    &:hover {
        stroke-width: 22;
        opacity: 0.8;
    }
`;

const InvalidImageCard = styled.div`
    background: #fff5f5;
    border: 1px solid #fca5a5;
    border-radius: 1.25rem;
    padding: 2rem 1.5rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 0.75rem;

    h4 {
        font-size: 1rem;
        font-weight: 700;
        color: #991b1b;
        margin: 0;
    }

    p {
        font-size: 0.875rem;
        color: #7f1d1d;
        margin: 0;
    }
`;

const LoadingSkeleton = styled.div`
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 10px;
`;

const SkeletonCard = styled.div`
    height: 70px;
    border-radius: 10px;
    background: linear-gradient(
        90deg,
        ${(props) => props.theme.cardBg} 25%,
        ${(props) => props.theme.background} 37%,
        ${(props) => props.theme.cardBg} 63%
    );
    background-size: 400% 100%;
    animation: shimmer 1.4s ease infinite;

    @keyframes shimmer {
        0% {
            background-position: 100% 0;
        }
        100% {
            background-position: -100% 0;
        }
    }
`;

const ImageSkeleton = styled.div`
    width: 100%;
    height: 100%;
    border-radius: 0.5rem;

    background: linear-gradient(90deg, #f3f4f6 25%, #e5e7eb 37%, #f3f4f6 63%);
    background-size: 400% 100%;

    animation: shimmer 1.4s ease infinite;

    @keyframes shimmer {
        0% {
            background-position: 100% 0;
        }
        100% {
            background-position: -100% 0;
        }
    }
`;

const VerificationCard = styled(Card)`
    gap: 1rem;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;

    /* FIX: Overrides fixed heights so the card expands to fit the button */
    height: auto;
    min-height: max-content;
`;
const CustomSelectWrapper = styled.div`
    position: relative;
    width: 100%;
`;

const CustomSelectButton = styled.button`
    width: 100%;
    padding: 1rem;

    border-radius: 1rem;
    border: 1px solid ${(props) => props.theme.mutedText}30;

    background: ${(props) => props.theme.cardBg};
    color: ${(props) => props.theme.text};

    display: flex;
    align-items: center;
    justify-content: space-between;

    cursor: pointer;

    font-size: 0.95rem;
    font-weight: 600;

    transition: all 0.2s ease;

    &:hover {
        border-color: ${(props) => props.theme.accent};
    }
`;
const SpeciesInput = styled.input`
    width: 100%;
    padding: 1rem;

    border-radius: 1rem;
    border: 1px solid ${(props) => props.theme.mutedText}30;

    background: ${(props) => props.theme.cardBg};
    color: ${(props) => props.theme.text};

    font-size: 0.95rem;
    font-weight: 600;

    outline: none;
    transition: all 0.2s ease;

    &:focus {
        border-color: ${(props) => props.theme.accent};
        box-shadow: 0 0 0 3px ${(props) => props.theme.accent}20;
    }

    &::placeholder {
        color: ${(props) => props.theme.mutedText};
    }
`;
const DropdownMenu = styled.div`
    position: absolute;
    top: calc(100% + 0.5rem);
    left: 0;
    right: 0;

    background: ${(props) => props.theme.cardBg};

    border-radius: 1rem;
    border: 1px solid ${(props) => props.theme.mutedText}20;

    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.08);

    z-index: 200;

    max-height: 280px;
    overflow-y: auto;
    overflow-x: hidden;

    padding: 0.4rem;

    scrollbar-width: thin;

    &::-webkit-scrollbar {
        width: 6px;
    }

    &::-webkit-scrollbar-thumb {
        background: ${(props) => props.theme.mutedText}40;
        border-radius: 999px;
    }

    &::-webkit-scrollbar-track {
        background: transparent;
    }
`;

const DropdownItem = styled.div`
    padding: 0.9rem 1rem;

    cursor: pointer;

    border-radius: 0.75rem;

    transition: all 0.15s ease;

    &:hover {
        background: ${(props) => props.theme.background};
    }
`;

const RefImage = styled.img`
    width: 100%;
    height: 100%;
    object-fit: cover;
`;

const CorrectedSpeciesBanner = styled.div`
    width: 100%;
    padding: 0.8rem 1rem;
    border-radius: 0.8rem;
    background: #e8f5e9;
    border: 1px solid #a5d6a7;
    color: #2e7d32;
    font-size: 0.75rem;
    font-weight: 700;
    margin-bottom: 1rem;
    text-align: center;

    span.scientific {
        font-style: italic;
    }
`;

export default function Identification() {
    //Prediction type
    type Prediction = {
        name: string;
        score: number;
        refs: string[];
    };

    // Image upload
    const [imageUrl, setImageUrl] = useState<string | null>(null);
    const [heatmapUrl, setHeatmapUrl] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [currentFile, setCurrentFile] = useState<File | null>(null);

    // Loading Effect
    const [predictionloading, setPredictionLoading] = useState(false);
    const [imageloading, setImageLoading] = useState(false);

    // Zoom state
    const [zoomScale, setZoomScale] = useState(1);
    const [zoomPosition, setZoomPosition] = useState({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);

    // Prediction
    const [predictions, setPredictions] = useState<Prediction[]>([]);

    // Raw image / GradCAM
    const [activeTab, setActiveTab] = useState<'raw' | 'gradcam'>('raw');

    // Result card expansion
    const [expandedIndex, setExpandedIndex] = useState<number | null>(null);

    // Modal popup
    const [selectedRef, setSelectedRef] = useState<{
        species: string;
        id: number;
        url: string;
    } | null>(null);

    // Donut chart
    const [hoveredData, setHoveredData] = useState<{
        name: string;
        percent: number;
    } | null>(null);

    const chartConfig = [
        { percent: 50, color: '#4a6741' },
        { percent: 25, color: '#7a9471' },
        { percent: 15, color: '#a3b18a' },
        { percent: 7, color: '#ccd5ae' },
        { percent: 3, color: '#e9edc9' },
    ];

    const radius = 75;
    const circumference = 2 * Math.PI * radius;
    let currentOffset = 0;
    // job tracking
    const [requestId, setRequestId] = useState<number | null>(null);
    //view history request ID from URL (if present)
    const { props } = usePage();
    const { id } = usePage().props as { id?: number };
    const isHistoryView = !!id;

    // Job failure state
    const [jobFailed, setJobFailed] = useState(false);
    const [jobErrorMessage, setJobErrorMessage] = useState<string | null>(null);

    //Human in the loop:
    const [speciesOptions, setSpeciesOptions] = useState<any[]>([]);
    const [selectedSpecies, setSelectedSpecies] = useState('');
    const [speciesQuery, setSpeciesQuery] = useState('');
    const [savingCorrection, setSavingCorrection] = useState(false);
    const [jobMeta, setJobMeta] = useState<any>(null);

    //Custom selection list
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

    //Fucntion

    // Helper to split scientific name into italicized genus/species and normal author
    function splitScientificName(fullName: string) {
        const parts = fullName.trim().split(' ');

        if (parts.length < 2) {
            return {
                scientific: fullName,
                author: '',
            };
        }

        return {
            scientific: `${parts[0]} ${parts[1]}`,
            author: parts.slice(2).join(' '),
        };
    }

    // Close dropdown when clicking outside
    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (
                dropdownRef.current &&
                !dropdownRef.current.contains(event.target as Node)
            ) {
                setDropdownOpen(false);
            }
        }

        document.addEventListener('mousedown', handleClickOutside);

        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, []);

    // On component mount, check if we're in history view and load existing request status
    useEffect(() => {
        const loadExistingRequest = async () => {
            if (!id) return;

            setPredictionLoading(true);
            try {
                const res = await fetch(`/api/identification-status/${id}`);
                const data = await res.json();

                if (
                    data.status === 'completed' ||
                    data.status === 'corrected'
                ) {
                    // 1. Use the storage link prefix for the uploaded image
                    const imageFullUrl = `/storage/${data.image_path}`;
                    setImageUrl(imageFullUrl);
                    setCurrentFile(null);

                    // 2. FIX: Use the fully-formed heatmap_url returned from your Laravel controller
                    setHeatmapUrl(data.heatmap_url);

                    setPredictions(
                        (data.predictions || []).map((p: any) => ({
                            name: p.species,
                            score: Number(p.confidence),
                            refs: getRefs(p.class_index),
                        })),
                    );
                    setJobMeta(data);
                    setActiveTab('raw');
                } else if (data.status === 'processing') {
                    setImageUrl(`/storage/${data.image_path}`);
                    setPredictionLoading(true);
                    setRequestId(data.request_id);
                } else if (data.status === 'failed') {
                    setJobFailed(true);
                    setJobErrorMessage(data.error_message || null);
                }
            } catch (err) {
                console.error('Failed to load existing identification:', err);
            } finally {
                setPredictionLoading(false);
            }
        };

        loadExistingRequest();
    }, [id]);

    // Polling effect to check job status every 2 seconds
    useEffect(() => {
        if (!requestId || !predictionloading) return;

        const interval = setInterval(async () => {
            try {
                const res = await fetch(
                    `/api/identification-status/${requestId}`,
                );
                const data = await res.json();

                if (data.status === 'completed') {
                    clearInterval(interval);

                    setPredictions(
                        data.predictions.map((p: any) => ({
                            name: p.species,
                            score: Number(p.confidence),
                            refs: getRefs(p.class_index),
                        })),
                    );

                    //setHeatmapUrl(`/storage/${data.heatmap_path}`);
                    setHeatmapUrl(data.heatmap_url);
                    setPredictionLoading(false);
                    setJobMeta(data);
                }

                if (data.status === 'failed') {
                    clearInterval(interval);
                    setPredictionLoading(false);
                    setJobFailed(true);
                    setJobErrorMessage(data.error_message || null);
                }
            } catch (err) {
                console.error(err);
            }
        }, 2000);

        return () => clearInterval(interval);
    }, [requestId, predictionloading]);

    // Reset zoom when image changes
    useEffect(() => {
        setZoomScale(1);
        setZoomPosition({ x: 0, y: 0 });
    }, [imageUrl]);

    // Load species options for human-in-the-loop dropdown
    useEffect(() => {
        async function loadSpecies() {
            try {
                const res = await fetch('/api/species-labels');
                const data = await res.json();

                setSpeciesOptions(data);

                // default selected value
                if (data.length > 0) {
                    setSelectedSpecies(data[0].species_name);
                }
            } catch (err) {
                console.error('Failed loading species labels:', err);
            }
        }

        loadSpecies();
    }, []);

    // Handle file upload
    const resolveCsrfToken = (): string => {
        const metaToken = document
            .querySelector('meta[name="csrf-token"]')
            ?.getAttribute('content')
            ?.trim();

        if (metaToken) {
            return metaToken;
        }

        const xsrfCookie = document.cookie
            .split('; ')
            .find((cookie) => cookie.startsWith('XSRF-TOKEN='))
            ?.split('=')
            .slice(1)
            .join('=');

        return xsrfCookie ? decodeURIComponent(xsrfCookie) : '';
    };

    async function handleFileSelect(
        event: React.ChangeEvent<HTMLInputElement>,
    ) {
        if (isHistoryView) return;
        const file = event.target.files?.[0];
        if (!file) return;

        setImageUrl(URL.createObjectURL(file));
        setCurrentFile(file);
        setHeatmapUrl(null); //reset previous heatmap
        setPredictionLoading(true);
        setPredictions([]);

        const formData = new FormData();
        formData.append('file', file);

        const token = resolveCsrfToken();

        try {
            const response = await fetch('/api/identify', {
                method: 'POST',
                headers: {
                    // Only attach if a token was successfully found
                    ...(token ? { 'X-CSRF-TOKEN': token } : {}),
                },
                body: formData,
                credentials: 'include',
            });

            if (!response.ok) {
                // This prevents the "Unexpected token <" crash
                const errorText = await response.text();
                console.error(
                    `Server shifted gears and errored out: ${response.status}`,
                    errorText,
                );
                return;
            }

            // start polling instead of expecting results immediately
            const data = await response.json();
            console.log('IDENTIFICATION RESPONSE:', data);
            setRequestId(data.request_id);
            console.log('POLLING REQUEST ID:', data.request_id);
            setPredictionLoading(true);
        } catch (err) {
            console.error('Identify API error:', err);
            setPredictionLoading(false);
            setImageUrl(null);
        }
    }

    async function handleConfirmSpecies() {
        if (!requestId && !id) {
            alert('No identification request found.');
            return;
        }

        const finalRequestId = requestId || id; // Use the URL ID if we're in history view

        try {
            setSavingCorrection(true);

            const response = await fetch('/api/confirm-identification', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': resolveCsrfToken(),
                },
                credentials: 'include',
                body: JSON.stringify({
                    request_id: finalRequestId,
                    corrected_species: selectedSpecies,
                }),
            });

            const data = await response.json();

            if (!response.ok) {
                console.error(data);
                alert('Failed to save correction.');
                return;
            }

            alert('Species confirmation saved successfully.');
        } catch (err) {
            console.error(err);
            alert('Error saving confirmation.');
        } finally {
            setSavingCorrection(false);
        }
    }

    function getRefs(classId: number) {
        return [
            `/sample/${classId}/1.jpg`,
            `/sample/${classId}/2.jpg`,
            `/sample/${classId}/3.jpg`,
        ];
    }

    const handleZoomIn = () => setZoomScale((prev) => Math.min(prev + 0.25, 3));
    const handleZoomOut = () =>
        setZoomScale((prev) => Math.max(prev - 0.25, 1));

    const handleMouseDown = (e: React.MouseEvent) => {
        if (zoomScale > 1) setIsDragging(true);
    };
    const handleMouseMove = (e: React.MouseEvent) => {
        if (isDragging && zoomScale > 1) {
            setZoomPosition((prev) => ({
                x: prev.x + e.movementX,
                y: prev.y + e.movementY,
            }));
        }
    };
    const handleMouseUp = () => setIsDragging(false);
    const filteredSpecies = speciesOptions.filter((species) =>
        species.species_name.toLowerCase().includes(speciesQuery.toLowerCase()),
    );
    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                <Header>
                    <h1>Species Identification</h1>
                    <p>Analyze and Save Specimen Data</p>
                </Header>

                <ContentGrid style={!imageUrl ? { flex: 1 } : undefined}>
                    <LeftColumn>
                        <Card $isColumn style={{ flex: 1, minHeight: 0 }}>
                            <TabContainer>
                                <TabButton
                                    $active={activeTab === 'gradcam'}
                                    onClick={() => setActiveTab('gradcam')}
                                >
                                    GradCAM
                                </TabButton>
                                <TabButton
                                    $active={activeTab === 'raw'}
                                    onClick={() => setActiveTab('raw')}
                                >
                                    Raw Image
                                </TabButton>
                            </TabContainer>

                            <Dropzone
                                $canClick={
                                    !isHistoryView && activeTab === 'raw'
                                }
                                $isHistoryView={isHistoryView}
                                onClick={() =>
                                    !isHistoryView &&
                                    activeTab === 'raw' &&
                                    fileInputRef.current?.click()
                                }
                            >
                                {/* Always show the file input if not history view */}
                                {!isHistoryView && (
                                    <input
                                        type="file"
                                        ref={fileInputRef}
                                        hidden
                                        onChange={handleFileSelect}
                                    />
                                )}

                                {!imageUrl ? (
                                    // No image case: show empty state
                                    <EmptyStateText>
                                        {isHistoryView
                                            ? 'No image available for this record'
                                            : activeTab === 'raw'
                                              ? '📸 Click to upload field photo'
                                              : 'No Image Selected'}
                                    </EmptyStateText>
                                ) : (
                                    // Image exists: show it with optional badge
                                    <>
                                        <ZoomControls>
                                            <ZoomButton
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleZoomIn();
                                                }}
                                                title="Zoom In"
                                                disabled={zoomScale >= 3}
                                            >
                                                +
                                            </ZoomButton>
                                            <ZoomButton
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleZoomOut();
                                                }}
                                                title="Zoom Out"
                                                disabled={zoomScale <= 1}
                                            >
                                                −
                                            </ZoomButton>
                                            <ZoomButton
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setZoomScale(1);
                                                    setZoomPosition({
                                                        x: 0,
                                                        y: 0,
                                                    });
                                                }}
                                                title="Reset Zoom"
                                                style={{
                                                    fontSize: '8px',
                                                    fontWeight: 800,
                                                }}
                                                disabled={
                                                    zoomScale === 1 &&
                                                    zoomPosition.x === 0 &&
                                                    zoomPosition.y === 0
                                                }
                                            >
                                                RESET
                                            </ZoomButton>
                                        </ZoomControls>

                                        <ImageWrapper>
                                            <PreviewImage
                                                src={
                                                    activeTab === 'gradcam'
                                                        ? (heatmapUrl ??
                                                          imageUrl)
                                                        : imageUrl
                                                }
                                                onLoad={() =>
                                                    setImageLoading(false)
                                                }
                                                style={{
                                                    display: imageloading
                                                        ? 'none'
                                                        : 'block',
                                                }}
                                                $scale={zoomScale}
                                                $x={zoomPosition.x}
                                                $y={zoomPosition.y}
                                                $isDragging={isDragging}
                                                onMouseDown={handleMouseDown}
                                                onMouseMove={handleMouseMove}
                                                onMouseUp={handleMouseUp}
                                                onMouseLeave={handleMouseUp}
                                                draggable={false}
                                            />
                                        </ImageWrapper>

                                        {isHistoryView && (
                                            <ReadOnlyBadge>
                                                <Lock size={12} /> View Only
                                            </ReadOnlyBadge>
                                        )}
                                    </>
                                )}
                            </Dropzone>
                        </Card>
                    </LeftColumn>

                    {!!imageUrl && (
                        <RightColumn>
                            {imageUrl && !predictionloading && !jobFailed && (
                                <VerificationCard $isColumn>
                                    {Boolean(jobMeta?.is_corrected) && (
                                        <CorrectedSpeciesBanner>
                                            Human corrected to:{' '}
                                            {(() => {
                                                if (!jobMeta?.corrected_species)
                                                    return null;

                                                const { scientific, author } =
                                                    splitScientificName(
                                                        jobMeta.corrected_species,
                                                    );

                                                return (
                                                    <>
                                                        <span
                                                            style={{
                                                                fontStyle:
                                                                    'italic',
                                                            }}
                                                        >
                                                            {scientific}
                                                        </span>
                                                        {author && (
                                                            <>
                                                                {' '}
                                                                <span>
                                                                    {author}
                                                                </span>
                                                            </>
                                                        )}
                                                    </>
                                                );
                                            })()}
                                        </CorrectedSpeciesBanner>
                                    )}
                                    <div>
                                        <CardHeading>
                                            Human Verification
                                        </CardHeading>
                                        <CardSubtext>
                                            Verify or correct the predicted
                                            species before saving.
                                        </CardSubtext>
                                    </div>
                                    <div ref={dropdownRef}>
                                        <CustomSelectWrapper>
                                            {/* Typing Input */}
                                            <SpeciesInput
                                                type="text"
                                                placeholder="Type or search species name..."
                                                value={speciesQuery}
                                                onChange={(e) => {
                                                    setSpeciesQuery(
                                                        e.target.value,
                                                    );
                                                    setSelectedSpecies(
                                                        e.target.value,
                                                    );
                                                }}
                                                onFocus={() =>
                                                    setDropdownOpen(true)
                                                }
                                            />

                                            {/* Dropdown Toggle */}
                                            <CustomSelectButton
                                                type="button"
                                                onClick={() =>
                                                    setDropdownOpen(
                                                        (prev) => !prev,
                                                    )
                                                }
                                                style={{ marginTop: '0.75rem' }}
                                            >
                                                <div
                                                    style={{
                                                        overflow: 'hidden',
                                                        textOverflow:
                                                            'ellipsis',
                                                    }}
                                                >
                                                    {selectedSpecies ? (
                                                        <>
                                                            <span
                                                                style={{
                                                                    fontStyle:
                                                                        'italic',
                                                                }}
                                                            >
                                                                {
                                                                    splitScientificName(
                                                                        selectedSpecies,
                                                                    ).scientific
                                                                }
                                                            </span>

                                                            {splitScientificName(
                                                                selectedSpecies,
                                                            ).author && (
                                                                <span
                                                                    style={{
                                                                        marginLeft:
                                                                            '0.35rem',
                                                                    }}
                                                                >
                                                                    {
                                                                        splitScientificName(
                                                                            selectedSpecies,
                                                                        ).author
                                                                    }
                                                                </span>
                                                            )}
                                                        </>
                                                    ) : (
                                                        <span
                                                            style={{
                                                                color: '#9ca3af',
                                                            }}
                                                        >
                                                            Select species
                                                        </span>
                                                    )}
                                                </div>

                                                <ChevronRight
                                                    size={18}
                                                    style={{
                                                        transform: dropdownOpen
                                                            ? 'rotate(90deg)'
                                                            : 'rotate(0deg)',
                                                        transition: '0.2s ease',
                                                    }}
                                                />
                                            </CustomSelectButton>

                                            {/* Dropdown */}
                                            {dropdownOpen && (
                                                <DropdownMenu>
                                                    {/* No Results */}
                                                    {filteredSpecies.length ===
                                                        0 && (
                                                        <DropdownItem
                                                            style={{
                                                                cursor: 'default',
                                                                opacity: 0.7,
                                                            }}
                                                        >
                                                            No matching species
                                                            found
                                                        </DropdownItem>
                                                    )}

                                                    {/* Results */}
                                                    {filteredSpecies.map(
                                                        (species, idx) => {
                                                            const formatted =
                                                                splitScientificName(
                                                                    species.species_name,
                                                                );

                                                            return (
                                                                <DropdownItem
                                                                    key={idx}
                                                                    onClick={() => {
                                                                        setSelectedSpecies(
                                                                            species.species_name,
                                                                        );
                                                                        setSpeciesQuery(
                                                                            species.species_name,
                                                                        );
                                                                        setDropdownOpen(
                                                                            false,
                                                                        );
                                                                    }}
                                                                >
                                                                    <span
                                                                        style={{
                                                                            fontStyle:
                                                                                'italic',
                                                                        }}
                                                                    >
                                                                        {
                                                                            formatted.scientific
                                                                        }
                                                                    </span>

                                                                    {formatted.author && (
                                                                        <span
                                                                            style={{
                                                                                marginLeft:
                                                                                    '0.35rem',
                                                                            }}
                                                                        >
                                                                            {
                                                                                formatted.author
                                                                            }
                                                                        </span>
                                                                    )}
                                                                </DropdownItem>
                                                            );
                                                        },
                                                    )}
                                                </DropdownMenu>
                                            )}
                                        </CustomSelectWrapper>
                                    </div>
                                    <ConfirmButton
                                        onClick={handleConfirmSpecies}
                                        disabled={savingCorrection}
                                    >
                                        {savingCorrection
                                            ? 'Saving...'
                                            : 'Confirm Final Species'}
                                    </ConfirmButton>
                                </VerificationCard>
                            )}

                            <ResultsList>
                                {!predictionloading &&
                                    !jobFailed &&
                                    predictions.length > 0 && (
                                        <CardHeading
                                            style={{
                                                padding: '0 5px',
                                                marginBottom: 0,
                                            }}
                                        >
                                            Top 5 Predicted Species
                                        </CardHeading>
                                    )}

                                {/* STATE 1: No image */}
                                {!imageUrl && (
                                    <div
                                        style={{
                                            textAlign: 'center',
                                            padding: '40px',
                                            color: '#9ca3af',
                                        }}
                                    >
                                        Upload an image to start identification
                                    </div>
                                )}

                                {/* STATE 2: Loading */}
                                {imageUrl && predictionloading && (
                                    <LoadingSkeleton>
                                        <SkeletonCard />
                                        <SkeletonCard />
                                        <SkeletonCard />
                                        <SkeletonCard />
                                        <SkeletonCard />
                                    </LoadingSkeleton>
                                )}

                                {/* STATE 2.5: Job failed (Stage A rejected) */}
                                {!predictionloading && jobFailed && (
                                    <InvalidImageCard>
                                        <span style={{ fontSize: '2.5rem' }}>
                                            🌿
                                        </span>
                                        <h4>Not a Plant Image</h4>
                                        <p>
                                            This image was not recognised as a
                                            herbarium specimen or plant photo.
                                            Please upload a clear image of a
                                            plant or herbarium sheet.
                                        </p>
                                        {jobErrorMessage && (
                                            <p
                                                style={{
                                                    fontSize: '0.75rem',
                                                    opacity: 0.7,
                                                    marginTop: '0.25rem',
                                                }}
                                            >
                                                {jobErrorMessage}
                                            </p>
                                        )}
                                    </InvalidImageCard>
                                )}

                                {/* STATE 3: Results */}
                                {!predictionloading &&
                                    !jobFailed &&
                                    predictions.map((res, i) => (
                                        <ResultCardContainer key={i}>
                                            <ResultMainRow
                                                onClick={() =>
                                                    setExpandedIndex(
                                                        expandedIndex === i
                                                            ? null
                                                            : i,
                                                    )
                                                }
                                            >
                                                <ToggleIcon
                                                    $isExpanded={
                                                        expandedIndex === i
                                                    }
                                                >
                                                    <ChevronRight size={20} />
                                                </ToggleIcon>

                                                <SpeciesInfo>
                                                    <h4>
                                                        Species Name &
                                                        Similarity
                                                    </h4>
                                                    <p>
                                                        {formatScientificName(
                                                            res.name,
                                                        )}
                                                    </p>
                                                    <ProgressBar
                                                        $width={res.score}
                                                    >
                                                        <div />
                                                    </ProgressBar>
                                                </SpeciesInfo>

                                                <ScoreText>
                                                    {res.score.toFixed(2)}%
                                                </ScoreText>
                                            </ResultMainRow>

                                            <ExpandedDetails
                                                $isExpanded={
                                                    expandedIndex === i
                                                }
                                            >
                                                <h5
                                                    style={{
                                                        fontSize: '9px',
                                                        textTransform:
                                                            'uppercase',
                                                        color: '#9ca3af',
                                                        margin: '0 0 5px 0',
                                                    }}
                                                >
                                                    Similar References
                                                </h5>

                                                <ReferenceGrid>
                                                    {res.refs.map(
                                                        (url, refIdx) => (
                                                            <RefSquare
                                                                key={refIdx}
                                                                onClick={(
                                                                    e,
                                                                ) => {
                                                                    e.stopPropagation();
                                                                    setSelectedRef(
                                                                        {
                                                                            species:
                                                                                res.name,
                                                                            id:
                                                                                refIdx +
                                                                                1,
                                                                            url: url,
                                                                        },
                                                                    );
                                                                }}
                                                            >
                                                                <RefImage
                                                                    src={url}
                                                                    alt={`Reference ${refIdx}`}
                                                                />
                                                                <Maximize2
                                                                    size={16}
                                                                    className="hover-icon"
                                                                />
                                                            </RefSquare>
                                                        ),
                                                    )}
                                                </ReferenceGrid>
                                            </ExpandedDetails>
                                        </ResultCardContainer>
                                    ))}
                            </ResultsList>
                        </RightColumn>
                    )}
                </ContentGrid>

                {selectedRef && (
                    <ModalOverlay onClick={() => setSelectedRef(null)}>
                        <ModalContent onClick={(e) => e.stopPropagation()}>
                            <ModalClose onClick={() => setSelectedRef(null)}>
                                <X size={20} />
                            </ModalClose>
                            <div
                                style={{
                                    width: '100%',
                                    height: '280px',
                                    background: '#f9f9f7',
                                    borderRadius: '1.5rem',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    marginBottom: '1.5rem',
                                    border: '1px solid #f3f4f6',
                                }}
                            >
                                <img
                                    src={selectedRef.url}
                                    style={{
                                        width: '100%',
                                        height: '100%',
                                        objectFit: 'contain',
                                        borderRadius: '1rem',
                                    }}
                                />
                            </div>
                            <h2
                                style={{
                                    color: '#4a6741',
                                    fontStyle: 'italic',
                                    margin: '0 0 0.5rem 0',
                                    fontSize: '1.5rem',
                                }}
                            >
                                {selectedRef.species}
                            </h2>
                            <p
                                style={{
                                    color: '#9ca3af',
                                    fontSize: '0.75rem',
                                    textTransform: 'uppercase',
                                    fontWeight: 800,
                                    letterSpacing: '0.05em',
                                }}
                            >
                                Specimen View #{selectedRef.id}
                            </p>
                        </ModalContent>
                    </ModalOverlay>
                )}
            </MainContent>
        </PageContainer>
    );
}
