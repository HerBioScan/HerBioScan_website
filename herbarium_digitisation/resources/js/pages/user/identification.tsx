import React, {
    useState,
    useRef,
    useEffect,
    useMemo,
    useDeferredValue,
} from 'react';
import styled, { keyframes } from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { formatScientificName } from '@/lib/formatScientificName';
import { UploadIconBadge } from '@/components/upload-icon-badge';
import { BackLink } from '@/components/back-link';
import { useBackTarget } from '@/hooks/use-back-target';
import { resolveXsrfCookie } from '@/lib/csrf';
import { useTranslation } from '@/lib/i18n';
import {
    ACCEPT,
    MAX_FILE_MB,
    filesFromDrop,
    filterImages,
    folderInputProps,
} from '@/lib/imageFiles';
import { toTitleCase } from '@/lib/toTitleCase';
import {
    ChevronRight,
    ChevronDown,
    X,
    Maximize2,
    Lock,
    AlertCircle,
    Info,
    RotateCcw,
    Plus,
    Minus,
} from 'lucide-react';
import { usePage, router } from '@inertiajs/react';
import {
    Card,
    CardTitle as CardHeading,
    EmptyStateText,
    MainContent,
    MutedText as CardSubtext,
    PageContainer,
    PageHeader as Header,
    PrimaryButton as ConfirmButton,
    ResetZoomButton,
    ZoomButton,
    typography,
} from '@/styles/shared';

const ContentGrid = styled.div`
    display: flex;
    align-items: stretch;
    gap: 2rem;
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

const ImageCardHeader = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.75rem;
    margin-bottom: 1rem;
`;

const ImageCardTitle = styled.h3`
    font-size: ${typography.sizes.small};
    font-weight: 800;
    color: ${(props) => props.theme.mutedText};
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin: 0;
`;

const TabContainer = styled.div`
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.25rem;
    background: ${(props) => props.theme.background};
    border: 1px solid ${(props) => props.theme.mutedText}25;
    border-radius: 0.9rem;
    flex-shrink: 0;
`;

const HeaderRightGroup = styled.div`
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
`;

const TabButton = styled.button<{ $active: boolean }>`
    padding: 0.5rem 1.1rem;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border-radius: 0.65rem;
    border: none;
    background: ${(props) =>
        props.$active ? props.theme.accent : 'transparent'};
    color: ${(props) => (props.$active ? '#ffffff' : props.theme.mutedText)};
    cursor: pointer;
    box-shadow: ${(props) =>
        props.$active ? '0 2px 6px rgba(0,0,0,0.15)' : 'none'};
    transition: all 0.2s ease-in-out;
    white-space: nowrap;

    &:hover {
        background: ${(props) =>
            props.$active ? props.theme.accent : props.theme.navHover};
        color: ${(props) => (props.$active ? '#ffffff' : props.theme.text)};
    }
`;

const InfoToggle = styled.button`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    width: 1.6rem;
    height: 1.6rem;
    border: 2px solid ${(props) => props.theme.accent};
    border-radius: 50%;
    background: ${(props) => props.theme.accent};
    color: ${(props) => props.theme.cardBg};
    cursor: pointer;
    flex-shrink: 0;
    transition: opacity 0.15s;

    &:hover,
    &[data-state='open'] {
        opacity: 0.8;
    }
`;

const TitleWithInfo = styled.div`
    display: flex;
    align-items: center;
    gap: 0.35rem;
`;

const glossaryFadeIn = keyframes`
    from {
        opacity: 0;
        transform: translateY(-4px);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
`;

const InfoBox = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 1rem 2rem;
    padding: 1.25rem;
    background: ${(props) => props.theme.cardBg};
    border: 1px solid ${(props) => props.theme.mutedText}20;
    border-radius: 1.25rem;
    animation: ${glossaryFadeIn} 0.2s ease-out;
    margin-bottom: 1.25rem;
`;

const GlossaryItem = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    font-size: ${typography.sizes.small};
    line-height: 1.5;
    color: ${(props) => props.theme.text};
`;

const GlossaryTerm = styled.span`
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: ${(props) => props.theme.accent};
`;

const HeatmapLegendBar = styled.div`
    height: 6px;
    margin-top: 0.35rem;
    border-radius: 999px;
    background: linear-gradient(
        to right,
        #2c7bb6,
        #abd9e9,
        #ffffbf,
        #fdae61,
        #d7191c
    );
`;

const HeatmapLegendLabels = styled.div`
    display: flex;
    justify-content: space-between;
    font-size: 0.85em;
    color: ${(props) => props.theme.mutedText};
`;

const Dropzone = styled.div<{
    $canClick: boolean;
    $isHistoryView?: boolean;
    $isEmpty?: boolean;
}>`
    flex: 1;
    min-height: 420px;
    background: ${(props) => props.theme.background};
    border: ${(props) => (props.$isEmpty ? '2px dashed' : '1px solid')}
        ${(props) =>
            props.$isHistoryView
                ? props.theme.mutedText + '80'
                : props.$isEmpty
                  ? props.theme.mutedText + '60'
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
        props.$isEmpty &&
        props.$canClick &&
        `
    &:hover {
      border-color: ${props.theme.accent};
      background: ${props.theme.accent}0d;
    }
  `}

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

const BatchControls = styled.div`
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-top: 0.75rem;
    font-size: 0.8rem;
    color: ${(props) => props.theme.mutedText};
`;

const BatchStrip = styled.div`
    display: flex;
    gap: 0.5rem;
    margin-top: 0.75rem;
    padding-bottom: 0.25rem;
    overflow-x: auto;
`;

const BatchThumb = styled.button<{ $active: boolean }>`
    position: relative;
    flex: 0 0 auto;
    width: 4.5rem;
    height: 4.5rem;
    padding: 0;
    border-radius: 0.6rem;
    overflow: hidden;
    cursor: pointer;
    background: ${(props) => props.theme.background};
    border: 2px solid
        ${(props) => (props.$active ? props.theme.accent : 'transparent')};

    img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }
`;

const BatchBadge = styled.span<{ $status: string }>`
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 0.1rem 0;
    font-size: 0.6rem;
    font-weight: 700;
    text-align: center;
    color: #fff;
    background: ${(props) =>
        props.$status === 'failed'
            ? '#c0392b'
            : props.$status === 'completed' || props.$status === 'corrected'
              ? '#2e8b57'
              : '#555'};
`;

const ReadOnlyBadge = styled.div`
    position: absolute;
    top: 1rem;
    right: 1rem;
    background: rgba(0, 0, 0, 0.6);
    backdrop-filter: blur(4px);
    color: white;
    font-size: ${typography.sizes.small};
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

