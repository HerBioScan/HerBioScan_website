import { Link, router, usePage } from '@inertiajs/react';
import { ChevronDown, ChevronUp, LayoutGrid, List as ListIcon, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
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
} from '@/styles/shared';

const PAGE_SIZE = 10;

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
}

interface SpeciesPageProps {
    species: SpeciesGalleryItem[];
    specimens: SpecimenItem[];
    attributes: SpeciesAttribute[];
    auth?: { user?: { user_id: number } | null };
}

type CatalogMode = 'species' | 'specimens';

type MeasurementField = 'avg_perimeter' | 'avg_area' | 'avg_aspect_ratio';

const MEASUREMENT_FIELDS: { field: MeasurementField; unit: string; step: number }[] = [
    { field: 'avg_perimeter', unit: 'cm', step: 0.1 },
    { field: 'avg_area', unit: 'cm²', step: 0.1 },
    { field: 'avg_aspect_ratio', unit: '', step: 0.01 },
];

const FALLBACK_BOUNDS: RangeSliderValue = { min: 0, max: 1 };

type FieldRanges = Record<MeasurementField, RangeSliderValue>;
type OrganRanges = Record<ComponentType, FieldRanges>;

const SpeciesGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
    gap: 1.5rem;
`;

const SpeciesCardTitleArea = styled(CardTitleArea)`
    h3 {
        height: 2.6em;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        word-break: break-word;
    }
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

const Toolbar = styled.div`
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 1rem;
    margin-bottom: 2rem;
`;

