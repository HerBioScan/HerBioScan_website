import { Link, router, usePage } from '@inertiajs/react';
import { LayoutGrid, List as ListIcon, Search } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { RangeSlider, RangeSliderValue } from '@/components/RangeSlider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatScientificName } from '@/lib/formatScientificName';
import { imageNotFoundPlaceholder } from '@/lib/utils';
import {
    PageContainer,
    MainContent,
    PageHeader as Header,
    HistoryCard,
    CardTitleArea,
    CardImageStage,
    FilterBar,
    FilterPill,
    EmptyStateText,
    typography,
} from '@/styles/shared';

const PAGE_SIZE = 10;

type ComponentType = 'whole_leaf' | 'blade' | 'petiole';

const COMPONENT_TYPES: { value: ComponentType; label: string }[] = [
    { value: 'whole_leaf', label: 'Whole Leaf' },
    { value: 'blade', label: 'Blade' },
    { value: 'petiole', label: 'Petiole' },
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
}

interface SpeciesPageProps {
    species: SpeciesGalleryItem[];
}

type MeasurementField = 'avg_perimeter' | 'avg_area' | 'avg_aspect_ratio';

const MEASUREMENT_FIELDS: { field: MeasurementField; label: string; unit: string; step: number }[] = [
    { field: 'avg_perimeter', label: 'Perimeter', unit: 'cm', step: 0.1 },
    { field: 'avg_area', label: 'Area', unit: 'cm²', step: 0.1 },
    { field: 'avg_aspect_ratio', label: 'Aspect Ratio', unit: '', step: 0.01 },
];

const FALLBACK_BOUNDS: RangeSliderValue = { min: 0, max: 1 };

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

const MeasurementFilterPanel = styled.div`
    margin-bottom: 1.5rem;
`;

const MeasurementSlidersGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 0 2rem;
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
    const pages = Array.from({ length: totalPages }, (_, i) => i + 1);
    return (
        <PaginationBar>
            <PageNumberBtn onClick={() => onChange(page - 1)} disabled={page === 1}>
                ‹
            </PageNumberBtn>
            {pages.map((n) => (
                <PageNumberBtn key={n} $active={n === page} onClick={() => onChange(n)}>
                    {n}
                </PageNumberBtn>
            ))}
            <PageNumberBtn onClick={() => onChange(page + 1)} disabled={page === totalPages}>
                ›
            </PageNumberBtn>
        </PaginationBar>
    );
}

function formatMeasurementValue(value: number, unit: string) {
    return `${value}${unit ? ` ${unit}` : ''}`;
}

function MeasurementSummary({ avg }: { avg?: MeasurementAverage }) {
    if (!avg) return <span style={{ opacity: 0.5 }}>—</span>;
    return (
        <span>
            Area: {formatMeasurementValue(avg.avg_area, 'cm²')} · Perimeter: {formatMeasurementValue(avg.avg_perimeter, 'cm')} · AR: {avg.avg_aspect_ratio}
        </span>
    );
}

