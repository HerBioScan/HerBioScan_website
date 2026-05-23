import React, { useRef, useState, useEffect } from 'react';
import styled, { useTheme } from 'styled-components';
import { AppSidebar } from '@/components/app-sidebar';
import { formatScientificName } from '@/lib/formatScientificName';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import axios from 'axios';
import { router, usePage } from '@inertiajs/react';
import {
    IconButton,
    LoadingText,
    MainContent,
    PageContainer,
    PageHeader,
    SectionTitle,
} from '@/styles/shared';

const AboutSection = styled.section`
    background: ${(props) => props.theme.cardBg};
    padding: 2.5rem;
    border-radius: 1.5rem;
    border: 1px solid ${(props) => props.theme.background};
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    width: 100%;
    box-sizing: border-box;

    h2 {
        color: ${(props) => props.theme.accent};
        font-size: 1.875rem;
        font-weight: 800;
        margin: 0 0 1rem 0;
    }
    p {
        color: ${(props) => props.theme.text};
        font-size: 1.1rem;
        line-height: 1.6;
        margin: 0;
    }

    p + p {
        margin-top: 1.5rem;
    }
`;

const GalleryWrapper = styled.section`
    position: relative;
    display: flex;
    align-items: center;
    gap: 1rem;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
`;

const CarouselContainer = styled.div`
    flex: 1;
    display: flex;
    gap: 1.5rem;
    overflow-x: auto;
    padding: 0.5rem 0;
    scroll-behavior: smooth;
    min-width: 0;
    width: 100%;

    &::-webkit-scrollbar {
        display: none;
    }
    -ms-overflow-style: none;
    scrollbar-width: none;
`;

interface GalleryImageProps {
    src: string;
}

const GalleryImage = styled.div<GalleryImageProps>`
    min-width: 320px;
    height: 450px;
    background: #e5e7eb;
    border-radius: 1.25rem;
    background-image: url(${(props) => props.src});
    background-size: contain;
    background-position: center;
    background-repeat: no-repeat;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
    flex-shrink: 0;
    cursor: pointer;
    position: relative;
    overflow: hidden;
`;

const GalleryNameOverlay = styled.div`
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    height: 20%;
    background: linear-gradient(to top, rgba(0, 0, 0, 0.65), transparent);
    display: flex;
    align-items: flex-end;
    padding: 0.75rem 1rem;
    opacity: 0;
    transform: translateY(100%);
    transition:
        opacity 0.3s ease,
        transform 0.3s ease;
    border-radius: 0 0 1.25rem 1.25rem;

    ${GalleryImage}:hover & {
        opacity: 1;
        transform: translateY(0);
    }

    span {
        color: white;
        font-size: 1rem;
        font-weight: 600;
        text-shadow: 0 1px 3px rgba(0, 0, 0, 0.5);
    }
`;

const SpeciesGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 2rem;
    width: 100%;
`;

const SpeciesCard = styled.div`
    background: ${(props) => props.theme.cardBg};
    border-radius: 1.25rem;
    overflow: hidden;
    border: 1px solid ${(props) => props.theme.background};
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    transition:
        transform 0.2s,
        box-shadow 0.2s;

    &:hover {
        box-shadow: 0 12px 20px -5px rgba(0, 0, 0, 0.1);
    }

    .img-container {
        height: 400px;
        width: 100%;
        background: #fdfcf9;
        overflow: hidden;
        position: relative;

        img {
            width: 100%;
            height: 100%;
            object-fit: cover;
        }
    }
`;

const SpeciesNameOverlay = styled.div`
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    height: 20%;
    background: linear-gradient(to top, rgba(0, 0, 0, 0.65), transparent);
    display: flex;
    align-items: flex-end;
    padding: 0.75rem 1rem;
    opacity: 0;
    transform: translateY(100%);
    transition:
        opacity 0.3s ease,
        transform 0.3s ease;

    ${SpeciesCard}:hover & {
        opacity: 1;
        transform: translateY(0);
    }

    span {
        color: white;
        font-size: 1rem;
        font-weight: 600;
        text-shadow: 0 1px 3px rgba(0, 0, 0, 0.5);
    }
`;

const FooterLogoContainer = styled.div`
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 5rem;
    padding: 4rem 0;
    margin-top: auto;
    width: 100%;

    img {
        height: 100px;
        width: auto;
        object-fit: contain;
    }
`;

const PipelineIconCircle = styled.div`
    width: 52px;
    height: 52px;
    border-radius: 50%;
    background: ${(props) => props.theme.accent};
    display: flex;
    align-items: center;
    justify-content: center;
    color: white;
`;

const PipelineTryLink = styled.span`
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    color: ${(props) => props.theme.accent};
    font-size: 0.8rem;
    font-weight: 700;
    margin-top: 0.25rem;
    opacity: 0.8;
`;

const PipelineStepTitle = styled.h4`
    color: ${(props) => props.theme.text};
    font-size: 1rem;
    font-weight: 700;
    margin: 0;
`;

const PipelineStepDesc = styled.p`
    color: ${(props) => props.theme.mutedText};
    font-size: 0.9rem;
    line-height: 1.5;
    margin: 0;
