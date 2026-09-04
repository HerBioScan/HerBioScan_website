import { Link, router, usePage } from '@inertiajs/react';
import { Search } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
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
    StatusBadge,
    EmptyStateText,
    typography,
} from '@/styles/shared';

const PAGE_SIZE = 10;

interface SpeciesGalleryItem {
    plant_id: number;
    scientific_name: string;
    sample_sheet_image_path: string | null;
    sample_field_photo_path: string | null;
    thumbnail_url: string | null;
    category: 'herbarium-only' | 'with-pair' | null;
    sheets_count: number;
}

interface SpeciesPageProps {
    species: SpeciesGalleryItem[];
}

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

function CategoryCell({ category }: { category: SpeciesGalleryItem['category'] }) {
    if (category === 'with-pair') {
        return (
            <StatusBadge $inline $tone="info">
                With Field Pair
            </StatusBadge>
        );
    }
    if (category === 'herbarium-only') {
        return (
            <StatusBadge $inline $tone="warning">
                Herbarium Only
            </StatusBadge>
        );
    }
    return <span style={{ opacity: 0.5 }}>—</span>;
}

export default function SpeciesGalleryPage() {
    const { species } = usePage().props as unknown as SpeciesPageProps;
    const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
    const [query, setQuery] = useState('');
    const [page, setPage] = useState(1);

    const visibleSpecies = useMemo(() => {
        const normalized = query.trim().toLowerCase();
        if (!normalized) return species;
        return species.filter((s) =>
            s.scientific_name.toLowerCase().includes(normalized),
        );
    }, [species, query]);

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
                            Grid
                        </FilterPill>
                        <FilterPill $active={viewMode === 'list'} onClick={() => setViewMode('list')}>
                            List
                        </FilterPill>
                    </FilterBar>
                </Toolbar>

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
                                    <ListTh>Category</ListTh>
                                    <ListTh>Digitised Sheets</ListTh>
                                </tr>
                            </thead>
                            <tbody>
                                {visibleSpecies.map((s) => (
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
                                        <ListTd>
                                            <CategoryCell category={s.category} />
                                        </ListTd>
                                        <ListTd>{s.sheets_count}</ListTd>
                                    </ListRow>
                                ))}
                            </tbody>
                        </ListTable>
                    </ListScrollArea>
                )}

                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