const SearchBar = styled.div`
    position: relative;
    max-width: 24rem;
    flex: 1;

    svg {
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
    padding: 0.65rem 0.9rem 0.65rem 2.5rem;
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

const PaginationBar = styled.div`
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin: 2rem 0 3rem;
`;

const PageNumberBtn = styled.button<{ $active?: boolean }>`
    min-width: 2.25rem;
    height: 2.25rem;
    padding: 0 0.6rem;
    background: ${(p) => (p.$active ? p.theme.accent : p.theme.cardBg)};
    color: ${(p) => (p.$active ? '#fff' : p.theme.text)};
    border: 1.5px solid ${(p) => (p.$active ? p.theme.accent : p.theme.mutedText + '40')};
    border-radius: 8px;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    cursor: pointer;
    transition: background 0.15s, color 0.15s;

    &:hover:not(:disabled) {
        border-color: ${(p) => p.theme.accent};
        color: ${(p) => (p.$active ? '#fff' : p.theme.accent)};
    }
    &:disabled {
        opacity: 0.35;
        cursor: default;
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

function getPaginationItems(page: number, totalPages: number): (number | "...")[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  // Always show page 1
  if (page <= 3) {
    return [1, 2, 3, 4, 5, "...", totalPages];
  }

  // Near the end
  if (page >= totalPages - 2) {
    return [
      1,
      "...",
      totalPages - 4,
      totalPages - 3,
      totalPages - 2,
      totalPages - 1,
      totalPages,
    ];
  }

  // In the middle
  return [1, "...", page - 1, page, page + 1, "...", totalPages];
}

function NumberedPagination({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (p: number) => void;
}) {
  if (totalPages <= 1) return null;

  const pages = getPaginationItems(page, totalPages);

  return (
    <PaginationBar>
      <PageNumberBtn onClick={() => onChange(page - 1)} disabled={page === 1}>
        ‹
      </PageNumberBtn>

      {pages.map((item, index) =>
        item === "..." ? (
          <span key={`ellipsis-${index}`} style={{ padding: "0 4px" }}>
            ...
          </span>
        ) : (
          <PageNumberBtn
            key={item}
            $active={item === page}
            onClick={() => onChange(item)}
          >
            {item}
          </PageNumberBtn>
        )
      )}

      <PageNumberBtn
        onClick={() => onChange(page + 1)}
        disabled={page === totalPages}
      >
        ›
      </PageNumberBtn>
    </PaginationBar>
  );
}

function formatMeasurementValue(value: number, unit: string) {
    return `${value}${unit ? ` ${unit}` : ''}`;
}

function MeasurementSummary({ avg }: { avg?: MeasurementAverage }) {
    const { t } = useTranslation();
    if (!avg) return <span style={{ opacity: 0.5 }}>—</span>;
    return (
        <span>
            {t('species.fields.avg_area')}: {formatMeasurementValue(avg.avg_area, 'cm²')} · {t('species.fields.avg_perimeter')}: {formatMeasurementValue(avg.avg_perimeter, 'cm')} · {t('species.summaryAr')}: {avg.avg_aspect_ratio}
        </span>
    );
}

export default function SpeciesGalleryPage() {
    const { species, specimens, attributes = [], auth } = usePage().props as unknown as SpeciesPageProps;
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
    const [query, setQuery] = useState('');
    const [page, setPage] = useState(1);
    const [specimenPage, setSpecimenPage] = useState(1);
    const [mineOnly, setMineOnly] = useState(false);
    const [componentType, setComponentType] = useState<ComponentType>('whole_leaf');
    const [selectedAttributes, setSelectedAttributes] = useState<Set<number>>(() => new Set());
    const [attributesOpen, setAttributesOpen] = useState(true);
    const [measurementsOpen, setMeasurementsOpen] = useState(true);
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

    const boundsByOrgan = useMemo(() => {
        const result = {} as OrganRanges;

        COMPONENT_TYPES.forEach(({ value: organ }) => {
            const bounds = {} as FieldRanges;

            MEASUREMENT_FIELDS.forEach(({ field }) => {
                const values = species
                    .map((s) => s.measurements[organ]?.[field])
                    .filter((v): v is number => typeof v === 'number');

                bounds[field] = values.length > 0
                    ? { min: Math.min(...values), max: Math.max(...values) }
                    : { ...FALLBACK_BOUNDS };
            });

            result[organ] = bounds;
        });

        return result;
    }, [species]);

    const [rangesByOrgan, setRangesByOrgan] = useState(boundsByOrgan);
    const [draftRanges, setDraftRanges] = useState(boundsByOrgan);

    useEffect(() => {
        setRangesByOrgan(boundsByOrgan);
        setDraftRanges(boundsByOrgan);
        setPage(1);
    }, [boundsByOrgan]);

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
        setRangesByOrgan((prev) => ({
            ...prev,
            [organ]: { ...prev[organ], [field]: boundsByOrgan[organ][field] },
        }));
        setPage(1);
    };

    const attributesByCategory = useMemo(() => {
        const groups = new Map<string, SpeciesAttribute[]>();
        attributes.forEach((a) => {
            const key = a.category ?? 'other';
            groups.set(key, [...(groups.get(key) ?? []), a]);
        });
        return Array.from(groups.entries());
    }, [attributes]);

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
        setPage(1);
        setDrawerOpen(false);
    };

    const resetAll = () => {
        setRangesByOrgan(boundsByOrgan);
        setDraftRanges(boundsByOrgan);
        setSelectedAttributes(new Set());
        setDraftAttributes(new Set());
        setPage(1);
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

    const toggleAttribute = (id: number) => {
        setSelectedAttributes((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
        setPage(1);
    };

    const visibleSpecies = useMemo(() => {
        const normalized = query.trim().toLowerCase();

        return species.filter((s) => {
            if (normalized && !s.scientific_name.toLowerCase().includes(normalized)) {
                return false;
            }

            // A species must have every selected attribute.
            if (selectedAttributes.size > 0) {
                const own = new Set(s.attribute_ids ?? []);
                for (const id of selectedAttributes) {
                    if (!own.has(id)) return false;
                }
            }

            // Filters from every organ apply together.
            return COMPONENT_TYPES.every(({ value: organ }) => {
                const activeFields = activeFieldsByOrgan[organ];
                if (activeFields.length === 0) return true;

                const avg = s.measurements[organ];
                if (!avg) return false;

                return activeFields.every(
                    (field) =>
                        avg[field] >= rangesByOrgan[organ][field].min &&
                        avg[field] <= rangesByOrgan[organ][field].max,
                );
            });
        });
    }, [species, query, selectedAttributes, activeFieldsByOrgan, rangesByOrgan]);

    const totalPages = Math.max(1, Math.ceil(visibleSpecies.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);

    const paginatedSpecies = useMemo(
        () => visibleSpecies.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
        [visibleSpecies, safePage],
    );

    // Already sorted newest-first by the backend (orderByDesc('created_at')) -
    // filtering here preserves that order, so no extra client-side sort needed.
    const visibleSpecimens = useMemo(() => {
        const normalized = query.trim().toLowerCase();

        return specimens.filter((s) => {
            if (mineOnly && s.uploaded_by_user_id !== currentUserId) {
                return false;
            }

            if (!normalized) return true;

            return (
                s.scientific_name.toLowerCase().includes(normalized) ||
                (s.collector_name ?? '').toLowerCase().includes(normalized)
            );
        });
    }, [specimens, query, mineOnly, currentUserId]);

    useEffect(() => {
        if (highlightSheetId === null) return;
        const idx = visibleSpecimens.findIndex((s) => s.sheet_id === highlightSheetId);
        if (idx === -1) return;
        setSpecimenPage(Math.floor(idx / PAGE_SIZE) + 1);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [highlightSheetId, visibleSpecimens]);

    const specimenTotalPages = Math.max(1, Math.ceil(visibleSpecimens.length / PAGE_SIZE));
    const safeSpecimenPage = Math.min(specimenPage, specimenTotalPages);

    const paginatedSpecimens = useMemo(
        () => visibleSpecimens.slice((safeSpecimenPage - 1) * PAGE_SIZE, safeSpecimenPage * PAGE_SIZE),
        [visibleSpecimens, safeSpecimenPage],
    );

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
                                      from: paginatedSpecies.length ? (safePage - 1) * PAGE_SIZE + 1 : 0,
                                      to: (safePage - 1) * PAGE_SIZE + paginatedSpecies.length,
                                      total: visibleSpecies.length,
                                  })
                                : t('species.showingAll', {
                                      shown: visibleSpecies.length,
                                      total: species.length,
                                  })
                            : viewMode === 'grid'
                              ? t('species.showingRangeSpecimens', {
                                    from: paginatedSpecimens.length ? (safeSpecimenPage - 1) * PAGE_SIZE + 1 : 0,
                                    to: (safeSpecimenPage - 1) * PAGE_SIZE + paginatedSpecimens.length,
                                    total: visibleSpecimens.length,
                                })
                              : t('species.showingAllSpecimens', {
                                    shown: visibleSpecimens.length,
                                    total: specimens.length,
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
                    <FilterPill $active={catalogMode === 'species'} onClick={() => setCatalogMode('species')}>
                        By Species
                    </FilterPill>
                    <FilterPill $active={catalogMode === 'specimens'} onClick={() => setCatalogMode('specimens')}>
                        By Specimen
                    </FilterPill>
                </FilterBar>

                <Toolbar>
                    <SearchBar>
                        <Search size={16} />
                        <SearchInput
                            type="text"
                            placeholder={
                                catalogMode === 'species'
                                    ? t('species.searchPlaceholder')
                                    : t('species.searchPlaceholderSpecimens')
                            }
                            value={query}
                            onChange={(e) => {
                                setQuery(e.target.value);
                                setPage(1);
                                setSpecimenPage(1);
                            }}
                        />
                    </SearchBar>

                    <FilterBar style={{ marginBottom: 0 }}>
                        {catalogMode === 'specimens' && (
                            <FilterPill
                                $active={mineOnly}
                                onClick={() => {
                                    setMineOnly((v) => !v);
                                    setSpecimenPage(1);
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
                        <FilterPill $active={viewMode === 'grid'} onClick={() => setViewMode('grid')}>
                            <LayoutGrid size={14} />
                            {t('species.grid')}
                        </FilterPill>
                        <FilterPill $active={viewMode === 'list'} onClick={() => setViewMode('list')}>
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
                                    <AttributeCategoryLabel>{t('species.target')}</AttributeCategoryLabel>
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
                                        {attributesByCategory.map(([category, items]) => (
                                            <AttributeCategory key={category}>
                                                <AttributeGroupHeading>{category}</AttributeGroupHeading>
                                                <FilterBar style={{ marginBottom: 0 }}>
                                                    {items.map((a) => {
                                                        const label = a.category && a.name.startsWith(`${a.category} `)
                                                            ? a.name.slice(a.category.length + 1)
                                                            : a.name;
                                                        return (
                                                            <FilterPill
                                                                key={a.attribute_id}
                                                                type="button"
                                                                $active={draftAttributes.has(a.attribute_id)}
                                                                onClick={() => toggleDraftAttribute(a.attribute_id)}
                                                                title={`${a.name} (${a.species_count})`}
                                                            >
                                                                {label}
                                                            </FilterPill>
                                                        );
                                                    })}
                                                </FilterBar>
                                            </AttributeCategory>
                                        ))}
                                    </div>
                                )}
                            </DrawerSection>
                        )}
                    </DrawerBody>

                    <DrawerFooter>
                        <ResetButton type="button" onClick={resetAll}>
                            <RotateCcw size={14} />
                            {t('species.resetAll')}
                        </ResetButton>
                        <ApplyButton type="button" onClick={applyDrawer}>
                            {t('species.applyFilters')}
                        </ApplyButton>
                    </DrawerFooter>
                </DrawerPanel>

                {catalogMode === 'species' && (
                viewMode === 'grid' ? (
                    paginatedSpecies.length === 0 ? (
                        <EmptyStateText>{t('species.noMatch')}</EmptyStateText>
                    ) : (
                        <>
                            <SpeciesGrid>
                                {paginatedSpecies.map((s) => (
                                    <Link
                                        key={s.plant_id}
                                        href={`/species/${s.plant_id}`}
                                        style={{ textDecoration: 'none', display: 'block', height: '100%' }}
                                    >
                                        <HistoryCard style={{ cursor: 'pointer' }}>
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
                                                <div style={{ fontSize: typography.sizes.small, opacity: 0.75 }}>
                                                    <MeasurementSummary avg={s.measurements[componentType]} />
                                                </div>
                                            </SpeciesCardTitleArea>
                                        </HistoryCard>
                                    </Link>
                                ))}
                            </SpeciesGrid>

                            <NumberedPagination page={safePage} totalPages={totalPages} onChange={setPage} />
                        </>
                    )
                ) : visibleSpecies.length === 0 ? (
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
                                {visibleSpecies.map((s) => {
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
                        paginatedSpecimens.length === 0 ? (
                            <EmptyStateText>No specimens match your search.</EmptyStateText>
                        ) : (
                            <>
                                <SpeciesGrid>
                                    {paginatedSpecimens.map((s) => (
                                        <Link
                                            key={s.sheet_id}
                                            href={`/plant-details?sheet_id=${s.sheet_id}`}
                                            style={{ textDecoration: 'none', display: 'block', height: '100%' }}
                                        >
                                            <HistoryCard
                                                style={{
                                                    cursor: 'pointer',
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
                                                    {s.last_annotated_at && (
                                                        <StatusBadge $tone="info" title={`Edited${s.last_annotated_by_name ? ` by ${s.last_annotated_by_name}` : ''} on ${new Date(s.last_annotated_at).toLocaleDateString()}`}>
                                                            Edited
                                                        </StatusBadge>
                                                    )}
                                                </CardImageStage>
                                                <SpeciesCardTitleArea>
                                                    <div className="species-label">Specimen</div>
                                                    <h3>{formatScientificName(s.scientific_name)}</h3>
                                                    <div style={{ fontSize: typography.sizes.small, opacity: 0.75 }}>
                                                        {s.collector_name ?? 'Unknown collector'}
                                                        {s.locality ? ` · ${s.locality}` : ''}
                                                    </div>
                                                    <div style={{ fontSize: typography.sizes.small, opacity: 0.6, marginTop: '0.35rem' }}>
                                                        {s.uploaded_by_user_id === currentUserId
                                                            ? 'Uploaded by you'
                                                            : s.uploaded_by_name
                                                              ? `Uploaded by ${s.uploaded_by_name}`
                                                              : 'Imported record'}
                                                        {' · '}
                                                        {new Date(s.created_at).toLocaleDateString()}
                                                    </div>
                                                </SpeciesCardTitleArea>
                                            </HistoryCard>
                                        </Link>
                                    ))}
                                </SpeciesGrid>

                                <NumberedPagination
                                    page={safeSpecimenPage}
                                    totalPages={specimenTotalPages}
                                    onChange={setSpecimenPage}
                                />
                            </>
                        )
                    ) : visibleSpecimens.length === 0 ? (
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
                                        <ListTh style={{ textAlign: 'left' }}>Edited</ListTh>
                                    </tr>
                                </thead>
                                <tbody>
                                    {visibleSpecimens.map((s) => (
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
                                                {s.last_annotated_at ? (
                                                    <StatusBadge $inline $tone="info">
                                                        Edited
                                                    </StatusBadge>
                                                ) : (
                                                    <span style={{ opacity: 0.5 }}>—</span>
                                                )}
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
