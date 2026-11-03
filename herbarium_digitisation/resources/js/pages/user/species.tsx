import { Link, router, usePage } from '@inertiajs/react';
import { ChevronDown, ChevronUp, Info, LayoutGrid, List as ListIcon, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { Pagination } from '@/components/pagination';
import { RangeSlider, RangeSliderValue } from '@/components/RangeSlider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatScientificName } from '@/lib/formatScientificName';
import { useTranslation } from '@/lib/i18n';
import { imageNotFoundPlaceholder } from '@/lib/utils';
import {
    PageContainer,
    MainContent,
    PageHeader as Header,
    PillCount,
    HistoryCard,
    CardTitleArea,
    CardImageStage,
    FilterBar,
    FilterPill,
    EmptyStateText,
    StatusBadge,
    typography,
    SearchClearButton,
    SearchSuggestionList,
    SearchSuggestionItem,
    SearchSuggestionName,
    SearchSuggestionMeta,
} from '@/styles/shared';
import type { StatusTone } from '@/styles/shared';

// Must match SpeciesController::PAGE_SIZE - grid view asks the server for one
// page at a time; list view asks for everything (up to MAX_PER_PAGE) instead.
const PAGE_SIZE = 10;
const LIST_VIEW_PER_PAGE = 1000;

type ComponentType = 'whole_leaf' | 'blade' | 'petiole';

const COMPONENT_TYPES: { value: ComponentType }[] = [
    { value: 'whole_leaf' },
    { value: 'blade' },
    { value: 'petiole' },
];

interface MeasurementAverage {
    count: number;
    avg_perimeter: number;
    avg_area: number;
    avg_aspect_ratio: number;
}

interface SpeciesGalleryItem {
    plant_id: number;
    scientific_name: string;
    sample_sheet_image_path: string | null;
    sample_field_photo_path: string | null;
    thumbnail_url: string | null;
    sheets_count: number;
    measurements: Partial<Record<ComponentType, MeasurementAverage>>;
    attribute_ids: number[];
}

interface SpeciesAttribute {
    attribute_id: number;
    name: string;
    category: string | null;
    species_count: number;
}

interface SpecimenItem {
    sheet_id: number;
    plant_id: number | null;
    scientific_name: string;
    collector_name: string | null;
    locality: string | null;
    country: string | null;
    collection_date: string | null;
    thumbnail_url: string | null;
    created_at: string;
    uploaded_by_user_id: number | null;
    uploaded_by_name: string | null;
    last_annotated_at: string | null;
    last_annotated_by_name: string | null;
    review_status: 'pending' | 'draft' | 'saved';
}

interface PageMeta {
    page: number;
    perPage: number;
    total: number;
    totalPages: number;
}

type MeasurementField = 'avg_perimeter' | 'avg_area' | 'avg_aspect_ratio';

type MeasurementBounds = Partial<Record<string, Partial<Record<MeasurementField, { min: number; max: number }>>>>;

interface SpeciesPageProps {
    species: SpeciesGalleryItem[];
    speciesMeta: PageMeta;
    specimens: SpecimenItem[];
    specimensMeta: PageMeta;
    attributes: SpeciesAttribute[];
    // plant_id -> attribute ids, used to work out which filter combinations exist.
    speciesAttributeMap?: Record<string, number[]>;
    measurementBounds: MeasurementBounds;
    auth?: { user?: { user_id: number } | null };
}

type CatalogMode = 'species' | 'specimens';

const MEASUREMENT_FIELDS: { field: MeasurementField; unit: string; step: number }[] = [
    { field: 'avg_perimeter', unit: 'cm', step: 0.1 },
    { field: 'avg_area', unit: 'cm²', step: 0.1 },
    { field: 'avg_aspect_ratio', unit: '', step: 0.01 },
];

const FALLBACK_BOUNDS: RangeSliderValue = { min: 0, max: 1 };

// Short, plain-language glosses for the measurement target and each
// morphological-attribute category, shown in a click-to-reveal panel next to
// the filter heading so non-botanists can tell what the terms below it mean.
// Each entry is an intro line plus one term/meaning pair per line.
interface TraitInfoData {
    intro: string;
    items: { term: string; meaning: string }[];
}

const TARGET_INFO: TraitInfoData = {
    intro: 'Which part of the leaf the measurements below are based on:',
    items: [
        { term: 'Whole Leaf', meaning: 'blade + petiole together' },
        { term: 'Blade', meaning: 'the flat leafy part only' },
        { term: 'Petiole', meaning: 'the stalk only' },
        { term: 'Aspect Ratio', meaning: 'length ÷ width — higher means a longer, narrower leaf' },
    ],
};

const TRAIT_INFO: Record<string, TraitInfoData> = {
    habit: {
        intro: 'How tall the tree grows relative to the forest canopy:',
        items: [
            { term: 'Canopy', meaning: 'the upper leafy layer formed by the crowns of forest trees' },
            { term: 'Emergent Tree', meaning: 'rises above the canopy' },
            { term: 'Main Canopy Tree', meaning: 'part of the main canopy layer' },
        ],
    },
    'leaf texture': {
        intro: 'How thick and stiff the leaf feels:',
        items: [
            { term: 'Chartaceous', meaning: 'thin, paper-like' },
            { term: 'Coriaceous', meaning: 'leathery' },
            { term: 'Thickly Coriaceous', meaning: 'very thick and leathery' },
            { term: 'Thinly Coriaceous', meaning: 'thin but leathery' },
        ],
    },
    'leaf surface': {
        intro: "What the leaf's surface looks like:",
        items: [
            { term: 'Bullate', meaning: 'puckered or blistered' },
            { term: 'Concave', meaning: 'curves inward' },
            { term: 'Corrugated', meaning: 'ridged or wrinkled' },
            { term: 'Flat', meaning: 'smooth and flat' },
            { term: 'Folded Between Veins', meaning: 'pleated between the veins' },
            { term: 'Shiny', meaning: 'glossy' },
            { term: 'Undulate', meaning: 'wavy' },
        ],
    },
    'leaf blade': {
        intro: 'The overall outline shape of the leaf:',
        items: [
            { term: 'Elliptic', meaning: 'oval, widest in the middle' },
            { term: 'Lanceolate', meaning: 'narrow and pointed, like a lance' },
            { term: 'Oblong', meaning: 'longer than wide, with parallel sides' },
            { term: 'Obovate', meaning: 'egg-shaped, wider toward the tip' },
            { term: 'Ovate', meaning: 'egg-shaped, wider toward the base' },
            { term: 'Suborbicular', meaning: 'nearly circular' },
        ],
    },
    'leaf base': {
        intro: "The shape of the leaf's base, where it meets the stalk:",
        items: [
            { term: 'Cordate', meaning: 'heart-shaped' },
            { term: 'Cuneate', meaning: 'tapering to a point' },
            { term: 'Obtuse', meaning: 'blunt or rounded' },
            { term: 'Subcordate', meaning: 'slightly heart-shaped' },
            { term: 'Subpeltate', meaning: 'stalk attaches near, not at, the edge' },
        ],
    },
    'leaf apex': {
        intro: 'The shape of the leaf tip:',
        items: [
            { term: 'Acuminate', meaning: 'tapering to a long point' },
            { term: 'Acute', meaning: 'sharply pointed' },
            { term: 'Cuspidate', meaning: 'ending in a short, sharp spine' },
            { term: 'Obtuse', meaning: 'blunt or rounded' },
            { term: 'Retuse', meaning: 'slightly notched' },
            { term: 'Subacute', meaning: 'somewhat pointed' },
        ],
    },
    'leaf margin': {
        intro: "The shape of the leaf's edge:",
        items: [
            { term: 'Revolute', meaning: 'curled under' },
            { term: 'Sinuate', meaning: 'wavy' },
            { term: 'Straight', meaning: 'flat, even edge' },
            { term: 'Undulate', meaning: 'gently wavy' },
        ],
    },
    midrib: {
        intro: 'How the central vein (midrib) sits on the leaf surface:',
        items: [
            { term: 'Elevated Above', meaning: 'raised on the top surface' },
            { term: 'Flat Above', meaning: 'level with the top surface' },
            { term: 'Prominent Below', meaning: 'raised on the underside' },
            { term: 'Sunken Above', meaning: 'set in a groove on top' },
        ],
    },
    'lateral veins': {
        intro: 'The side veins branching off the midrib:',
        items: [
            { term: 'Ascending', meaning: 'angled upward toward the tip' },
            { term: 'Dense', meaning: 'closely spaced' },
            { term: 'Forming Intramarginal Vein', meaning: 'joining into a vein running near the edge' },
            { term: 'Prominent Below', meaning: 'raised on the underside' },
            { term: 'Spreading', meaning: 'angled outward' },
            { term: 'Sunken Above', meaning: 'set in a groove on top' },
            { term: 'Well-Spaced', meaning: 'evenly spaced apart' },
        ],
    },
    'intercostal venation': {
        intro: 'The fine network of veins between the side veins:',
        items: [
            { term: 'Dense', meaning: 'tightly packed' },
            { term: 'Elevated', meaning: 'raised above the surface' },
            { term: 'Obscure', meaning: 'faint, hard to see' },
            { term: 'Scalariform', meaning: 'ladder-like, with parallel crossbars' },
            { term: 'Subreticulate', meaning: 'forming a loose net pattern' },
        ],
    },
    petiole: {
        intro: 'The leaf stalk connecting it to the stem:',
        items: [
            { term: 'Articulated', meaning: 'has a joint or swelling where it meets the leaf' },
            { term: 'Geniculate', meaning: 'bent like a knee' },
            { term: 'Rugose', meaning: 'wrinkled' },
            { term: 'Slender', meaning: 'thin' },
            { term: 'Stout', meaning: 'thick and sturdy' },
        ],
    },
};

type FieldRanges = Record<MeasurementField, RangeSliderValue>;
type OrganRanges = Record<ComponentType, FieldRanges>;

const SpeciesGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
    gap: 1.5rem;
`;

const SpeciesCardTitleArea = styled(CardTitleArea)`
    h3 {
        /* padding-top (0.5rem, from the base h3 rule) is inside this box
           (box-sizing: border-box), so it must be added on top of the 2
           lines (2 * 1.3 line-height = 2.6em) or the second line gets
           clipped short and visually collides with the content below. */
        height: calc(2.6em + 0.5rem);
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        word-break: break-word;
    }
`;

// Reserved footer row so every card has the same height whether or not it has
// measurements / metadata to show.
const CardMetaSlot = styled.div`
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 2.6rem;
    margin-top: 0.35rem;
    font-size: ${typography.sizes.small};
    line-height: 1.35;
    opacity: 0.75;
`;

const MutedPlaceholder = styled.span`
    opacity: 0.6;
    font-size: 0.75rem;
    font-weight: 400;
    font-style: italic;
`;

const CardImagePreview = styled.img`
    width: 100%;
    height: 100%;
    object-fit: contain;
`;

const OrganTrack = styled.div`
    display: flex;
    width: 100%;
    box-sizing: border-box;
    align-items: center;
    gap: 0.2rem;
    padding: 0.25rem;
    background: ${(p) => p.theme.background};
    border: 1px solid ${(p) => p.theme.mutedText}25;
    border-radius: 0.9rem;
`;

const OrganButton = styled.button<{ $active: boolean }>`
    display: inline-flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    gap: 0.3rem;
    padding: 0.45rem 0.4rem;
    font-size: 0.8rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    border-radius: 0.65rem;
    border: none;
    background: ${(p) => (p.$active ? p.theme.accent : 'transparent')};
    color: ${(p) => (p.$active ? '#ffffff' : p.theme.mutedText)};
    cursor: pointer;
    box-shadow: ${(p) => (p.$active ? '0 2px 6px rgba(0,0,0,0.15)' : 'none')};
    transition: all 0.2s ease-in-out;
    white-space: nowrap;

    &:hover {
        background: ${(p) => (p.$active ? p.theme.accent : p.theme.navHover)};
        color: ${(p) => (p.$active ? '#ffffff' : p.theme.text)};
    }
`;

const ResetButton = styled.button`
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.4rem 0.5rem;
    border: none;
    background: none;
    color: ${(p) => p.theme.mutedText};
    font-size: ${typography.sizes.small};
    font-weight: 700;
    cursor: pointer;
    transition: color 0.2s;

    &:hover {
        color: ${(p) => p.theme.accent};
    }
`;

const MeasurementSlidersGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 1rem 2.5rem;
`;

const AttributeCategory = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
`;

const AttributeCategoryLabel = styled.span`
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: ${(p) => p.theme.mutedText};
`;

const HeadingRow = styled.div`
    display: flex;
    align-items: center;
    gap: 0.35rem;
`;

const InfoIconButton = styled.button`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    width: 1.15rem;
    height: 1.15rem;
    border: 1px solid ${(p) => p.theme.accent}60;
    border-radius: 50%;
    background: ${(p) => p.theme.accent}18;
    color: ${(p) => p.theme.accent};
    cursor: pointer;
    flex-shrink: 0;

    &:hover,
    &[data-state='open'] {
        background: ${(p) => p.theme.accent};
        color: ${(p) => p.theme.cardBg};
    }
`;

const TraitInfoPanel = styled.div`
    margin: -0.15rem 0 0;
    padding: 0.6rem 0.75rem;
    border-radius: 0.5rem;
    background: ${(p) => p.theme.accent}12;
    border: 1px solid ${(p) => p.theme.accent}30;
    color: ${(p) => p.theme.text};
    font-size: ${typography.sizes.small};
    line-height: 1.45;
`;

const TraitInfoIntro = styled.p`
    margin: 0 0 0.4rem;
`;

const TraitInfoList = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
`;

const TraitInfoItem = styled.p`
    margin: 0;

    strong {
        font-weight: 700;
    }
`;

function TraitInfoButton({ open, onClick, label }: { open: boolean; onClick: () => void; label: string }) {
    return (
        <InfoIconButton
            type="button"
            aria-label={label}
            aria-expanded={open}
            data-state={open ? 'open' : 'closed'}
            onClick={onClick}
        >
            <Info size={14} />
        </InfoIconButton>
    );
}

function TraitInfoContent({ data }: { data: TraitInfoData }) {
    return (
        <TraitInfoPanel>
            <TraitInfoIntro>{data.intro}</TraitInfoIntro>
            <TraitInfoList>
                {data.items.map((item) => (
                    <TraitInfoItem key={item.term}>
                        <strong>{item.term}:</strong> {item.meaning}
                    </TraitInfoItem>
                ))}
            </TraitInfoList>
        </TraitInfoPanel>
    );
}

const DrawerOverlay = styled.div<{ $open: boolean }>`
    position: fixed;
    inset: 0;
    z-index: 55;
    background: rgba(0, 0, 0, 0.5);
    opacity: ${(p) => (p.$open ? 1 : 0)};
    visibility: ${(p) => (p.$open ? 'visible' : 'hidden')};
    transition: opacity 0.25s ease, visibility 0.25s;
`;

const DrawerPanel = styled.aside<{ $open: boolean }>`
    position: fixed;
    top: 0;
    right: 0;
    z-index: 60;
    display: flex;
    flex-direction: column;
    width: min(24rem, 100vw);
    height: 100vh;
    background: ${(p) => p.theme.cardBg};
    border-left: 1px solid ${(p) => p.theme.mutedText}30;
    box-shadow: -12px 0 32px rgba(0, 0, 0, 0.12);
    transform: translateX(${(p) => (p.$open ? '0' : '100%')});
    visibility: ${(p) => (p.$open ? 'visible' : 'hidden')};
    transition: transform 0.25s ease, visibility 0.25s;
`;

const DrawerHeader = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 1.1rem 1.25rem;
    border-bottom: 1px solid ${(p) => p.theme.mutedText}20;

    h2 {
        margin: 0;
        font-size: ${typography.sizes.medium};
        font-weight: 800;
        color: ${(p) => p.theme.text};
    }
`;

const DrawerIconButton = styled.button`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.35rem;
    border: none;
    border-radius: 0.5rem;
    background: none;
    color: ${(p) => p.theme.mutedText};
    cursor: pointer;

    &:hover {
        color: ${(p) => p.theme.accent};
        background: ${(p) => p.theme.navHover};
    }
`;

const DrawerBody = styled.div`
    flex: 1;
    overflow-y: auto;
    padding: 0.5rem 1.25rem 1.25rem;
`;

const DrawerSection = styled.section`
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: 1rem 0;
    border-bottom: 1px solid ${(p) => p.theme.mutedText}20;

    &:last-child {
        border-bottom: none;
    }
`;

const DrawerFooter = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.9rem 1.25rem;
    border-top: 1px solid ${(p) => p.theme.mutedText}20;
    background: ${(p) => p.theme.cardBg};
`;

const ApplyButton = styled.button`
    padding: 0.55rem 1.1rem;
    border: none;
    border-radius: 0.65rem;
    background: ${(p) => p.theme.accent};
    color: #ffffff;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    cursor: pointer;

    &:hover {
        filter: brightness(0.92);
    }
`;

const SectionToggle = styled.button`
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    gap: 0.5rem;
    padding: 0;
    border: none;
    background: none;
    cursor: pointer;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: ${(p) => p.theme.text};

    &:hover {
        color: ${(p) => p.theme.accent};
    }
`;

// Category title (habit, leaf blade, ...) - heavier and darker than the pills
// beneath it, with an accent bar so each group reads as its own block.
const AttributeGroupHeading = styled.h3`
    margin: 0;
    padding-left: 0.6rem;
    border-left: 3px solid ${(p) => p.theme.accent};
    font-size: ${typography.sizes.medium};
    font-weight: 800;
    text-transform: capitalize;
    letter-spacing: 0.01em;
    color: ${(p) => p.theme.text};
`;

const CategoryToggle = styled.button`
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex: 1;
    gap: 0.5rem;
    padding: 0;
    border: none;
    background: none;
    cursor: pointer;
    text-align: left;
    color: ${(p) => p.theme.text};

    &:hover h3 {
        color: ${(p) => p.theme.accent};
    }
`;

// One trait value per row: same height, indicator on the left, count on the right.
const AttributeList = styled.ul`
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
`;

const AttributeRow = styled.button<{ $active: boolean; $unavailable?: boolean }>`
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    min-height: 2.25rem;
    padding: 0.4rem 0.75rem;
    border: 1px solid ${(p) => (p.$active ? p.theme.accent : p.theme.background)};
    border-radius: 0.5rem;
    background: ${(p) => (p.$active ? `${p.theme.accent}18` : p.theme.cardBg)};
    color: ${(p) => (p.$active ? p.theme.text : p.theme.mutedText)};
    font-size: ${typography.sizes.small};
    font-weight: 600;
    text-align: left;
    cursor: pointer;
    transition: all 0.18s ease;

    &:hover:not(:disabled) {
        border-color: ${(p) => p.theme.accent};
        color: ${(p) => p.theme.text};
    }

    ${(p) =>
        p.$unavailable &&
        `
        opacity: 0.4;
        cursor: not-allowed;
        border-style: dashed;
    `}
`;

const AttributeIndicator = styled.span<{ $active: boolean }>`
    flex: none;
    width: 0.9rem;
    height: 0.9rem;
    border-radius: 50%;
    border: 2px solid ${(p) => (p.$active ? p.theme.accent : p.theme.mutedText)};
    background: ${(p) => (p.$active ? p.theme.accent : 'transparent')};
    box-shadow: ${(p) => (p.$active ? `inset 0 0 0 2px ${p.theme.cardBg}` : 'none')};
`;

const AttributeRowLabel = styled.span`
    flex: 1;
    min-width: 0;
`;

const toTitleCase = (s: string) =>
    s.replace(/\p{L}[\p{L}\p{N}']*/gu, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());

const Toolbar = styled.div`
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 1rem;
    margin-bottom: 2rem;
`;

const SearchBar = styled.div`
    display: flex;
    align-items: stretch;
    gap: 0.5rem;
    max-width: 30rem;
    flex: 1;
`;

const SearchInputWrap = styled.div`
    position: relative;
    flex: 1;

    .search-icon {
        position: absolute;
        top: 50%;
        left: 0.9rem;
        transform: translateY(-50%);
        color: ${(p) => p.theme.mutedText};
    }
`;

const SearchInput = styled.input`
    width: 100%;
    box-sizing: border-box;
    padding: 0.65rem 2.25rem 0.65rem 2.5rem;
    border-radius: 0.75rem;
    border: 1px solid ${(p) => p.theme.mutedText}30;
    background: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    font-size: ${typography.sizes.medium};

    &:focus {
        outline: none;
        border-color: ${(p) => p.theme.accent};
    }
`;

const ListScrollArea = styled.div`
    max-height: 70vh;
    overflow-y: auto;
    border: 1px solid ${(p) => p.theme.mutedText}20;
    border-radius: 1rem;
    margin-bottom: 3rem;
`;

const ListTable = styled.table`
    width: 100%;
    border-collapse: collapse;
    font-size: ${typography.sizes.small};
`;

const ListTh = styled.th`
    text-align: left;
    padding: 0.6rem 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: ${(p) => p.theme.mutedText};
    border-bottom: 2px solid ${(p) => p.theme.background};
    position: sticky;
    top: 0;
    background: ${(p) => p.theme.cardBg};
`;

const ListTd = styled.td`
    padding: 0.65rem 0.75rem;
    color: ${(p) => p.theme.text};
    border-bottom: 1px solid ${(p) => p.theme.background};
    vertical-align: middle;
`;

const ListRow = styled.tr`
    cursor: pointer;

    &:nth-child(odd) td {
        background: ${(p) => p.theme.accent}0a;
    }

    &:hover td {
        background: ${(p) => p.theme.accent}30 !important;
    }
`;

const ThumbTooltipImg = styled.img`
    width: 160px;
    height: 120px;
    object-fit: contain;
    display: block;
    border-radius: 0.5rem;
`;

function formatMeasurementValue(value: number, unit: string) {
    return `${value}${unit ? ` ${unit}` : ''}`;
}

// Only send ranges that actually narrow a field below its full bounds, so the
// backend (and the URL) only carries filters the user actually set.
function activeRangesParam(ranges: OrganRanges, bounds: OrganRanges) {
    const out: Record<string, Record<string, { min: number; max: number }>> = {};

    COMPONENT_TYPES.forEach(({ value: organ }) => {
        MEASUREMENT_FIELDS.forEach(({ field }) => {
            const r = ranges[organ][field];
            const b = bounds[organ][field];
            if (r.min > b.min || r.max < b.max) {
                out[organ] = out[organ] ?? {};
                out[organ][field] = { min: r.min, max: r.max };
            }
        });
    });

    return out;
}

function parseRangesParam(raw: string | null): Partial<Record<string, Partial<Record<MeasurementField, { min: number; max: number }>>>> | null {
    if (!raw) return null;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function MeasurementSummary({ avg }: { avg?: MeasurementAverage }) {
    const { t } = useTranslation();
    if (!avg) return <MutedPlaceholder>{t('species.noMeasurementsShort')}</MutedPlaceholder>;
    return (
        <span>
            {t('species.fields.avg_area')}: {formatMeasurementValue(avg.avg_area, 'cm²')} · {t('species.fields.avg_perimeter')}: {formatMeasurementValue(avg.avg_perimeter, 'cm')} · {t('species.summaryAr')}: {avg.avg_aspect_ratio}
        </span>
    );
}

export default function SpeciesGalleryPage() {
    const {
        species,
        speciesMeta,
        specimens,
        specimensMeta,
        attributes = [],
        speciesAttributeMap,
        measurementBounds,
        auth,
    } = usePage().props as unknown as SpeciesPageProps;
    const { t } = useTranslation();
    const currentUserId = auth?.user?.user_id ?? null;
    const initialParams = useMemo(
        () => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search)),
        [],
    );
    const [catalogMode, setCatalogMode] = useState<CatalogMode>(() =>
        initialParams?.get('tab') === 'specimens' ? 'specimens' : 'species',
    );
    const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
    const [query, setQuery] = useState(() => initialParams?.get('q') ?? '');
    // The query last sent to the server; search is live, debounced in an
    // effect below so every keystroke doesn't fire its own round-trip.
    const [appliedQuery, setAppliedQuery] = useState(() => initialParams?.get('q') ?? '');
    const [isSuggestionsOpen, setIsSuggestionsOpen] = useState(false);
    const searchWrapRef = useRef<HTMLDivElement>(null);
    const [mineOnly, setMineOnly] = useState(() => initialParams?.get('mine') === '1');
    const [componentType, setComponentType] = useState<ComponentType>('whole_leaf');
    const [selectedAttributes, setSelectedAttributes] = useState<Set<number>>(() => {
        const raw = initialParams?.get('attrs');
        if (!raw) return new Set();
        return new Set(raw.split(',').map(Number).filter((n) => !Number.isNaN(n)));
    });
    const [attributesOpen, setAttributesOpen] = useState(true);
    const [measurementsOpen, setMeasurementsOpen] = useState(true);
    const [openTraitInfo, setOpenTraitInfo] = useState<Set<string>>(new Set());
    const toggleTraitInfo = (key: string) =>
        setOpenTraitInfo((prev) => {
            const next = new Set(prev);
            next.has(key) ? next.delete(key) : next.add(key);
            return next;
        });
    const [openCategories, setOpenCategories] = useState<Set<string>>(new Set());
    const toggleCategory = (key: string) =>
        setOpenCategories((prev) => {
            const next = new Set(prev);
            next.has(key) ? next.delete(key) : next.add(key);
            return next;
        });
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [draftAttributes, setDraftAttributes] = useState<Set<number>>(() => new Set());
    const closeButtonRef = useRef<HTMLButtonElement>(null);
    // Set when we were sent here from the annotation editor's "Save & Update
    // Sheet" / "Save Draft" actions, so the just-saved specimen is easy to
    // find again instead of landing on an unremarkable list.
    const [highlightSheetId] = useState<number | null>(() => {
        const raw = initialParams?.get('highlight');
        return raw ? Number(raw) : null;
    });
    const [showSavedBanner] = useState(() => initialParams?.get('saved') === '1');

    useEffect(() => {
        if (!initialParams?.has('saved') && !initialParams?.has('highlight')) return;
        const url = new URL(window.location.href);
        url.searchParams.delete('saved');
        url.searchParams.delete('highlight');
        window.history.replaceState({}, '', url.toString());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Global min/max across every species (not just the current filtered page),
    // computed server-side so the sliders' full range stays stable while filtering.
    const boundsByOrgan = useMemo(() => {
        const result = {} as OrganRanges;

        COMPONENT_TYPES.forEach(({ value: organ }) => {
            const bounds = {} as FieldRanges;

            MEASUREMENT_FIELDS.forEach(({ field }) => {
                bounds[field] = measurementBounds[organ]?.[field] ?? { ...FALLBACK_BOUNDS };
            });

            result[organ] = bounds;
        });

        return result;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [measurementBounds]);

    // Reconstruct an active range filter from the URL (e.g. after a refresh)
    // so the drawer reflects what the server actually filtered by.
    const initialRanges = useMemo(() => {
        const parsed = parseRangesParam(initialParams?.get('ranges') ?? null);
        if (!parsed) return boundsByOrgan;

        const merged = { ...boundsByOrgan };
        (Object.keys(parsed) as ComponentType[]).forEach((organ) => {
            if (!merged[organ]) return;
            merged[organ] = { ...merged[organ], ...parsed[organ] };
        });
        return merged;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const [rangesByOrgan, setRangesByOrgan] = useState(initialRanges);
    const [draftRanges, setDraftRanges] = useState(initialRanges);

    const activeFieldsByOrgan = useMemo(() => {
        const result = {} as Record<ComponentType, MeasurementField[]>;

        COMPONENT_TYPES.forEach(({ value: organ }) => {
            result[organ] = MEASUREMENT_FIELDS.map(({ field }) => field).filter(
                (field) =>
                    rangesByOrgan[organ][field].min > boundsByOrgan[organ][field].min ||
                    rangesByOrgan[organ][field].max < boundsByOrgan[organ][field].max,
            );
        });

        return result;
    }, [rangesByOrgan, boundsByOrgan]);

    // Fires a server round-trip carrying the full current filter set (GET
    // requests aren't incremental) plus whatever this call wants to change.
    // Each caller passes the NEW value of whatever it just changed, rather
    // than relying on state that may not have re-rendered yet.
    const navigate = (overrides: {
        tab?: CatalogMode;
        q?: string;
        mine?: boolean;
        attrs?: number[];
        ranges?: OrganRanges;
        page?: number;
        viewMode?: 'grid' | 'list';
    }) => {
        const tab = overrides.tab ?? catalogMode;
        const vm = overrides.viewMode ?? viewMode;
        const attrs = overrides.attrs ?? Array.from(selectedAttributes);
        const ranges = overrides.ranges ?? rangesByOrgan;
        const mine = overrides.mine ?? mineOnly;
        const q = overrides.q ?? query;
        const page = overrides.page ?? 1;

        const params: Record<string, string | number> = {
            tab,
            page,
            per_page: vm === 'list' ? LIST_VIEW_PER_PAGE : PAGE_SIZE,
        };
        if (q) params.q = q;

        if (tab === 'species') {
            if (attrs.length) params.attrs = attrs.join(',');
            const rangesParam = activeRangesParam(ranges, boundsByOrgan);
            if (Object.keys(rangesParam).length) params.ranges = JSON.stringify(rangesParam);
        } else if (mine) {
            params.mine = 1;
        }

        router.get('/species', params, { preserveState: true, preserveScroll: true, replace: true });
    };

    const submitSearch = (value: string = query) => {
        const q = value.trim();
        if (q === appliedQuery) return;
        setAppliedQuery(q);
        navigate({ q, page: 1 });
    };

    const clearSearch = () => {
        setQuery('');
        setIsSuggestionsOpen(false);
        submitSearch('');
    };

    // Live search: debounce keystrokes into one round-trip instead of
    // firing a request per character.
    useEffect(() => {
        const handle = setTimeout(() => submitSearch(query), 400);
        return () => clearTimeout(handle);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [query]);

    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (searchWrapRef.current && !searchWrapRef.current.contains(event.target as Node)) {
                setIsSuggestionsOpen(false);
            }
        }
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // Quick-jump suggestions, drawn from the current page's already-loaded
    // rows (the catalog itself is server-paginated, so this isn't a search
    // over the full dataset — it's a shortcut to a result already on screen).
    const searchSuggestions = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return [];

        if (catalogMode === 'species') {
            return species
                .filter((s) => s.scientific_name.toLowerCase().includes(q))
                .slice(0, 8)
                .map((s) => ({
                    key: s.plant_id,
                    label: formatScientificName(s.scientific_name),
                    meta: `${t('species.table.digitisedRecords')}: ${s.sheets_count}`,
                    onSelect: () => router.get(`/species/${s.plant_id}`),
                }));
        }

        return specimens
            .filter((s) => s.scientific_name.toLowerCase().includes(q))
            .slice(0, 8)
            .map((s) => ({
                key: s.sheet_id,
                label: formatScientificName(s.scientific_name),
                meta: [s.collector_name, s.locality, s.country].filter(Boolean).join(' · '),
                onSelect: () => router.get(`/plant-details?sheet_id=${s.sheet_id}`),
            }));
    }, [query, catalogMode, species, specimens, t]);

    const formatBound = (n: number) => Number(n.toFixed(2));

    const activeMeasurementChips = useMemo(
        () =>
            COMPONENT_TYPES.flatMap(({ value: organ }) =>
                activeFieldsByOrgan[organ].map((field) => {
                    const unit = MEASUREMENT_FIELDS.find((f) => f.field === field)?.unit ?? '';
                    const range = rangesByOrgan[organ][field];
                    return {
                        organ,
                        field,
                        label: `${t(`species.organs.${organ}`)} · ${t(`species.fields.${field}`)}: ${formatBound(range.min)}–${formatBound(range.max)}${unit ? ` ${unit}` : ''}`,
                    };
                }),
            ),
        [activeFieldsByOrgan, rangesByOrgan, t],
    );

    const resetMeasurement = (organ: ComponentType, field: MeasurementField) => {
        const next = { ...rangesByOrgan, [organ]: { ...rangesByOrgan[organ], [field]: boundsByOrgan[organ][field] } };
        setRangesByOrgan(next);
        navigate({ ranges: next, page: 1 });
    };

    const attributesByCategory = useMemo(() => {
        const groups = new Map<string, SpeciesAttribute[]>();
        attributes.forEach((a) => {
            const key = a.category ?? 'other';
            groups.set(key, [...(groups.get(key) ?? []), a]);
        });
        return Array.from(groups.entries());
    }, [attributes]);

    // Faceted availability for the drawer. Mirrors the server filter: OR within
    // a category, AND across categories (uncategorised attributes are their own
    // group). An unselected attribute is available only if some species that
    // satisfies every OTHER category's selection also has it; its own category
    // is left out so siblings stay clickable for switching/widening.
    const { availableAttributeIds, matchCount } = useMemo(() => {
        const groupOf = new Map<number, string>();
        attributes.forEach((a) => groupOf.set(a.attribute_id, a.category ?? `__uncategorised:${a.attribute_id}`));

        const speciesSets = Object.values(speciesAttributeMap ?? {}).map((ids) => new Set(ids));

        const selectedByGroup = new Map<string, number[]>();
        draftAttributes.forEach((id) => {
            const g = groupOf.get(id);
            if (g !== undefined) selectedByGroup.set(g, [...(selectedByGroup.get(g) ?? []), id]);
        });

        const matches = (set: Set<number>, ignoreGroup?: string) => {
            for (const [g, ids] of selectedByGroup) {
                if (g !== ignoreGroup && !ids.some((id) => set.has(id))) return false;
            }
            return true;
        };

        const available = new Set<number>();
        attributes.forEach((a) => {
            const g = groupOf.get(a.attribute_id)!;
            if (draftAttributes.has(a.attribute_id) || speciesSets.some((s) => s.has(a.attribute_id) && matches(s, g))) {
                available.add(a.attribute_id);
            }
        });

        return {
            availableAttributeIds: available,
            matchCount: speciesSets.filter((s) => matches(s)).length,
        };
    }, [attributes, speciesAttributeMap, draftAttributes]);

    const selectedAttributeList = useMemo(
        () => attributes.filter((a) => selectedAttributes.has(a.attribute_id)),
        [attributes, selectedAttributes],
    );

    const activeFilterCount =
        selectedAttributes.size + COMPONENT_TYPES.reduce((n, { value }) => n + activeFieldsByOrgan[value].length, 0);

    const drawerVisible = drawerOpen && catalogMode === 'species';

    // The drawer edits draft copies; they only reach the live filters on Apply.
    const openDrawer = () => {
        setDraftRanges(rangesByOrgan);
        setDraftAttributes(new Set(selectedAttributes));
        setDrawerOpen(true);
    };

    const applyDrawer = () => {
        setRangesByOrgan(draftRanges);
        setSelectedAttributes(new Set(draftAttributes));
        setDrawerOpen(false);
        navigate({ ranges: draftRanges, attrs: Array.from(draftAttributes), page: 1 });
    };

    const resetAll = () => {
        setRangesByOrgan(boundsByOrgan);
        setDraftRanges(boundsByOrgan);
        setSelectedAttributes(new Set());
        setDraftAttributes(new Set());
        navigate({ ranges: boundsByOrgan, attrs: [], page: 1 });
    };

    const toggleDraftAttribute = (id: number) => {
        setDraftAttributes((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    useEffect(() => {
        if (!drawerVisible) return;
        closeButtonRef.current?.focus();
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setDrawerOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [drawerVisible]);

    // Lock page scroll behind the drawer, same as the annotation page's panel.
    useEffect(() => {
        if (!drawerVisible) return;
        const original = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = original;
        };
    }, [drawerVisible]);

    const toggleAttribute = (id: number) => {
        const next = new Set(selectedAttributes);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        setSelectedAttributes(next);
        navigate({ attrs: Array.from(next), page: 1 });
    };

    // species/specimens are now exactly the current filtered+paginated page
    // from the server (see SpeciesController::paginatedSpecies/paginatedSpecimens);
    // speciesMeta/specimensMeta carry the page/total info the UI needs.

    const reviewStatusBadge = (s: SpecimenItem): { label: string; tone: StatusTone; title: string } => {
        if (s.review_status === 'draft') {
            return {
                label: t('species.reviewStatus.draft'),
                tone: 'warn',
                title: t('species.reviewStatus.draftTitle'),
            };
        }

        if (s.review_status === 'saved') {
            return {
                label: t('species.reviewStatus.saved'),
                tone: 'info',
                title: `${t('species.reviewStatus.saved')}${
                    s.last_annotated_by_name ? ` ${t('species.reviewStatus.by', { name: s.last_annotated_by_name })}` : ''
                } ${t('species.reviewStatus.on', { date: new Date(s.last_annotated_at!).toLocaleDateString() })}`,
            };
        }

        return {
            label: t('species.reviewStatus.pending'),
            tone: 'neutral',
            title: t('species.reviewStatus.pendingTitle'),
        };
    };

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                <Header>
                    <h1>{t('species.title')}</h1>
                    <p>
                        {catalogMode === 'species'
                            ? viewMode === 'grid'
                                ? t('species.showingRange', {
                                      from: species.length ? (speciesMeta.page - 1) * speciesMeta.perPage + 1 : 0,
                                      to: (speciesMeta.page - 1) * speciesMeta.perPage + species.length,
                                      total: speciesMeta.total,
                                  })
                                : t('species.showingAll', {
                                      shown: species.length,
                                      total: speciesMeta.total,
                                  })
                            : viewMode === 'grid'
                              ? t('species.showingRangeSpecimens', {
                                    from: specimens.length ? (specimensMeta.page - 1) * specimensMeta.perPage + 1 : 0,
                                    to: (specimensMeta.page - 1) * specimensMeta.perPage + specimens.length,
                                    total: specimensMeta.total,
                                })
                              : t('species.showingAllSpecimens', {
                                    shown: specimens.length,
                                    total: specimensMeta.total,
                                })}
                    </p>
                </Header>

                {showSavedBanner && (
                    <div
                        style={{
                            margin: '0 0 1.5rem',
                            padding: '0.65rem 0.9rem',
                            borderRadius: '0.6rem',
                            background: '#d1fae5',
                            color: '#065f46',
                            fontWeight: 700,
                            fontSize: typography.sizes.small,
                        }}
                    >
                        Annotation saved — the updated specimen is highlighted below.
                    </div>
                )}

                <FilterBar style={{ marginBottom: '1.5rem' }}>
                    <FilterPill
                        $active={catalogMode === 'species'}
                        onClick={() => {
                            setCatalogMode('species');
                            navigate({ tab: 'species', page: 1 });
                        }}
                    >
                        By Species
                    </FilterPill>
                    <FilterPill
                        $active={catalogMode === 'specimens'}
                        onClick={() => {
                            setCatalogMode('specimens');
                            navigate({ tab: 'specimens', page: 1 });
                        }}
                    >
                        By Specimen
                    </FilterPill>
                </FilterBar>

                <Toolbar>
                    <SearchBar role="search">
                        <SearchInputWrap ref={searchWrapRef}>
                            <Search size={16} className="search-icon" />
                            <SearchInput
                                type="text"
                                placeholder={
                                    catalogMode === 'species'
                                        ? t('species.searchPlaceholder')
                                        : t('species.searchPlaceholderSpecimens')
                                }
                                value={query}
                                onFocus={() => setIsSuggestionsOpen(true)}
                                onChange={(e) => {
                                    setQuery(e.target.value);
                                    setIsSuggestionsOpen(true);
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        submitSearch(query);
                                        setIsSuggestionsOpen(false);
                                    } else if (e.key === 'Escape') {
                                        setIsSuggestionsOpen(false);
                                    }
                                }}
                            />
                            {query && (
                                <SearchClearButton type="button" onClick={clearSearch} aria-label={t('species.clearSearch')}>
                                    <X size={14} />
                                </SearchClearButton>
                            )}

                            {isSuggestionsOpen && searchSuggestions.length > 0 && (
                                <SearchSuggestionList>
                                    {searchSuggestions.map((s) => (
                                        <SearchSuggestionItem
                                            key={s.key}
                                            onClick={() => {
                                                setIsSuggestionsOpen(false);
                                                s.onSelect();
                                            }}
                                        >
                                            <SearchSuggestionName>{s.label}</SearchSuggestionName>
                                            {s.meta && (
                                                <SearchSuggestionMeta className="suggestion-meta">
                                                    {s.meta}
                                                </SearchSuggestionMeta>
                                            )}
                                        </SearchSuggestionItem>
                                    ))}
                                </SearchSuggestionList>
                            )}
                        </SearchInputWrap>
                    </SearchBar>

                    <FilterBar style={{ marginBottom: 0 }}>
                        {catalogMode === 'specimens' && (
                            <FilterPill
                                $active={mineOnly}
                                onClick={() => {
                                    const next = !mineOnly;
                                    setMineOnly(next);
                                    navigate({ mine: next, page: 1 });
                                }}
                            >
                                My uploads only
                            </FilterPill>
                        )}
                        {catalogMode === 'species' && (
                            <FilterPill $active={activeFilterCount > 0} onClick={openDrawer} aria-haspopup="dialog">
                                <SlidersHorizontal size={14} />
                                {t('species.filter')}
                                {activeFilterCount > 0 && <PillCount $active>{activeFilterCount}</PillCount>}
                            </FilterPill>
                        )}
                        <FilterPill
                            $active={viewMode === 'grid'}
                            onClick={() => {
                                setViewMode('grid');
                                navigate({ viewMode: 'grid', page: 1 });
                            }}
                        >
                            <LayoutGrid size={14} />
                            {t('species.grid')}
                        </FilterPill>
                        <FilterPill
                            $active={viewMode === 'list'}
                            onClick={() => {
                                setViewMode('list');
                                navigate({ viewMode: 'list', page: 1 });
                            }}
                        >
                            <ListIcon size={14} />
                            {t('species.list')}
                        </FilterPill>
                    </FilterBar>
                </Toolbar>

                {catalogMode === 'species' && activeFilterCount > 0 && (
                    <FilterBar style={{ marginTop: '-0.75rem', marginBottom: '1.5rem', alignItems: 'center' }}>
                        <AttributeCategoryLabel>{t('species.selectedFilters')}</AttributeCategoryLabel>
                        {activeMeasurementChips.map((c) => (
                            <FilterPill
                                key={`${c.organ}-${c.field}`}
                                $active
                                onClick={() => resetMeasurement(c.organ, c.field)}
                                aria-label={`${t('species.removeFilter')}: ${c.label}`}
                            >
                                {c.label}
                                <X size={12} aria-hidden="true" />
                            </FilterPill>
                        ))}
                        {selectedAttributeList.map((a) => (
                            <FilterPill
                                key={a.attribute_id}
                                $active
                                onClick={() => toggleAttribute(a.attribute_id)}
                                aria-label={`${t('species.removeFilter')}: ${a.name}`}
                            >
                                {a.name}
                                <X size={12} aria-hidden="true" />
                            </FilterPill>
                        ))}
                        <ResetButton onClick={resetAll}>{t('species.clearAll')}</ResetButton>
                    </FilterBar>
                )}

                <DrawerOverlay $open={drawerVisible} aria-hidden="true" onClick={() => setDrawerOpen(false)} />

                <DrawerPanel
                    role="dialog"
                    aria-modal="false"
                    aria-labelledby="species-filter-title"
                    aria-hidden={!drawerVisible}
                    $open={drawerVisible}
                >
                    <DrawerHeader>
                        <h2 id="species-filter-title">{t('species.filterPanelTitle')}</h2>
                        <DrawerIconButton
                            ref={closeButtonRef}
                            type="button"
                            onClick={() => setDrawerOpen(false)}
                            aria-label={t('species.closePanel')}
                        >
                            <X size={18} />
                        </DrawerIconButton>
                    </DrawerHeader>

                    <DrawerBody>
                        <DrawerSection>
                            <SectionToggle
                                type="button"
                                onClick={() => setMeasurementsOpen((v) => !v)}
                                aria-expanded={measurementsOpen}
                                aria-controls="species-measurements-panel"
                            >
                                <span>{t('species.measurementsTitle')}</span>
                                {measurementsOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                            </SectionToggle>
                            {measurementsOpen && (
                                <div id="species-measurements-panel" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                                    <HeadingRow>
                                        <AttributeCategoryLabel>{t('species.target')}</AttributeCategoryLabel>
                                        <TraitInfoButton
                                            open={openTraitInfo.has('target')}
                                            onClick={() => toggleTraitInfo('target')}
                                            label={t('species.target')}
                                        />
                                    </HeadingRow>
                                    {openTraitInfo.has('target') && <TraitInfoContent data={TARGET_INFO} />}
                                    <OrganTrack>
                                        {COMPONENT_TYPES.map((ct) => {
                                            const isActive = componentType === ct.value;
                                            const activeCount = MEASUREMENT_FIELDS.filter(
                                                ({ field }) =>
                                                    draftRanges[ct.value][field].min > boundsByOrgan[ct.value][field].min ||
                                                    draftRanges[ct.value][field].max < boundsByOrgan[ct.value][field].max,
                                            ).length;

                                            return (
                                                <OrganButton
                                                    key={ct.value}
                                                    type="button"
                                                    $active={isActive}
                                                    onClick={() => setComponentType(ct.value)}
                                                >
                                                    {t(`species.organs.${ct.value}`)}
                                                    {activeCount > 0 && (
                                                        <PillCount
                                                            $active={isActive}
                                                            title={t('species.activeFilters', { n: activeCount })}
                                                        >
                                                            {activeCount}
                                                        </PillCount>
                                                    )}
                                                </OrganButton>
                                            );
                                        })}
                                    </OrganTrack>
                                    <MeasurementSlidersGrid>
                                        {MEASUREMENT_FIELDS.map(({ field, unit, step }) => (
                                            <RangeSlider
                                                key={field}
                                                label={t(`species.fields.${field}`)}
                                                unit={unit}
                                                step={step}
                                                bounds={boundsByOrgan[componentType][field]}
                                                value={draftRanges[componentType][field]}
                                                onChange={(v) =>
                                                    setDraftRanges((prev) => ({
                                                        ...prev,
                                                        [componentType]: { ...prev[componentType], [field]: v },
                                                    }))
                                                }
                                            />
                                        ))}
                                    </MeasurementSlidersGrid>
                                </div>
                            )}
                        </DrawerSection>

                        {attributesByCategory.length > 0 && (
                            <DrawerSection>
                                <SectionToggle
                                    type="button"
                                    onClick={() => setAttributesOpen((v) => !v)}
                                    aria-expanded={attributesOpen}
                                    aria-controls="species-attribute-panel"
                                >
                                    <span>
                                        {t('species.attributesTitle')}
                                        {draftAttributes.size > 0 && (
                                            <PillCount
                                                $active
                                                style={{ marginLeft: '0.5rem' }}
                                                title={t('species.activeFilters', { n: draftAttributes.size })}
                                            >
                                                {draftAttributes.size}
                                            </PillCount>
                                        )}
                                    </span>
                                    {attributesOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                </SectionToggle>
                                {attributesOpen && (
                                    <div id="species-attribute-panel" style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
                                        {attributesByCategory.map(([category, items]) => {
                                            const categoryOpen = openCategories.has(category);
                                            const selectedInCategory = items.filter((a) => draftAttributes.has(a.attribute_id)).length;
                                            return (
                                            <AttributeCategory key={category}>
                                                <HeadingRow>
                                                    <CategoryToggle
                                                        type="button"
                                                        onClick={() => toggleCategory(category)}
                                                        aria-expanded={categoryOpen}
                                                        aria-controls={`species-attribute-category-${category}`}
                                                    >
                                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                                                            <AttributeGroupHeading>{toTitleCase(category)}</AttributeGroupHeading>
                                                            {selectedInCategory > 0 && <PillCount $active>{selectedInCategory}</PillCount>}
                                                        </span>
                                                        {categoryOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                                    </CategoryToggle>
                                                    {TRAIT_INFO[category] && (
                                                        <TraitInfoButton
                                                            open={openTraitInfo.has(category)}
                                                            onClick={() => toggleTraitInfo(category)}
                                                            label={category}
                                                        />
                                                    )}
                                                </HeadingRow>
                                                {categoryOpen && TRAIT_INFO[category] && openTraitInfo.has(category) && (
                                                    <TraitInfoContent data={TRAIT_INFO[category]} />
                                                )}
                                                {categoryOpen && (
                                                <AttributeList id={`species-attribute-category-${category}`}>
                                                    {items.map((a) => {
                                                        const label = a.category && a.name.startsWith(`${a.category} `)
                                                            ? a.name.slice(a.category.length + 1)
                                                            : a.name;
                                                        const unavailable = !availableAttributeIds.has(a.attribute_id);
                                                        const active = draftAttributes.has(a.attribute_id);
                                                        return (
                                                            <li key={a.attribute_id}>
                                                                <AttributeRow
                                                                    type="button"
                                                                    aria-pressed={active}
                                                                    $active={active}
                                                                    $unavailable={unavailable}
                                                                    disabled={unavailable}
                                                                    onClick={() => toggleDraftAttribute(a.attribute_id)}
                                                                    title={unavailable ? t('species.noCombination') : a.name}
                                                                >
                                                                    <AttributeIndicator $active={active} />
                                                                    <AttributeRowLabel>{toTitleCase(label)}</AttributeRowLabel>
                                                                </AttributeRow>
                                                            </li>
                                                        );
                                                    })}
                                                </AttributeList>
                                                )}
                                            </AttributeCategory>
                                            );
                                        })}
                                    </div>
                                )}
                            </DrawerSection>
                        )}
                    </DrawerBody>

                    <DrawerFooter>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                            <ResetButton type="button" onClick={resetAll}>
                                <RotateCcw size={14} />
                                {t('species.resetAll')}
                            </ResetButton>
                            {draftAttributes.size > 0 && (
                                <AttributeCategoryLabel aria-live="polite" style={{ margin: 0 }}>
                                    {t('species.matchCount', { n: matchCount })}
                                </AttributeCategoryLabel>
                            )}
                        </div>
                        <ApplyButton type="button" onClick={applyDrawer}>
                            {t('species.applyFilters')}
                        </ApplyButton>
                    </DrawerFooter>
                </DrawerPanel>

                {catalogMode === 'species' && (
                viewMode === 'grid' ? (
                    species.length === 0 ? (
                        <EmptyStateText>{t('species.noMatch')}</EmptyStateText>
                    ) : (
                        <>
                            <SpeciesGrid>
                                {species.map((s) => (
                                    <Link
                                        key={s.plant_id}
                                        href={`/species/${s.plant_id}`}
                                        style={{ textDecoration: 'none', display: 'block', height: '100%' }}
                                    >
                                        <HistoryCard style={{ cursor: 'pointer', height: '100%' }}>
                                            <CardImageStage $height="220px">
                                                <CardImagePreview
                                                    src={
                                                        s.thumbnail_url ??
                                                        s.sample_sheet_image_path ??
                                                        s.sample_field_photo_path ??
                                                        imageNotFoundPlaceholder(300, 220, t('species.noImage'))
                                                    }
                                                    alt={s.scientific_name}
                                                    loading="lazy"
                                                    onError={(e) => {
                                                        (e.target as HTMLImageElement).src =
                                                            imageNotFoundPlaceholder(300, 220, t('species.noImage'));
                                                    }}
                                                />
                                            </CardImageStage>
                                            <SpeciesCardTitleArea>
                                                <div className="species-label">{t('species.speciesLabel')}</div>
                                                <h3>{formatScientificName(s.scientific_name)}</h3>
                                                <CardMetaSlot>
                                                    <MeasurementSummary avg={s.measurements[componentType]} />
                                                </CardMetaSlot>
                                            </SpeciesCardTitleArea>
                                        </HistoryCard>
                                    </Link>
                                ))}
                            </SpeciesGrid>

                            <Pagination
                                page={speciesMeta.page}
                                totalPages={speciesMeta.totalPages}
                                onChange={(n) => navigate({ page: n })}
                            />
                        </>
                    )
                ) : species.length === 0 ? (
                    <EmptyStateText>{t('species.noMatch')}</EmptyStateText>
                ) : (
                    <ListScrollArea>
                        <ListTable>
                            <thead>
                                <tr>
                                    <ListTh>{t('species.table.species')}</ListTh>
                                    <ListTh>{t('species.table.digitisedRecords')}</ListTh>
                                    <ListTh style={{ textAlign: 'left' }}>{t('species.table.avgArea', { organ: t(`species.organs.${componentType}`) })}</ListTh>
                                    <ListTh style={{ textAlign: 'left' }}>{t('species.table.avgPerimeter')}</ListTh>
                                    <ListTh style={{ textAlign: 'left' }}>{t('species.table.avgAspectRatio')}</ListTh>
                                </tr>
                            </thead>
                            <tbody>
                                {species.map((s) => {
                                    const avg = s.measurements[componentType];
                                    return (
                                        <ListRow key={s.plant_id} onClick={() => router.get(`/species/${s.plant_id}`)}>
                                            <ListTd>
                                                <Tooltip>
                                                    <TooltipTrigger asChild>
                                                        <span>{formatScientificName(s.scientific_name)}</span>
                                                    </TooltipTrigger>
                                                    <TooltipContent side="right">
                                                        <ThumbTooltipImg
                                                            src={s.thumbnail_url ?? imageNotFoundPlaceholder(160, 120, t('species.noImage'))}
                                                            alt={s.scientific_name}
                                                            onError={(e) => {
                                                                (e.target as HTMLImageElement).src =
                                                                    imageNotFoundPlaceholder(160, 120, t('species.noImage'));
                                                            }}
                                                        />
                                                    </TooltipContent>
                                                </Tooltip>
                                            </ListTd>
                                            <ListTd>{s.sheets_count}</ListTd>
                                            <ListTd style={{ textAlign: 'left' }}>
                                                {avg ? formatMeasurementValue(avg.avg_area, 'cm²') : <span style={{ opacity: 0.5 }}>—</span>}
                                            </ListTd>
                                            <ListTd style={{ textAlign: 'left' }}>
                                                {avg ? formatMeasurementValue(avg.avg_perimeter, 'cm') : <span style={{ opacity: 0.5 }}>—</span>}
                                            </ListTd>
                                            <ListTd style={{ textAlign: 'left' }}>
                                                {avg ? avg.avg_aspect_ratio : <span style={{ opacity: 0.5 }}>—</span>}
                                            </ListTd>
                                        </ListRow>
                                    );
                                })}
                            </tbody>
                        </ListTable>
                    </ListScrollArea>
                ))}

                {catalogMode === 'specimens' && (
                    viewMode === 'grid' ? (
                        specimens.length === 0 ? (
                            <EmptyStateText>No specimens match your search.</EmptyStateText>
                        ) : (
                            <>
                                <SpeciesGrid>
                                    {specimens.map((s) => (
                                        <Link
                                            key={s.sheet_id}
                                            href={`/plant-details?sheet_id=${s.sheet_id}`}
                                            style={{ textDecoration: 'none', display: 'block', height: '100%' }}
                                        >
                                            <HistoryCard
                                                style={{
                                                    cursor: 'pointer',
                                                    height: '100%',
                                                    ...(s.sheet_id === highlightSheetId
                                                        ? { boxShadow: '0 0 0 3px #16a34a', borderColor: '#16a34a' }
                                                        : {}),
                                                }}
                                            >
                                                <CardImageStage $height="220px">
                                                    <CardImagePreview
                                                        src={s.thumbnail_url ?? imageNotFoundPlaceholder(300, 220, 'No Image')}
                                                        alt={s.scientific_name}
                                                        loading="lazy"
                                                        onError={(e) => {
                                                            (e.target as HTMLImageElement).src =
                                                                imageNotFoundPlaceholder(300, 220, 'No Image');
                                                        }}
                                                    />
                                                    {(() => {
                                                        const badge = reviewStatusBadge(s);
                                                        return (
                                                            <StatusBadge $tone={badge.tone} title={badge.title}>
                                                                {badge.label}
                                                            </StatusBadge>
                                                        );
                                                    })()}
                                                </CardImageStage>
                                                <SpeciesCardTitleArea>
                                                    <div className="species-label">Specimen</div>
                                                    <h3>{formatScientificName(s.scientific_name)}</h3>
                                                    <CardMetaSlot>
                                                        {t('species.importedOn', { date: new Date(s.created_at).toLocaleDateString() })}
                                                    </CardMetaSlot>
                                                </SpeciesCardTitleArea>
                                            </HistoryCard>
                                        </Link>
                                    ))}
                                </SpeciesGrid>

                                <Pagination
                                    page={specimensMeta.page}
                                    totalPages={specimensMeta.totalPages}
                                    onChange={(n) => navigate({ page: n })}
                                />
                            </>
                        )
                    ) : specimens.length === 0 ? (
                        <EmptyStateText>No specimens match your search.</EmptyStateText>
                    ) : (
                        <ListScrollArea>
                            <ListTable>
                                <thead>
                                    <tr>
                                        <ListTh>Specimen</ListTh>
                                        <ListTh>Collector</ListTh>
                                        <ListTh style={{ textAlign: 'left' }}>Uploaded By</ListTh>
                                        <ListTh style={{ textAlign: 'left' }}>Added</ListTh>
                                        <ListTh style={{ textAlign: 'left' }}>{t('species.reviewStatus.columnHeader')}</ListTh>
                                    </tr>
                                </thead>
                                <tbody>
                                    {specimens.map((s) => (
                                        <ListRow
                                            key={s.sheet_id}
                                            onClick={() => router.get(`/plant-details?sheet_id=${s.sheet_id}`)}
                                            style={
                                                s.sheet_id === highlightSheetId
                                                    ? { boxShadow: 'inset 0 0 0 2px #16a34a', background: '#16a34a1a' }
                                                    : undefined
                                            }
                                        >
                                            <ListTd>
                                                <Tooltip>
                                                    <TooltipTrigger asChild>
                                                        <span>{formatScientificName(s.scientific_name)}</span>
                                                    </TooltipTrigger>
                                                    <TooltipContent side="right">
                                                        <ThumbTooltipImg
                                                            src={s.thumbnail_url ?? imageNotFoundPlaceholder(160, 120, 'No Image')}
                                                            alt={s.scientific_name}
                                                            onError={(e) => {
                                                                (e.target as HTMLImageElement).src =
                                                                    imageNotFoundPlaceholder(160, 120, 'No Image');
                                                            }}
                                                        />
                                                    </TooltipContent>
                                                </Tooltip>
                                            </ListTd>
                                            <ListTd>{s.collector_name ?? '—'}</ListTd>
                                            <ListTd style={{ textAlign: 'left' }}>
                                                {s.uploaded_by_user_id === currentUserId
                                                    ? 'You'
                                                    : s.uploaded_by_name ?? <span style={{ opacity: 0.5 }}>Imported</span>}
                                            </ListTd>
                                            <ListTd style={{ textAlign: 'left' }}>
                                                {new Date(s.created_at).toLocaleDateString()}
                                            </ListTd>
                                            <ListTd style={{ textAlign: 'left' }}>
                                                {(() => {
                                                    const badge = reviewStatusBadge(s);
                                                    return (
                                                        <StatusBadge $inline $tone={badge.tone} title={badge.title}>
                                                            {badge.label}
                                                        </StatusBadge>
                                                    );
                                                })()}
                                            </ListTd>
                                        </ListRow>
                                    ))}
                                </tbody>
                            </ListTable>
                        </ListScrollArea>
                    )
                )}

                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