`;

export default function Home() {
    const scrollRef = useRef<HTMLDivElement>(null);
    const theme = useTheme() as any;
    const { auth } = usePage().props as any;
    const userName = auth?.user?.name ?? 'there';

    // 1. Establish state variables to safely hold dynamic backend arrays
    const [galleryImages, setGalleryImages] = useState<any[]>([]);
    const [recentSpecies, setRecentSpecies] = useState<any[]>([]);
    const [loading, setLoading] = useState<boolean>(true);

    // 2. Fetch runtime data blocks straight from DashboardController
    useEffect(() => {
        const fetchDashboardContent = async () => {
            try {
                const response = await axios.get('/home-data');

                // Match the JSON keys returned by your backend controller map
                setGalleryImages(response.data.gallery || []);
                setRecentSpecies(response.data.recent || []);
                setLoading(false);
            } catch (error) {
                console.error(
                    'Dashboard controller synchronization failed:',
                    error,
                );
                setLoading(false);
            }
        };
        fetchDashboardContent();
    }, []);

    const handleScroll = (direction: 'left' | 'right') => {
        if (scrollRef.current) {
            const scrollAmount = 350;
            scrollRef.current.scrollBy({
                left: direction === 'left' ? -scrollAmount : scrollAmount,
                behavior: 'smooth',
            });
        }
    };

    return (
        <PageContainer>
            <AppSidebar />

            <MainContent>
                <PageHeader $compact>
                    <h1>
                        Welcome, <span>{userName}</span>
                    </h1>
                    <p>Sarawak Herbarium Digitisation Platform</p>
                </PageHeader>

                <AboutSection>
                    <h2>About</h2>
                    <p>
                        Automated Digitisation and Information Extraction from
                        Herbarium Specimens is a project being developed in
                        conjunction with the Sarawak Forest Department (FDS). By
                        automatically extracting important information from
                        specimen images such as species names, collection dates,
                        and locations, the technology seeks to digitise
                        herbarium specimens and convert physical plant records
                        into easily accessible digital data.
                    </p>
                    <p>
                        The software detects and extracts text from herbarium
                        specimen labels using technologies like optical
                        character recognition (OCR), and natural language
                        processing (NLP). Additionally, it has a plant
                        identification tool that allows users to submit field or
                        herbarium photos to accurately predict the species name,
                        helping in the conversion of physical plant records into
                        digital data that can be used for conservation and
                        research.
                    </p>
                    <p>
                        Our goal is to increase access to herbarium data in
                        order to help biodiversity study and conservation. The
                        method makes it easier and more effective for
                        researchers, conservationists, and educators to study
                        Sarawak's botanical record by digitizing specimen data.
                    </p>
                </AboutSection>

                <div>
                    <SectionTitle>Specimen Gallery</SectionTitle>
                    <GalleryWrapper>
                        <IconButton onClick={() => handleScroll('left')}>
                            <ChevronLeft size={24} />
                        </IconButton>

                        <CarouselContainer ref={scrollRef}>
                            {loading ? (
                                <LoadingText>
                                    Loading gallery items...
                                </LoadingText>
                            ) : (
                                galleryImages.map((item: any, index) => (
                                    <GalleryImage
                                        key={index}
                                        src={item.image_path}
                                        onClick={() => {
                                            router.get('/plant-details', {
                                                sheet_id: item.id,
                                            });
                                        }}
                                        style={{ cursor: 'pointer' }}
                                    >
                                        <GalleryNameOverlay>
                                            <span>
                                                {formatScientificName(
                                                    item.name,
                                                )}
                                            </span>
                                        </GalleryNameOverlay>
                                    </GalleryImage>
                                ))
                            )}
                        </CarouselContainer>

                        <IconButton onClick={() => handleScroll('right')}>
                            <ChevronRight size={24} />
                        </IconButton>
                    </GalleryWrapper>
                </div>

                <div>
                    <SectionTitle>Recent Species Added</SectionTitle>
                    <SpeciesGrid>
                        {recentSpecies.map((plant, i) => (
                            <SpeciesCard
                                key={i}
                                style={{ cursor: 'pointer' }} // Makes the card look clickable
                                onClick={() => {
                                    // Redirects to plant details using scientific_name just like the gallery and map
                                    router.get('/plant-details', {
                                        sheet_id: plant.id,
                                    });
                                }}
                            >
                                <div className="img-container">
                                    <img src={plant.image} alt={plant.name} />
                                    <SpeciesNameOverlay>
                                        <span>
                                            {formatScientificName(plant.name)}
                                        </span>
                                    </SpeciesNameOverlay>
                                </div>
                            </SpeciesCard>
                        ))}
                    </SpeciesGrid>
                </div>

                <FooterLogoContainer>
                    <img
                        src={
                            theme.background === '#f3f4f6'
                                ? '/NeuonAi.png'
                                : '/NeuonAi1.png'
                        }
                        alt="NeuonAi Logo"
                    />
                    <img
                        src={
                            theme.background === '#f3f4f6'
                                ? '/Swinburne.png'
                                : '/Swinburne1.png'
                        }
                        alt="Swinburne Logo"
                    />
                </FooterLogoContainer>
            </MainContent>
        </PageContainer>
    );
}