// The zoom/pan transform is applied via inline style (not interpolated here)
// so dragging doesn't make styled-components generate a class per position.
const PreviewImage = styled.img<{
    $scale: number;
    $isDragging: boolean;
}>`
    position: absolute;
    inset: 1rem;
    width: calc(100% - 2rem);
    height: calc(100% - 2rem);
    object-fit: contain;
    border-radius: 0.5rem;
    transition: ${(props) =>
        props.$isDragging
            ? 'none'
            : 'filter 0.3s ease, transform 0.2s ease-out'};
    will-change: transform;
    cursor: ${(props) => (props.$scale > 1 ? 'grab' : 'default')};

    &:active {
        cursor: ${(props) => (props.$scale > 1 ? 'grabbing' : 'default')};
    }
`;

const EmptyUploadStack = styled.div`
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1rem;
    padding: 2rem 1.5rem;
    max-width: 48rem;
`;

const ResultsList = styled.div`
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    max-height: 24rem;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 0.25rem 0.5rem 0.25rem 0.25rem;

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
        font-size: ${typography.sizes.small};
        font-weight: 800;
        color: ${(props) => props.theme.mutedText};
        text-transform: uppercase;
        margin: 0;
    }
    p {
        font-size: ${typography.sizes.large};
        font-weight: 700;
        color: ${(props) => props.theme.text};
        margin: 2px 0;
    }
`;

const ScoreText = styled.span`
    color: ${(props) => props.theme.accent};
    font-weight: 800;
    font-size: ${typography.sizes.medium};
`;

const ExpandedDetails = styled.div<{ $isExpanded: boolean }>`
    max-height: ${(props) => (props.$isExpanded ? '600px' : '0')};
    overflow: hidden;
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

const DetailsHeading = styled.h5`
    font-size: ${typography.sizes.small};
    text-transform: uppercase;
    color: #9ca3af;
    margin: 0 0 5px 0;
`;

const TraitsSection = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    margin-top: 1rem;
`;

const TraitGroup = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
`;

const TraitCategoryLabel = styled.span`
    font-size: ${typography.sizes.small};
    font-weight: 700;
    color: ${(props) => props.theme.text};
`;

const TraitChips = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
`;

const TraitChip = styled.span`
    padding: 0.2rem 0.6rem;
    border-radius: 999px;
    font-size: ${typography.sizes.small};
    font-weight: 600;
    color: ${(props) => props.theme.accent};
    background: ${(props) => props.theme.accent}14;
    border: 1px solid ${(props) => props.theme.accent}40;
`;

const NoTraitsText = styled.p`
    font-size: ${typography.sizes.small};
    color: ${(props) => props.theme.mutedText};
    margin: 0;
`;

type Trait = { name: string; category: string | null };

// Group traits by category and strip the category prefix from each name
// (e.g. "leaf blade elliptic" under "leaf blade" -> "elliptic"), same as the
// Species page filter list.
function groupTraits(traits: Trait[]): [string, string[]][] {
    const groups = new Map<string, string[]>();
    for (const trait of traits) {
        const category = trait.category ?? 'other';
        const label =
            trait.category && trait.name.startsWith(`${trait.category} `)
                ? trait.name.slice(trait.category.length + 1)
                : trait.name;
        groups.set(category, [...(groups.get(category) ?? []), label]);
    }
    return [...groups.entries()];
}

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
    transition: color 0.2s;

    &:hover {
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
    font-size: ${typography.sizes.small};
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
        font-size: ${typography.sizes.medium};
        font-weight: 700;
        color: #991b1b;
        margin: 0;
    }

    p {
        font-size: ${typography.sizes.small};
        color: #7f1d1d;
        margin: 0;
    }