export default function SpeciesGalleryPage() {
    const { species } = usePage().props as unknown as SpeciesPageProps;
    const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
    const [query, setQuery] = useState('');
    const [page, setPage] = useState(1);
    const [componentType, setComponentType] = useState<ComponentType>('whole_leaf');

    const measurementBounds = useMemo(() => {
        const bounds = {} as Record<MeasurementField, RangeSliderValue>;

        MEASUREMENT_FIELDS.forEach(({ field }) => {
            const values = species
                .map((s) => s.measurements[componentType]?.[field])
                .filter((v): v is number => typeof v === 'number');

            bounds[field] = values.length > 0
                ? { min: Math.min(...values), max: Math.max(...values) }
                : { ...FALLBACK_BOUNDS };
        });

        return bounds;
    }, [species, componentType]);

    const [measurementRange, setMeasurementRange] = useState(measurementBounds);

    useEffect(() => {
        setMeasurementRange(measurementBounds);
        setPage(1);
    }, [measurementBounds]);

    const isFilterActive = MEASUREMENT_FIELDS.some(
        ({ field }) =>
            measurementRange[field].min > measurementBounds[field].min ||
            measurementRange[field].max < measurementBounds[field].max,
    );

    const visibleSpecies = useMemo(() => {
        const normalized = query.trim().toLowerCase();

        return species.filter((s) => {
            if (normalized && !s.scientific_name.toLowerCase().includes(normalized)) {
                return false;
            }

            if (!isFilterActive) return true;

            const avg = s.measurements[componentType];
            if (!avg) return false;

            return MEASUREMENT_FIELDS.every(
                ({ field }) => avg[field] >= measurementRange[field].min && avg[field] <= measurementRange[field].max,
            );
        });
    }, [species, query, isFilterActive, componentType, measurementRange]);

    const totalPages = Math.max(1, Math.ceil(visibleSpecies.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);

    const paginatedSpecies = useMemo(
        () => visibleSpecies.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
        [visibleSpecies, safePage],
    );

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                <Header>
                    <h1>Species Catalog</h1>
                    <p>
                        {viewMode === 'grid'
                            ? `Showing ${paginatedSpecies.length ? (safePage - 1) * PAGE_SIZE + 1 : 0}–${(safePage - 1) * PAGE_SIZE + paginatedSpecies.length} of ${visibleSpecies.length} species`
                            : `Showing all ${visibleSpecies.length} of ${species.length} species`}
                    </p>
                </Header>

                <Toolbar>
                    <SearchBar>
                        <Search size={16} />
                        <SearchInput
                            type="text"
                            placeholder="Search species..."
                            value={query}
                            onChange={(e) => {
                                setQuery(e.target.value);
                                setPage(1);
                            }}
                        />
                    </SearchBar>

                    <FilterBar style={{ marginBottom: 0 }}>
                        <FilterPill $active={viewMode === 'grid'} onClick={() => setViewMode('grid')}>
                            <LayoutGrid size={14} />
                            Grid
                        </FilterPill>
                        <FilterPill $active={viewMode === 'list'} onClick={() => setViewMode('list')}>
                            <ListIcon size={14} />
                            List
                        </FilterPill>
                    </FilterBar>
                </Toolbar>

                <MeasurementFilterPanel>
                    <FilterBar style={{ marginBottom: '0.75rem' }}>
                        {COMPONENT_TYPES.map((ct) => (
                            <FilterPill
                                key={ct.value}
                                $active={componentType === ct.value}
                                onClick={() => setComponentType(ct.value)}
                            >
                                {ct.label}
                            </FilterPill>
                        ))}
                        {isFilterActive && (
                            <FilterPill $active={false} onClick={() => setMeasurementRange(measurementBounds)}>
                                Reset Filters
                            </FilterPill>
                        )}
                    </FilterBar>
                    <MeasurementSlidersGrid>
                        {MEASUREMENT_FIELDS.map(({ field, label, unit, step }) => (
                            <RangeSlider
                                key={field}
                                label={label}
                                unit={unit}
                                step={step}
                                bounds={measurementBounds[field]}
                                value={measurementRange[field]}
                                onChange={(v) =>
                                    setMeasurementRange((prev) => ({ ...prev, [field]: v }))
                                }
                            />
                        ))}
                    </MeasurementSlidersGrid>
                </MeasurementFilterPanel>

                {viewMode === 'grid' ? (
                    paginatedSpecies.length === 0 ? (
                        <EmptyStateText>No species match your search.</EmptyStateText>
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
                                                        imageNotFoundPlaceholder(300, 220, 'No Image')
                                                    }
                                                    alt={s.scientific_name}
                                                    loading="lazy"
                                                    onError={(e) => {
                                                        (e.target as HTMLImageElement).src =
                                                            imageNotFoundPlaceholder(300, 220, 'No Image');
                                                    }}
                                                />
                                            </CardImageStage>
                                            <SpeciesCardTitleArea>
                                                <div className="species-label">Species</div>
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
                    <EmptyStateText>No species match your search.</EmptyStateText>
                ) : (
                    <ListScrollArea>
                        <ListTable>
                            <thead>
                                <tr>
                                    <ListTh>Species</ListTh>
                                    <ListTh>Digitised Sheets</ListTh>
                                    <ListTh style={{ textAlign: 'right' }}>Avg. Area ({COMPONENT_TYPES.find((ct) => ct.value === componentType)?.label})</ListTh>
                                    <ListTh style={{ textAlign: 'right' }}>Avg. Perimeter</ListTh>
                                    <ListTh style={{ textAlign: 'right' }}>Avg. Aspect Ratio</ListTh>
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
                                            <ListTd>{s.sheets_count}</ListTd>
                                            <ListTd style={{ textAlign: 'right' }}>
                                                {avg ? formatMeasurementValue(avg.avg_area, 'cm²') : <span style={{ opacity: 0.5 }}>—</span>}
                                            </ListTd>
                                            <ListTd style={{ textAlign: 'right' }}>
                                                {avg ? formatMeasurementValue(avg.avg_perimeter, 'cm') : <span style={{ opacity: 0.5 }}>—</span>}
                                            </ListTd>
                                            <ListTd style={{ textAlign: 'right' }}>
                                                {avg ? avg.avg_aspect_ratio : <span style={{ opacity: 0.5 }}>—</span>}
                                            </ListTd>
                                        </ListRow>
                                    );
                                })}
                            </tbody>
                        </ListTable>
                    </ListScrollArea>
                )}

                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
