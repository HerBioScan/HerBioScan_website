import { Link, usePage } from '@inertiajs/react';
import { Search } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { formatScientificName } from '@/lib/formatScientificName';
import { imageNotFoundPlaceholder } from '@/lib/utils';
import {
    PageContainer,
    MainContent,
    PageHeader as Header,
    HistoryCard,
    CardTitleArea,
    CardImageStage,
    typography,
} from '@/styles/shared';

interface SpeciesGalleryItem {
    plant_id: number;
    scientific_name: string;
    sample_sheet_image_path: string | null;
    sample_field_photo_path: string | null;
    thumbnail_url: string | null;
}

interface SpeciesPageProps {
    species: SpeciesGalleryItem[];
}

const SpeciesGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
    gap: 1.5rem;
    padding-bottom: 3rem;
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

const SearchBar = styled.div`
    position: relative;
    max-width: 24rem;
    margin-bottom: 2rem;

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

export default function SpeciesGalleryPage() {
    const { species } = usePage().props as unknown as SpeciesPageProps;
    const [query, setQuery] = useState('');

    const visibleSpecies = useMemo(() => {
        const normalized = query.trim().toLowerCase();
        if (!normalized) return species;
        return species.filter((s) =>
            s.scientific_name.toLowerCase().includes(normalized),
        );
    }, [species, query]);

    return (
        <PageContainer>
            <AppSidebar />
            <MainContent>
                <Header>
                    <h1>Species Catalog</h1>
                    <p>All {species.length} species in the reference collection</p>
                </Header>

                <SearchBar>
                    <Search size={16} />
                    <SearchInput
                        type="text"
                        placeholder="Search species..."
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                </SearchBar>

                <SpeciesGrid>
                    {visibleSpecies.map((s) => (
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

                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