`;

const StuckJobCard = styled.div`
    background: #fffbeb;
    border: 1px solid #fcd34d;
    border-radius: 1.25rem;
    padding: 2rem 1.5rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 0.75rem;

    h4 {
        font-size: ${typography.sizes.medium};
        font-weight: 700;
        color: #92400e;
        margin: 0;
    }

    p {
        font-size: ${typography.sizes.small};
        color: #92400e;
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

const ServiceErrorBanner = styled.div`
    width: 100%;
    padding: 0.9rem 1.25rem;
    border-radius: 1rem;
    background: #fef2f2;
    border: 1px solid #fca5a5;
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    margin-bottom: 1.5rem;

    svg {
        color: #dc2626;
        flex-shrink: 0;
        margin-top: 0.15rem;
    }

    div {
        flex: 1;
    }

    h4 {
        font-size: ${typography.sizes.small};
        font-weight: 800;
        color: #991b1b;
        margin: 0 0 0.25rem;
        text-transform: uppercase;
        letter-spacing: 0.05em;
    }

    p {
        font-size: ${typography.sizes.small};
        color: #7f1d1d;
        margin: 0;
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
    flex-shrink: 0;

    /* FIX: Overrides fixed heights so the card expands to fit the button */
    height: auto;
    min-height: max-content;
`;
const ResultsCard = styled(Card)`
    gap: 1rem;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    flex: 0 0 auto;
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

    font-size: ${typography.sizes.medium};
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

    font-size: ${typography.sizes.medium};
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
    font-size: ${typography.sizes.small};
    font-weight: 700;
    margin-bottom: 1rem;
    text-align: center;

    span.scientific {
        font-style: italic;
    }
`;

const SpeciesInfoPanel = styled.div`
    width: 100%;
    padding: 0.8rem 1rem;
    border-radius: 0.8rem;
    background: ${(props) => props.theme.background};
    border: 1px solid #d1d5db;
    font-size: ${typography.sizes.small};
    line-height: 1.5;
    margin-top: 0.75rem;

    .label {
        font-weight: 700;
        margin-right: 0.3rem;
    }

    .covered {
        color: #2e7d32;
        font-weight: 700;
    }

    .not-covered {
        color: #b91c1c;
        font-weight: 700;
    }
`;

// Cap rendered dropdown rows; the full catalog can be thousands of species.
const MAX_DROPDOWN_ITEMS = 100;

type Prediction = {
    name: string;
    score: number;
    refs: string[];
    traits: Trait[];
};

function getRefs(classId: number) {
    return [
        `/sample_thumbnails/${classId}/1.jpg`,
        `/sample_thumbnails/${classId}/2.jpg`,
        `/sample_thumbnails/${classId}/3.jpg`,
    ];
}

// Map one prediction row from /api/identification-status to the card model.
const toPrediction = (p: any): Prediction => ({
    name: p.species,
    score: Number(p.confidence),
    refs: getRefs(p.class_index),
    traits: Array.isArray(p.traits) ? p.traits : [],
});

export default function Identification() {
    const { t } = useTranslation();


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
    const backTarget = useBackTarget({
        href: '/history',
        label: t('common.backTo', { page: t('nav.history') }),
    });
    const isHistoryView = !!id;
    const currentUserId = (props.auth as any)?.user?.user_id;
    const isJunior = (props.auth as any)?.user?.role === 'junior_botanist';

    // Job failure state
    const [jobFailed, setJobFailed] = useState(false);
    const [jobErrorMessage, setJobErrorMessage] = useState<string | null>(null);

    // Stuck-job retry state (job hasn't progressed in a while — likely no
    // queue worker running)
    const [retryingStuckJob, setRetryingStuckJob] = useState(false);

    // Submission-level error (POST to /api/identify failed before a request_id was issued)
    const [serviceError, setServiceError] = useState<string | null>(null);
    const [skippedNotice, setSkippedNotice] = useState<string | null>(null);

    // Batch queue (only used when more than one image is picked)
    type BatchItem = {
        file: File;
        previewUrl: string;
        requestId: number | null;
        status:
            | 'queued'
            | 'uploading'
            | 'pending'
            | 'processing'
            | 'completed'
            | 'corrected'
            | 'failed';
        error?: string;
    };
    const [batch, setBatch] = useState<BatchItem[]>([]);
    const [batchSelected, setBatchSelected] = useState<number | null>(null);

    //Human in the loop:
    const [speciesOptions, setSpeciesOptions] = useState<any[]>([]);
    const [selectedSpecies, setSelectedSpecies] = useState('');
    const [speciesQuery, setSpeciesQuery] = useState('');
    const [savingCorrection, setSavingCorrection] = useState(false);
    const [jobMeta, setJobMeta] = useState<any>(null);
    const [speciesInfo, setSpeciesInfo] = useState<any>(null);
    const [speciesInfoLoading, setSpeciesInfoLoading] = useState(false);
    const [showGlossary, setShowGlossary] = useState(false);
    const [confirmationMessage, setConfirmationMessage] = useState<
        string | null
    >(null);

    //Custom selection list
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

    //Fucntion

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

    // Load an existing request's status/result into the detail panel. Used by
    // history view and by selecting an item in the batch queue.
    const latestLoadRef = useRef<number | null>(null);
    const loadRequest = async (reqId: number) => {
        latestLoadRef.current = reqId;
        setPredictionLoading(true);
        try {
            const res = await fetch(`/api/identification-status/${reqId}`);
            const data = await res.json();

            // The user picked another queue item while this was in flight.
            if (latestLoadRef.current !== reqId) return;

            if (data.status === 'completed' || data.status === 'corrected') {
                // 1. Use the fully-formed, signed image_url returned from the Laravel model accessor
                setImageUrl(data.image_url);
                setCurrentFile(null);

                // 2. Use the fully-formed heatmap_url returned from your Laravel controller
                setHeatmapUrl(data.heatmap_url);

                setPredictions((data.predictions || []).map(toPrediction));
                setJobMeta(data);
                setActiveTab('raw');
                setPredictionLoading(false);
            } else if (
                data.status === 'processing' ||
                data.status === 'pending'
            ) {
                setImageUrl(data.image_url);
                setJobMeta(data);
                setRequestId(data.id);
                setPredictionLoading(true);
            } else if (data.status === 'failed') {
                setJobFailed(true);
                setJobErrorMessage(data.error_message || null);
                setPredictionLoading(false);
            } else {
                setPredictionLoading(false);
            }
        } catch (err) {
            console.error('Failed to load existing identification:', err);
            setPredictionLoading(false);
        }
    };

    // On component mount, check if we're in history view and load existing request status
    useEffect(() => {
        if (id) void loadRequest(id);
    }, [id]);

    // WebSocket subscription — replaces the old setInterval polling.
    // Listens for IdentificationStatusUpdated events; when the job reaches a
    // terminal state (completed/failed) it does ONE fetch to retrieve full results.
    useEffect(() => {
        if (!requestId || !predictionloading) return;

        if (!currentUserId || !window.Echo) return;

        const channel = window.Echo.private(
            `identification.user.${currentUserId}`,
        );

        channel.listen(
            '.IdentificationStatusUpdated',
            async (event: { request_id: number; status: string }) => {
                if (event.request_id !== requestId) return;

                if (event.status === 'completed' || event.status === 'failed') {
                    try {
                        const res = await fetch(
                            `/api/identification-status/${requestId}`,
                        );
                        const data = await res.json();

                        if (data.status === 'completed') {
                            setPredictions(
                                (data.predictions || []).map(toPrediction),
                            );
                            setHeatmapUrl(data.heatmap_url);
                            setPredictionLoading(false);
                            setJobMeta(data);
                        } else if (data.status === 'failed') {
                            setPredictionLoading(false);
                            setJobFailed(true);
                            setJobErrorMessage(data.error_message || null);
                        }
                    } catch (err) {
                        console.error(err);
                    }

                    window.Echo?.leave(`identification.user.${currentUserId}`);
                }
            },
        );

        return () => {
            window.Echo?.leave(`identification.user.${currentUserId}`);
        };
    }, [requestId, predictionloading]);

    // Polling fallback — covers cases where the realtime broadcast never
    // arrives (e.g. Reverb hiccup) and keeps jobMeta.is_stuck fresh so the
    // "may be stuck" banner can appear even without a websocket event.
    useEffect(() => {
        if (!requestId || !predictionloading) return;

        const interval = setInterval(async () => {
            try {
                const res = await fetch(
                    `/api/identification-status/${requestId}`,
                );
                const data = await res.json();

                if (data.status === 'completed') {
                    setPredictions((data.predictions || []).map(toPrediction));
                    setHeatmapUrl(data.heatmap_url);
                    setPredictionLoading(false);
                    setJobMeta(data);
                } else if (data.status === 'failed') {
                    setPredictionLoading(false);
                    setJobFailed(true);
                    setJobErrorMessage(data.error_message || null);
                } else {
                    setJobMeta(data);
                }
            } catch (err) {
                console.error('Polling for identification status failed:', err);
            }
        }, 15000);

        return () => clearInterval(interval);
    }, [requestId, predictionloading]);

    // Reset zoom when image changes
    useEffect(() => {
        setZoomScale(1);
        setZoomPosition({ x: 0, y: 0 });
    }, [imageUrl]);

    // Species options for the human-in-the-loop dropdown are only needed once
    // the user opens it, so load them lazily (once).
    const speciesLoadStartedRef = useRef(false);
    const ensureSpeciesLoaded = () => {
        if (speciesLoadStartedRef.current) return;
        speciesLoadStartedRef.current = true;

        fetch('/api/species-labels')
            .then((res) => res.json())
            .then((data) => setSpeciesOptions(Array.isArray(data) ? data : []))
            .catch((err) => {
                speciesLoadStartedRef.current = false;
                console.error('Failed loading species labels:', err);
            });
    };

    // Live synonym / model-coverage lookup for whatever species name is
    // currently typed or selected in the human-verification box.
    useEffect(() => {
        const name = selectedSpecies.trim();

        if (!name) {
            setSpeciesInfo(null);
            setSpeciesInfoLoading(false);
            return;
        }

        setSpeciesInfoLoading(true);

        const handle = setTimeout(async () => {
            try {
                const res = await fetch(
                    `/api/species-check?name=${encodeURIComponent(name)}`,
                );
                const data = await res.json();
                setSpeciesInfo(data);
            } catch (err) {
                console.error('Species check failed:', err);
                setSpeciesInfo(null);
            } finally {
                setSpeciesInfoLoading(false);
            }
        }, 400);

        return () => clearTimeout(handle);
    }, [selectedSpecies]);

    // Returns true if an error message looks like a microservice connectivity failure
    function isConnectivityError(msg: string | null): boolean {
        if (!msg) return false;
        const lc = msg.toLowerCase();
        return (
            lc.includes('connection failed') ||
            lc.includes('connection refused') ||
            lc.includes('failed to connect') ||
            lc.includes('curl error') ||
            lc.includes('timed out') ||
            lc.includes('service unavailable') ||
            lc.includes('unreachable') ||
            lc.includes('could not resolve host')
        );
    }

    // Block navigation while a file is uploading / being submitted
    // (before the request_id is returned). Once the job is queued the user
    // can safely leave — they will be notified via the bell.
    const batchUploading = batch.some(
        (item) => item.status === 'queued' || item.status === 'uploading',
    );
    useEffect(() => {
        const isPreSubmission =
            (predictionloading && !requestId && !isHistoryView) ||
            batchUploading;
        if (!isPreSubmission) return;

        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', handleBeforeUnload);

        const removeInertiaGuard = router.on('before', () => {
            return window.confirm(t('identification.leaveWarning'));
        });

        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
            removeInertiaGuard();
        };
    }, [predictionloading, requestId, isHistoryView, batchUploading, t]);

    // Show the selected queue item in the detail panel. Re-runs when the item's
    // request id arrives (upload finished) or its upload fails.
    const selectedItem =
        batchSelected !== null ? (batch[batchSelected] ?? null) : null;
    const selectedRequestId = selectedItem?.requestId ?? null;
    const selectedFailed = selectedItem?.status === 'failed';
    useEffect(() => {
        if (!selectedItem) return;

        resetResultState();
        setActiveTab('raw');
        setImageUrl(selectedItem.previewUrl);
        setCurrentFile(selectedItem.file);

        if (selectedItem.requestId) {
            setRequestId(selectedItem.requestId);
            void loadRequest(selectedItem.requestId);
        } else if (selectedItem.status === 'failed') {
            latestLoadRef.current = null;
            setPredictionLoading(false);
            setServiceError(selectedItem.error ?? null);
        } else {
            latestLoadRef.current = null;
            setPredictionLoading(true); // still queued / uploading
        }
    }, [batchSelected, selectedRequestId, selectedFailed]);

    // Keep the queue strip's status badges fresh. At most 10 unfinished items
    // are polled per tick (the server processes them roughly in order).
    // The interval depends only on whether anything is unfinished (not on the
    // batch itself) so status patches don't restart the timer.
    const batchRef = useRef(batch);
    batchRef.current = batch;
    const hasUnfinishedBatch = batch.some(
        (item) =>
            item.requestId !== null &&
            (item.status === 'pending' || item.status === 'processing'),
    );
    useEffect(() => {
        const unfinished = (item: BatchItem) =>
            item.requestId !== null &&
            (item.status === 'pending' || item.status === 'processing');
        if (!hasUnfinishedBatch) return;

        const interval = setInterval(async () => {
            const targets = batchRef.current.filter(unfinished).slice(0, 10);
            const results = await Promise.all(
                targets.map(async (item) => {
                    try {
                        const res = await fetch(
                            `/api/identification-status/${item.requestId}`,
                        );
                        return [item.requestId, (await res.json()).status];
                    } catch {
                        return null;
                    }
                }),
            );
            const latest = new Map(
                results.filter(Boolean) as [number, BatchItem['status']][],
            );
            setBatch((prev) =>
                prev.map((item) =>
                    item.requestId !== null && latest.has(item.requestId)
                        ? { ...item, status: latest.get(item.requestId)! }
                        : item,
                ),
            );
        }, 4000);

        return () => clearInterval(interval);
    }, [hasUnfinishedBatch]);

    // Handle file upload
    const getCsrfHeader = (): Record<string, string> => {
        const xsrfCookie = document.cookie
            .split('; ')
            .find((cookie) => cookie.startsWith('XSRF-TOKEN='))
            ?.split('=')
            .slice(1)
            .join('=');

        if (xsrfCookie) {
            return { 'X-XSRF-TOKEN': decodeURIComponent(xsrfCookie) };
        }

        const metaToken = document
            .querySelector('meta[name="csrf-token"]')
            ?.getAttribute('content')
            ?.trim();

        return metaToken ? { 'X-CSRF-TOKEN': metaToken } : {};
    };

    // Reset all prior error / result state before showing a different image.
    function resetResultState() {
        setServiceError(null);
        setJobFailed(false);
        setJobErrorMessage(null);
        setPredictions([]);
        setRequestId(null);
        setConfirmationMessage(null);
        setHeatmapUrl(null);
        setJobMeta(null);
    }

    // POST one image to /api/identify and return its request id.
    // Throws Error(message) for HTTP errors; network failures surface as TypeError.
    async function postIdentify(file: File): Promise<number> {
        const formData = new FormData();
        formData.append('file', file);

        const response = await fetch('/api/identify', {
            method: 'POST',
            headers: {
                ...getCsrfHeader(),
            },
            body: formData,
            credentials: 'include',
        });

        if (!response.ok) {
            const errorText = await response.text();
            console.error(
                `Identify endpoint returned ${response.status}`,
                errorText,
            );
            // Prefer the server's own message (e.g. storage unavailable)
            let serverError: string | null = null;
            try {
                const body = JSON.parse(errorText);
                serverError = body?.error ?? body?.errors?.file?.[0] ?? null;
            } catch {
                // non-JSON body (HTML error page) — fall back below
            }
            throw new Error(
                serverError ??
                    (response.status >= 500
                        ? t('identification.pipelineNotResponding')
                        : t('identification.submissionFailed', {
                              status: response.status,
                          })),
            );
        }

        return (await response.json()).request_id;
    }

    const uploadErrorText = (err: unknown) =>
        err instanceof TypeError
            ? t('identification.cannotReachServerCheck')
            : err instanceof Error
              ? err.message
              : t('identification.cannotReachServerCheck');

    async function submitSingle(file: File) {
        setBatch([]);
        setBatchSelected(null);
        resetResultState();

        setImageUrl(URL.createObjectURL(file));
        setCurrentFile(file);
        setPredictionLoading(true);

        try {
            setRequestId(await postIdentify(file));
            setPredictionLoading(true);
        } catch (err) {
            console.error('Identify API error:', err);
            setPredictionLoading(false);
            setImageUrl(null);
            setServiceError(uploadErrorText(err));
        }
    }

    async function submitBatch(files: File[]) {
        const items: BatchItem[] = files.map((file) => ({
            file,
            previewUrl: URL.createObjectURL(file),
            requestId: null,
            status: 'queued',
        }));
        const patch = (index: number, change: Partial<BatchItem>) =>
            setBatch((prev) =>
                prev.map((item, i) =>
                    i === index ? { ...item, ...change } : item,
                ),
            );

        setBatch(items);
        setBatchSelected(0);

        // A few uploads at a time; the server queue + FastAPI do the real work.
        let next = 0;
        const worker = async () => {
            while (next < items.length) {
                const index = next++;
                patch(index, { status: 'uploading' });
                try {
                    patch(index, {
                        requestId: await postIdentify(items[index].file),
                        status: 'pending',
                    });
                } catch (err) {
                    console.error('Identify API error:', err);
                    patch(index, {
                        status: 'failed',
                        error: uploadErrorText(err),
                    });
                }
            }
        };
        await Promise.all([worker(), worker(), worker()]);
    }

    function handleFiles(picked: File[]) {
        if (isHistoryView) return;
        const { accepted, skipped, oversized } = filterImages(picked);

        if (accepted.length === 0) {
            if (oversized > 0) {
                setServiceError(
                    t('identification.filesTooLarge', {
                        n: oversized,
                        mb: MAX_FILE_MB,
                    }),
                );
            } else if (skipped > 0) {
                setServiceError(
                    t('identification.noImagesInSelection', { n: skipped }),
                );
            }
            return;
        }

        if (oversized > 0) {
            setSkippedNotice(
                t('identification.filesTooLarge', {
                    n: oversized,
                    mb: MAX_FILE_MB,
                }),
            );
        } else if (skipped > 0) {
            setSkippedNotice(
                t('identification.nonImagesSkipped', { n: skipped }),
            );
        } else {
            setSkippedNotice(null);
        }

        void (accepted.length === 1
            ? submitSingle(accepted[0])
            : submitBatch(accepted));
    }

    function handleFileSelect(event: React.ChangeEvent<HTMLInputElement>) {
        handleFiles(event.target.files ? Array.from(event.target.files) : []);
        // Reset so picking the same files/folder again re-fires onChange.
        event.target.value = '';
    }

    async function handleDrop(event: React.DragEvent<HTMLElement>) {
        event.preventDefault();
        if (isHistoryView || activeTab !== 'raw') return;
        handleFiles(await filesFromDrop(event.dataTransfer));
    }

    async function handleConfirmSpecies() {
        if (!requestId && !id) {
            alert(t('identification.noRequest'));
            return;
        }

        const finalRequestId = requestId || id; // Use the URL ID if we're in history view

        try {
            setSavingCorrection(true);

            const response = await fetch('/api/confirm-identification', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...getCsrfHeader(),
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
                alert(data?.error || t('identification.saveCorrectionFailed'));
                return;
            }

            setConfirmationMessage(
                data?.message || t('identification.confirmationSaved'),
            );
            setJobMeta((prev: any) => ({
                ...(prev || {}),
                is_corrected: true,
                corrected_species: data?.species ?? prev?.corrected_species,
                correction_note: data?.note ?? prev?.correction_note,
            }));
        } catch (err) {
            console.error(err);
            alert(t('identification.saveConfirmationError'));
        } finally {
            setSavingCorrection(false);
        }
    }

    async function handleRetryStuckJob() {
        if (!requestId) return;

        setRetryingStuckJob(true);
        try {
            const response = await fetch(`/api/identify/${requestId}/retry`, {
                method: 'POST',
                headers: {
                    ...getCsrfHeader(),
                },
                credentials: 'include',
            });

            const data = await response.json();

            if (!response.ok) {
                alert(data?.error || t('identification.retryFailed'));
                return;
            }

            setJobFailed(false);
            setJobErrorMessage(null);
            setPredictions([]);
            setJobMeta(null);
            setConfirmationMessage(null);
            setPredictionLoading(true);
            setRequestId(data.request_id);
        } catch (err) {
            console.error('Retry failed:', err);
            alert(t('identification.cannotReachServer'));
        } finally {
            setRetryingStuckJob(false);
        }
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
    const deferredQuery = useDeferredValue(speciesQuery);
    const lowerSpeciesOptions = useMemo(
        () =>
            speciesOptions.map((species) => ({
                species,
                lower: String(species.species_name).toLowerCase(),
            })),
        [speciesOptions],
    );
    const { filteredSpecies, hasMoreSpecies } = useMemo(() => {
        const q = deferredQuery.toLowerCase();
        const matches = lowerSpeciesOptions.filter((o) => o.lower.includes(q));
        return {
            filteredSpecies: matches
                .slice(0, MAX_DROPDOWN_ITEMS)
                .map((o) => o.species),
            hasMoreSpecies: matches.length > MAX_DROPDOWN_ITEMS,
        };
    }, [lowerSpeciesOptions, deferredQuery]);
    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                {id !== undefined && (
                    <BackLink
                        href={backTarget.href}
                        style={{ marginBottom: '0.5rem' }}
                    >
                        {backTarget.label}
                    </BackLink>
                )}
                <Header>
                    <h1>{t('identification.title')}</h1>
                    <p>{t('identification.subtitle')}</p>
                </Header>
                {serviceError && (
                    <ServiceErrorBanner>
                        <AlertCircle size={18} />
                        <div>
                            <h4>{t('identification.serviceUnavailable')}</h4>
                            <p>{serviceError}</p>
                        </div>
                    </ServiceErrorBanner>
                )}

                <ContentGrid style={!imageUrl ? { flex: 1 } : undefined}>
                    <LeftColumn>
                        <Card $isColumn style={{ flex: 1, minHeight: 0 }}>
                            <ImageCardHeader>
                                <TitleWithInfo>
                                    <ImageCardTitle>
                                        {t('identification.uploadImage')}
                                    </ImageCardTitle>
                                </TitleWithInfo>
                                <HeaderRightGroup>
                                    <TabContainer>
                                        <TabButton
                                            $active={activeTab === 'raw'}
                                            onClick={() => setActiveTab('raw')}
                                        >
                                            {t('identification.rawImage')}
                                        </TabButton>
                                        <TabButton
                                            $active={activeTab === 'gradcam'}
                                            onClick={() =>
                                                setActiveTab('gradcam')
                                            }
                                        >
                                            {t('identification.gradcam')}
                                        </TabButton>
                                    </TabContainer>

                                    <InfoToggle
                                        type="button"
                                        aria-label={t(
                                            showGlossary
                                                ? 'identification.hideExplanation'
                                                : 'identification.whatDoTheseMean',
                                        )}
                                        title={t(
                                            showGlossary
                                                ? 'identification.hideExplanation'
                                                : 'identification.whatDoTheseMean',
                                        )}
                                        aria-expanded={showGlossary}
                                        data-state={
                                            showGlossary ? 'open' : 'closed'
                                        }
                                        onClick={() =>
                                            setShowGlossary((v) => !v)
                                        }
                                    >
                                        <Info size={16} />
                                    </InfoToggle>
                                </HeaderRightGroup>
                            </ImageCardHeader>

                            {showGlossary && (
                                <InfoBox>
                                    <GlossaryItem>
                                        <GlossaryTerm>
                                            {t('identification.rawImage')}
                                        </GlossaryTerm>
                                        <span>
                                            {t('identification.rawImageBody')}
                                        </span>
                                    </GlossaryItem>
                                    <GlossaryItem>
                                        <GlossaryTerm>
                                            {t('identification.gradcam')}
                                        </GlossaryTerm>
                                        <span>
                                            {t('identification.gradcamBody')}
                                        </span>
                                        <HeatmapLegendBar />
                                        <HeatmapLegendLabels>
                                            <span>
                                                {t(
                                                    'identification.lowInfluence',
                                                )}
                                            </span>
                                            <span>
                                                {t(
                                                    'identification.highInfluence',
                                                )}
                                            </span>
                                        </HeatmapLegendLabels>
                                    </GlossaryItem>
                                </InfoBox>
                            )}

                            <Dropzone
                                $canClick={
                                    !isHistoryView && activeTab === 'raw'
                                }
                                $isHistoryView={isHistoryView}
                                $isEmpty={!imageUrl && !isHistoryView}
                                onClick={() =>
                                    !isHistoryView &&
                                    activeTab === 'raw' &&
                                    fileInputRef.current?.click()
                                }
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={(e) => void handleDrop(e)}
                            >
                                {/* Always show the file input if not history view */}
                                {!isHistoryView && (
                                    <input
                                        type="file"
                                        ref={fileInputRef}
                                        hidden
                                        accept={ACCEPT}
                                        multiple
                                        onChange={handleFileSelect}
                                    />
                                )}

                                {!imageUrl ? (
                                    // No image case: show empty state
                                    isHistoryView || activeTab !== 'raw' ? (
                                        <EmptyStateText>
                                            {isHistoryView
                                                ? t(
                                                      'identification.noImageRecord',
                                                  )
                                                : t(
                                                      'identification.noImageSelected',
                                                  )}
                                        </EmptyStateText>
                                    ) : (
                                        <EmptyUploadStack>
                                            <UploadIconBadge />
                                            <EmptyStateText>
                                                {t(
                                                    'identification.clickToUpload',
                                                )}
                                            </EmptyStateText>
                                        </EmptyUploadStack>
                                    )
                                ) : (
                                    // Image exists: show it with optional badge
                                    <>
                                        <ZoomControls>
                                            <ZoomButton
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleZoomIn();
                                                }}
                                                title={t(
                                                    'identification.zoomIn',
                                                )}
                                                disabled={zoomScale >= 3}
                                            >
                                                <Plus size={14} />
                                            </ZoomButton>
                                            <ZoomButton
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleZoomOut();
                                                }}
                                                title={t(
                                                    'identification.zoomOut',
                                                )}
                                                disabled={zoomScale <= 1}
                                            >
                                                <Minus size={14} />
                                            </ZoomButton>
                                            <ResetZoomButton
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setZoomScale(1);
                                                    setZoomPosition({
                                                        x: 0,
                                                        y: 0,
                                                    });
                                                }}
                                                title={t(
                                                    'identification.resetZoom',
                                                )}
                                                aria-label={t(
                                                    'identification.resetZoom',
                                                )}
                                                disabled={
                                                    zoomScale === 1 &&
                                                    zoomPosition.x === 0 &&
                                                    zoomPosition.y === 0
                                                }
                                            >
                                                <RotateCcw size={14} />
                                            </ResetZoomButton>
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
                                                    transform: `translate(${zoomPosition.x}px, ${zoomPosition.y}px) scale(${zoomScale})`,
                                                }}
                                                $scale={zoomScale}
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
                                                <Lock size={12} />{' '}
                                                {t('identification.viewOnly')}
                                            </ReadOnlyBadge>
                                        )}
                                    </>
                                )}
                            </Dropzone>

                            {!isHistoryView && skippedNotice && (
                                <BatchControls>
                                    <span>{skippedNotice}</span>
                                </BatchControls>
                            )}

                            {batch.length > 1 && (
                                <BatchStrip>
                                    {batch.map((item, i) => (
                                        <BatchThumb
                                            key={i}
                                            type="button"
                                            $active={batchSelected === i}
                                            title={item.error ?? item.file.name}
                                            onClick={() => setBatchSelected(i)}
                                        >
                                            <img
                                                src={item.previewUrl}
                                                alt={item.file.name}
                                                loading="lazy"
                                                decoding="async"
                                            />
                                            <BatchBadge $status={item.status}>
                                                {t(
                                                    `identification.batchStatus.${item.status}`,
                                                )}
                                            </BatchBadge>
                                        </BatchThumb>
                                    ))}
                                </BatchStrip>
                            )}
                        </Card>
                    </LeftColumn>

                    {!!imageUrl && (
                        <RightColumn>
                            <ResultsCard $isColumn>
                                {!predictionloading &&
                                    !jobFailed &&
                                    predictions.length > 0 && (
                                        <CardHeading
                                            style={{ marginBottom: 0 }}
                                        >
                                            {t('identification.top5')}
                                        </CardHeading>
                                    )}
                                <ResultsList>
                                    {/* STATE 1: No image */}
                                    {!imageUrl && (
                                        <div
                                            style={{
                                                textAlign: 'center',
                                                padding: '40px',
                                                color: '#9ca3af',
                                            }}
                                        >
                                            {t('identification.uploadToStart')}
                                        </div>
                                    )}

                                    {/* STATE 2: Loading */}
                                    {imageUrl &&
                                        predictionloading &&
                                        !jobMeta?.is_stuck && (
                                            <LoadingSkeleton>
                                                <SkeletonCard />
                                                <SkeletonCard />
                                                <SkeletonCard />
                                                <SkeletonCard />
                                                <SkeletonCard />
                                            </LoadingSkeleton>
                                        )}

                                    {/* STATE 2 (stuck): no progress in a while — likely no queue worker running */}
                                    {imageUrl &&
                                        predictionloading &&
                                        jobMeta?.is_stuck && (
                                            <StuckJobCard>
                                                <span
                                                    style={{
                                                        fontSize:
                                                            typography.sizes
                                                                .xlarge,
                                                    }}
                                                >
                                                    ⏳
                                                </span>
                                                <h4>
                                                    {t(
                                                        'identification.noProgress',
                                                    )}
                                                </h4>
                                                <p>
                                                    {t(
                                                        'identification.stuckBody',
                                                    )}
                                                </p>
                                                {jobMeta?.user_id ===
                                                currentUserId ? (
                                                    <ConfirmButton
                                                        onClick={
                                                            handleRetryStuckJob
                                                        }
                                                        disabled={
                                                            retryingStuckJob
                                                        }
                                                    >
                                                        {retryingStuckJob
                                                            ? t(
                                                                  'identification.retrying',
                                                              )
                                                            : t(
                                                                  'identification.retry',
                                                              )}
                                                    </ConfirmButton>
                                                ) : (
                                                    <p
                                                        style={{
                                                            fontSize:
                                                                typography.sizes
                                                                    .small,
                                                            opacity: 0.7,
                                                        }}
                                                    >
                                                        {t(
                                                            'identification.onlySubmitter',
                                                        )}
                                                    </p>
                                                )}
                                            </StuckJobCard>
                                        )}

                                    {/* STATE 2.5: Job failed */}
                                    {!predictionloading &&
                                        jobFailed &&
                                        (isConnectivityError(
                                            jobErrorMessage,
                                        ) ? (
                                            <InvalidImageCard>
                                                <span
                                                    style={{
                                                        fontSize:
                                                            typography.sizes
                                                                .xlarge,
                                                    }}
                                                >
                                                </span>
                                                <h4>
                                                    {t(
                                                        'identification.serviceUnavailableTitle',
                                                    )}
                                                </h4>
                                                <p>
                                                    {t(
                                                        'identification.serviceUnavailableBody',
                                                    )}
                                                </p>
                                                {jobErrorMessage && (
                                                    <p
                                                        style={{
                                                            fontSize:
                                                                typography.sizes
                                                                    .small,
                                                            opacity: 0.7,
                                                            marginTop:
                                                                '0.25rem',
                                                        }}
                                                    >
                                                        {jobErrorMessage}
                                                    </p>
                                                )}
                                            </InvalidImageCard>
                                        ) : (
                                            <InvalidImageCard>
                                                <span
                                                    style={{
                                                        fontSize:
                                                            typography.sizes
                                                                .xlarge,
                                                    }}
                                                >
                                                </span>
                                                <h4>
                                                    {t(
                                                        'identification.notPlantTitle',
                                                    )}
                                                </h4>
                                                <p>
                                                    {t(
                                                        'identification.notPlantBody',
                                                    )}
                                                </p>
                                                {jobErrorMessage && (
                                                    <p
                                                        style={{
                                                            fontSize:
                                                                typography.sizes
                                                                    .small,
                                                            opacity: 0.7,
                                                            marginTop:
                                                                '0.25rem',
                                                        }}
                                                    >
                                                        {jobErrorMessage}
                                                    </p>
                                                )}
                                            </InvalidImageCard>
                                        ))}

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
                                                        <ChevronRight
                                                            size={20}
                                                        />
                                                    </ToggleIcon>

                                                    <SpeciesInfo>
                                                        <h4>
                                                            {t(
                                                                'identification.nameAndSimilarity',
                                                            )}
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
                                                    <DetailsHeading>
                                                        {t(
                                                            'identification.similarReferences',
                                                        )}
                                                    </DetailsHeading>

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
                                                                        src={
                                                                            url
                                                                        }
                                                                        alt={t(
                                                                            'identification.referenceAlt',
                                                                            {
                                                                                n: refIdx,
                                                                            },
                                                                        )}
                                                                        onError={(
                                                                            e,
                                                                        ) => {
                                                                            const square =
                                                                                e
                                                                                    .currentTarget
                                                                                    .parentElement;
                                                                            if (
                                                                                square
                                                                            )
                                                                                square.style.display =
                                                                                    'none';
                                                                        }}
                                                                    />
                                                                    <Maximize2
                                                                        size={
                                                                            16
                                                                        }
                                                                        className="hover-icon"
                                                                    />
                                                                </RefSquare>
                                                            ),
                                                        )}
                                                    </ReferenceGrid>

                                                    <TraitsSection>
                                                        <DetailsHeading>
                                                            {t(
                                                                'identification.morphologicalTraits',
                                                            )}
                                                        </DetailsHeading>
                                                        {res.traits.length ===
                                                        0 ? (
                                                            <NoTraitsText>
                                                                {t(
                                                                    'identification.noTraits',
                                                                )}
                                                            </NoTraitsText>
                                                        ) : (
                                                            groupTraits(
                                                                res.traits,
                                                            ).map(
                                                                ([
                                                                    category,
                                                                    labels,
                                                                ]) => (
                                                                    <TraitGroup
                                                                        key={
                                                                            category
                                                                        }
                                                                    >
                                                                        <TraitCategoryLabel>
                                                                            {toTitleCase(
                                                                                category,
                                                                            )}
                                                                        </TraitCategoryLabel>
                                                                        <TraitChips>
                                                                            {labels.map(
                                                                                (
                                                                                    label,
                                                                                ) => (
                                                                                    <TraitChip
                                                                                        key={
                                                                                            label
                                                                                        }
                                                                                    >
                                                                                        {toTitleCase(
                                                                                            label,
                                                                                        )}
                                                                                    </TraitChip>
                                                                                ),
                                                                            )}
                                                                        </TraitChips>
                                                                    </TraitGroup>
                                                                ),
                                                            )
                                                        )}
                                                    </TraitsSection>
                                                </ExpandedDetails>
                                            </ResultCardContainer>
                                        ))}
                                </ResultsList>
                            </ResultsCard>

                            {imageUrl &&
                                !predictionloading &&
                                !jobFailed &&
                                !jobMeta?.is_shared && (
                                    <VerificationCard $isColumn>
                                        {Boolean(jobMeta?.is_corrected) && (
                                            <CorrectedSpeciesBanner>
                                                {confirmationMessage ? (
                                                    confirmationMessage
                                                ) : (
                                                    <>
                                                        {t(
                                                            'identification.humanCorrectedTo',
                                                        )}{' '}
                                                        {jobMeta?.corrected_species
                                                            ? formatScientificName(
                                                                  jobMeta.corrected_species,
                                                              )
                                                            : null}
                                                    </>
                                                )}
                                            </CorrectedSpeciesBanner>
                                        )}
                                        <div>
                                            <CardHeading>
                                                {t(
                                                    'identification.humanVerification',
                                                )}
                                            </CardHeading>
                                            <CardSubtext>
                                                {t(
                                                    'identification.verifySubtitle',
                                                )}
                                            </CardSubtext>
                                        </div>
                                        <div ref={dropdownRef}>
                                            <CustomSelectWrapper>
                                                {/* Typing Input */}
                                                <SpeciesInput
                                                    type="text"
                                                    placeholder={t(
                                                        'identification.searchPlaceholder',
                                                    )}
                                                    value={speciesQuery}
                                                    onChange={(e) => {
                                                        setSpeciesQuery(
                                                            e.target.value,
                                                        );
                                                        setSelectedSpecies(
                                                            e.target.value,
                                                        );
                                                    }}
                                                    onFocus={() => {
                                                        ensureSpeciesLoaded();
                                                        setDropdownOpen(true);
                                                    }}
                                                />

                                                {/* Dropdown Toggle */}
                                                <CustomSelectButton
                                                    type="button"
                                                    onClick={() => {
                                                        ensureSpeciesLoaded();
                                                        setDropdownOpen(
                                                            (prev) => !prev,
                                                        );
                                                    }}
                                                    style={{
                                                        marginTop: '0.75rem',
                                                    }}
                                                >
                                                    <div
                                                        style={{
                                                            overflow: 'hidden',
                                                            textOverflow:
                                                                'ellipsis',
                                                        }}
                                                    >
                                                        {selectedSpecies ? (
                                                            formatScientificName(
                                                                selectedSpecies,
                                                            )
                                                        ) : (
                                                            <span
                                                                style={{
                                                                    color: '#9ca3af',
                                                                }}
                                                            >
                                                                {t(
                                                                    'identification.selectSpecies',
                                                                )}
                                                            </span>
                                                        )}
                                                    </div>

                                                    <ChevronRight
                                                        size={18}
                                                        style={{
                                                            transform:
                                                                dropdownOpen
                                                                    ? 'rotate(90deg)'
                                                                    : 'rotate(0deg)',
                                                            transition:
                                                                '0.2s ease',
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
                                                                {t(
                                                                    'identification.noMatchingSpecies',
                                                                )}
                                                            </DropdownItem>
                                                        )}

                                                        {/* Results */}
                                                        {filteredSpecies.map(
                                                            (species, idx) => (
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
                                                                    {formatScientificName(
                                                                        species.species_name,
                                                                    )}
                                                                </DropdownItem>
                                                            ),
                                                        )}

                                                        {hasMoreSpecies && (
                                                            <DropdownItem
                                                                style={{
                                                                    cursor: 'default',
                                                                    opacity: 0.6,
                                                                }}
                                                            >
                                                                {t(
                                                                    'identification.keepTypingToNarrow',
                                                                )}
                                                            </DropdownItem>
                                                        )}
                                                    </DropdownMenu>
                                                )}
                                            </CustomSelectWrapper>
                                        </div>
                                        {speciesInfoLoading &&
                                            Boolean(selectedSpecies.trim()) && (
                                                <SpeciesInfoPanel>
                                                    {t(
                                                        'identification.checkingSpecies',
                                                    )}
                                                </SpeciesInfoPanel>
                                            )}
                                        {!speciesInfoLoading &&
                                            speciesInfo &&
                                            !speciesInfo.found && (
                                                <SpeciesInfoPanel>
                                                    {t(
                                                        'identification.notRecognized',
                                                    )}
                                                </SpeciesInfoPanel>
                                            )}
                                        {!speciesInfoLoading &&
                                            speciesInfo?.found &&
                                            speciesInfo.matches?.[0] &&
                                            (() => {
                                                const match =
                                                    speciesInfo.matches[0];
                                                return (
                                                    <SpeciesInfoPanel>
                                                        {match.status ===
                                                            'SYNONYM' && (
                                                            <div>
                                                                <span className="label">
                                                                    {t(
                                                                        'identification.synonymOf',
                                                                    )}
                                                                </span>
                                                                {formatScientificName(
                                                                    match
                                                                        .accepted_name?.[0]
                                                                        ?.scientific_name ||
                                                                        t(
                                                                            'identification.unknown',
                                                                        ),
                                                                )}{' '}
                                                                {
                                                                    match
                                                                        .accepted_name?.[0]
                                                                        ?.authorship
                                                                }
                                                            </div>
                                                        )}
                                                        {match.status ===
                                                            'ACCEPTED' && (
                                                            <div>
                                                                <span className="label">
                                                                    {t(
                                                                        'identification.acceptedName',
                                                                    )}
                                                                </span>
                                                                {formatScientificName(
                                                                    match.scientific_name,
                                                                )}{' '}
                                                                {
                                                                    match.authorship
                                                                }
                                                            </div>
                                                        )}
                                                        {match.status ===
                                                            'UNPLACED' && (
                                                            <div>
                                                                <span className="label">
                                                                    {t(
                                                                        'identification.recognizedName',
                                                                    )}
                                                                </span>{' '}
                                                                {t(
                                                                    'identification.unplaced',
                                                                )}
                                                            </div>
                                                        )}
                                                        {match.synonyms
                                                            ?.length > 0 && (
                                                            <div>
                                                                <span className="label">
                                                                    {t(
                                                                        'identification.otherSynonyms',
                                                                    )}
                                                                </span>
                                                                {match.synonyms
                                                                    .map(
                                                                        (
                                                                            s: any,
                                                                        ) =>
                                                                            s.scientific_name,
                                                                    )
                                                                    .join(', ')}
                                                            </div>
                                                        )}
                                                        <div>
                                                            <span className="label">
                                                                {t(
                                                                    'identification.modelCoverage',
                                                                )}
                                                            </span>
                                                            {match.model_covered ? (
                                                                <span className="covered">
                                                                    {t(
                                                                        'identification.covered',
                                                                        {
                                                                            id: match.model_class_id,
                                                                        },
                                                                    )}
                                                                </span>
                                                            ) : (
                                                                <span className="not-covered">
                                                                    {t(
                                                                        'identification.notCovered',
                                                                    )}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </SpeciesInfoPanel>
                                                );
                                            })()}
                                        <ConfirmButton
                                            onClick={handleConfirmSpecies}
                                            disabled={
                                                savingCorrection ||
                                                (isJunior &&
                                                    Boolean(
                                                        jobMeta?.is_corrected,
                                                    ))
                                            }
                                            title={
                                                isJunior &&
                                                jobMeta?.is_corrected
                                                    ? t(
                                                          'identification.confirmedLocked',
                                                      )
                                                    : undefined
                                            }
                                        >
                                            {savingCorrection
                                                ? t('identification.saving')
                                                : t(
                                                      'identification.confirmFinal',
                                                  )}
                                        </ConfirmButton>
                                        {isJunior &&
                                            Boolean(jobMeta?.is_corrected) && (
                                                <p>
                                                    {t(
                                                        'identification.confirmedLocked',
                                                    )}
                                                </p>
                                            )}
                                    </VerificationCard>
                                )}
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
                                    margin: '0 0 0.5rem 0',
                                    fontSize: typography.sizes.large,
                                }}
                            >
                                {formatScientificName(selectedRef.species)}
                            </h2>
                            <p
                                style={{
                                    color: '#9ca3af',
                                    fontSize: typography.sizes.small,
                                    textTransform: 'uppercase',
                                    fontWeight: 800,
                                    letterSpacing: '0.05em',
                                }}
                            >
                                {t('identification.specimenView', {
                                    id: selectedRef.id,
                                })}
                            </p>
                        </ModalContent>
                    </ModalOverlay>
                )}
                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
