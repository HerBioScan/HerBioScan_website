import React, { useRef, useState, useEffect } from 'react';
import styled, { useTheme } from 'styled-components';
import { AppSidebar } from '@/components/app-sidebar';
import { formatScientificName } from '@/lib/formatScientificName';
import {
    ChevronLeft,
    ChevronRight,
    ScanText,
    Microscope,
    PieChart,
    Mail,
    BookOpen,
} from 'lucide-react';
import axios from 'axios';
import { router, usePage } from '@inertiajs/react';
import {
    IconButton,
    MainContent,
    PageContainer,
    PageHeader,
    typography,
} from '@/styles/shared';

const AboutSection = styled.section`
    background: ${(props) => props.theme.cardBg};
    padding: 3.5rem;
    border-radius: 1.5rem;
    border: 1px solid ${(props) => props.theme.background};
    box-shadow: 0 4px 24px rgba(0, 0, 0, 0.02);
    width: 100%;
    box-sizing: border-box;
    scroll-snap-align: start;
    margin-top: 4rem;

    display: grid;
    grid-template-columns: 1.2fr 0.8fr;
    gap: 4rem;
    align-items: start;

    @media (max-width: 1024px) {
        grid-template-columns: 1fr;
        gap: 2.5rem;
        padding: 2.5rem;
    }
`;

const AboutMainContent = styled.div`
    display: flex;
    flex-direction: column;
    gap: 2rem;

    span.meta-tag {
        color: ${(props) => props.theme.accent};
        font-size: ${typography.sizes.medium};
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.2em;
    }

    h2 {
        color: ${(props) => props.theme.brandText || props.theme.text};
        font-size: ${typography.sizes.large};
        font-weight: 800;
        margin: 0 0 0.5rem 0;
        line-height: 1.2;
        text-align: center;
    }

    p {
        color: ${(props) => props.theme.text};
        font-size: ${typography.sizes.small};
        line-height: 1.75;
        margin: 0;
        opacity: 0.85;
        text-align: justify;
    }
`;

const AboutSidePanel = styled.div`
    background: ${(props) => props.theme.background};
    padding: 2rem;
    border-radius: 1.25rem;
    border: 1px solid rgba(0, 0, 0, 0.03);
    display: flex;
    flex-direction: column;
    gap: 1.75rem;
`;

const SidePanelTitle = styled.h4`
    color: ${(props) => props.theme.text};
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.15em;
    margin: 0;
    padding-bottom: 0.75rem;
    border-bottom: 2px solid ${(props) => props.theme.accent}20;
`;

const MetaGridItem = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.35rem;

    label {
        color: ${(props) => props.theme.mutedText};
        font-size: ${typography.sizes.small};
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
    }

    span {
        color: ${(props) => props.theme.brandText || props.theme.text};
        font-size: ${typography.sizes.medium};
        font-weight: 600;
    }

    a {
        color: ${(props) => props.theme.accent};
        text-decoration: none;
        font-weight: 600;
        font-size: ${typography.sizes.medium};
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
        transition: opacity 0.2s;

        &:hover {
            opacity: 0.8;
        }
    }
`;

const SystemModulesList = styled.ul`
    margin: 0.1rem 0 0;
    padding-left: 0;
    list-style: none;
    color: ${(props) => props.theme.brandText || props.theme.text};
    font-size: ${typography.sizes.small};
    font-weight: 600;
    line-height: 1.65;
    opacity: 0.9;

    li {
        position: relative;
        padding-left: 1.1rem;
    }

    li::before {
        content: '';
        position: absolute;
        left: 0;
        top: 0.82em;
        width: 0.35rem;
        height: 0.35rem;
        border-radius: 999px;
        background: ${(props) => props.theme.accent};
        transform: translateY(-50%);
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

const GalleryImage = styled.div`
    width: calc((100% - 3rem) / 3);
    height: 520px;
    border-radius: 1.25rem;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
    flex-shrink: 0;
    cursor: pointer;
    position: relative;
    overflow: hidden;
    background: ${(props) => props.theme.background};

    img {
        width: 100%;
        height: 100%;
        object-fit: contain;
    }
`;

const GalleryNameOverlay = styled.div`
    position: absolute;
    z-index: 2;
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
        font-size: ${typography.sizes.medium};
        font-weight: 600;
        text-shadow: 0 1px 3px rgba(0, 0, 0, 0.5);
    }
`;

const SectionTitle = styled.h3`
    color: ${(props) => props.theme.text};
    text-transform: uppercase;
    font-size: ${typography.sizes.large};
    letter-spacing: 0.15em;
    font-weight: 800;
    margin-bottom: 1rem;
    text-align: center;
`;

const DashboardMainContent = styled(MainContent)`
    padding-bottom: 0.75rem;
`;

const PageFooter = styled.footer`
    border-top: 1px solid ${(props) => props.theme.mutedText}80;
    padding: 1.5rem 0;
    display: flex;
    flex-direction: row;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-start;
    gap: 2rem;
    width: 100%;
    box-sizing: border-box;
`;

const FooterLeft = styled.div`
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
`;

const FooterRight = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    flex-shrink: 0;
`;

const FooterHeading = styled.div`
    display: flex;
    align-items: center;
    gap: 0.5rem;
    color: ${(props) => props.theme.accent};
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.2em;
    margin: 0 0 0.5rem 0;

    img {
        width: 20px;
        height: 20px;
        object-fit: contain;
    }
`;

const FooterText = styled.p`
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.small};
    line-height: 1.7;
    margin: 0;
`;

const FooterEmail = styled.a`
    display: flex;
    align-items: center;
    gap: 0.4rem;
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.small};
    text-decoration: none;
    &:hover {
        color: ${(props) => props.theme.accent};
        text-decoration: underline;
    }
`;

const FooterCopyright = styled.p`
    flex-basis: 100%;
    margin: 0;
    padding-top: 1rem;
    border-top: 1px solid ${(props) => props.theme.mutedText}20;
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.small};
    font-weight: 600;
    text-align: center;
`;

const PipelineSection = styled.section`
    background: ${(props) => props.theme.cardBg};
    padding: 3rem;
    border-radius: 1.5rem;
    border: 1px solid ${(props) => props.theme.background};
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    width: 100%;
    box-sizing: border-box;
    text-align: center;
    scroll-snap-align: start;
    margin-bottom: 2rem;
`;

const PipelineLabel = styled.p`
    color: ${(props) => props.theme.brandText || props.theme.text};
    font-size: ${typography.sizes.large};
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.2em;
    margin: 0 0 0.5rem 0;
`;

const PipelineTitle = styled.h2`
    color: ${(props) => props.theme.accent};
    font-size: ${typography.sizes.large};
    font-weight: 800;
    margin: 0 0 0.8rem 0;
`;

const PipelineSubtitle = styled.p`
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.large};
    margin: 0 0 5rem 0;
`;

const PipelineGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4rem;
`;

const PipelineCard = styled.div`
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
`;

const PipelineIconCircle = styled.div`
    width: 72px;
    height: 72px;
    border-radius: 50%;
    background: ${(props) => props.theme.accent};
    display: flex;
    align-items: center;
    justify-content: center;
    color: white;
    margin-bottom: 0.75rem;
`;

const PipelineStepTitle = styled.h4`
    color: ${(props) => props.theme.text};
    font-size: ${typography.sizes.large};
    font-weight: 700;
    margin: 0;
`;

const PipelineStepDesc = styled.p`
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.medium};
    line-height: 1.5;
    margin: 0;
`;

const PipelineTryButton = styled.button`
    margin-top: 0.5rem;
    padding: 0.45rem 1.25rem;
    border-radius: 2rem;
    border: 2px solid ${(props) => props.theme.secondaryGreen};
    background: transparent;
    color: ${(props) => props.theme.secondaryGreen};
    font-size: ${typography.sizes.small};
    font-weight: 700;
    cursor: pointer;
    transition:
        background 0.2s,
        color 0.2s;

    &:hover {
        background: ${(props) => props.theme.secondaryGreen};
        color: white;
    }
`;

export default function Home() {
    const scrollRef = useRef<HTMLDivElement>(null);
    const recentScrollRef = useRef<HTMLDivElement>(null);
    const theme = useTheme() as any;
    const { auth } = usePage().props as any;
    const userName = auth?.user?.name ?? 'there';

    const [galleryImages, setGalleryImages] = useState<any[]>([]);
    const [recentSpecies, setRecentSpecies] = useState<any[]>([]);
    const [loading, setLoading] = useState<boolean>(true);

    useEffect(() => {
        const fetchDashboardContent = async () => {
            try {
                const response = await axios.get('/home-data');
                setGalleryImages(response.data.gallery || []);
                setRecentSpecies(response.data.recent || []);
            } catch (error) {
                console.error('Dashboard data fetch failed:', error);
            } finally {
                setLoading(false);
            }
        };
        fetchDashboardContent();
    }, []);

    const handleScroll = (direction: 'left' | 'right') => {
        if (scrollRef.current) {
            const scrollAmount = scrollRef.current.clientWidth;
            scrollRef.current.scrollBy({
                left: direction === 'left' ? -scrollAmount : scrollAmount,
                behavior: 'smooth',
            });
        }
    };

    const handleRecentScroll = (direction: 'left' | 'right') => {
        if (recentScrollRef.current) {
            const scrollAmount = recentScrollRef.current.clientWidth;
            recentScrollRef.current.scrollBy({
                left: direction === 'left' ? -scrollAmount : scrollAmount,
                behavior: 'smooth',
            });
        }
    };

    return (
        <PageContainer>
            <AppSidebar />

            <DashboardMainContent style={{ gap: '3rem' }}>
                <PageHeader>
                    <h1>
                        Welcome, <span>{userName}</span>
                    </h1>
                    <p>Sarawak Herbarium Digitisation Platform</p>
                </PageHeader>

                <PipelineSection>
                    <SectionTitle>Our Pipeline</SectionTitle>
                    <PipelineTitle>How It Works</PipelineTitle>
                    <PipelineSubtitle>
                        Three powerful features that drive our digitisation
                        platform.
                    </PipelineSubtitle>
                    <PipelineGrid>
                        <PipelineCard>
                            <PipelineIconCircle>
                                <ScanText size={32} />
                            </PipelineIconCircle>
                            <PipelineStepTitle>
                                OCR + HerbaScan
                            </PipelineStepTitle>
                            <PipelineStepDesc>
                                Extracts text from plant images or labels with
                                leaf measurement and masking analysis.
                            </PipelineStepDesc>
                            <PipelineTryButton
                                onClick={() => router.get('/digitisation')}
                            >
                                Try it out
                            </PipelineTryButton>
                        </PipelineCard>
                        <PipelineCard>
                            <PipelineIconCircle>
                                <Microscope size={32} />
                            </PipelineIconCircle>
                            <PipelineStepTitle>
                                Cross-Domain Identification
                            </PipelineStepTitle>
                            <PipelineStepDesc>
                                Species identification across domains leverages
                                herbarium sheets to identify field samples.
                            </PipelineStepDesc>
                            <PipelineTryButton
                                onClick={() => router.get('/identification')}
                            >
                                Try it out
                            </PipelineTryButton>
                        </PipelineCard>
                        <PipelineCard>
                            <PipelineIconCircle>
                                <PieChart size={32} />
                            </PipelineIconCircle>
                            <PipelineStepTitle>
                                Data Analytics
                            </PipelineStepTitle>
                            <PipelineStepDesc>
                                Explores specimen statistics, species
                                distribution, coordinate coverage, and
                                collection trends.
                            </PipelineStepDesc>
                            <PipelineTryButton
                                onClick={() => router.get('/stats')}
                            >
                                Try it out
                            </PipelineTryButton>
                        </PipelineCard>
                    </PipelineGrid>
                </PipelineSection>

                <div style={{ scrollSnapAlign: 'start', marginBottom: '4rem' }}>
                    <SectionTitle style={{ marginTop: '4rem' }}>
                        Herbarium Gallery
                    </SectionTitle>
                    <GalleryWrapper>
                        <IconButton onClick={() => handleScroll('left')}>
                            <ChevronLeft size={24} />
                        </IconButton>

                        <CarouselContainer ref={scrollRef}>
                            {loading ? (
                                <div
                                    style={{
                                        padding: '20px',
                                        color: theme.mutedText,
                                    }}
                                >
                                    Loading gallery items...
                                </div>
                            ) : (
                                galleryImages.map((item: any, index) => (
                                    <GalleryImage
                                        key={index}
                                        onClick={() => {
                                            router.get('/plant-details', {
                                                sheet_id: item.id,
                                            });
                                        }}
                                        style={{ cursor: 'pointer' }}
                                    >
                                        <img
                                            src={item.image_path}
                                            alt={item.name}
                                        />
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

                <div style={{ scrollSnapAlign: 'start', marginBottom: '4rem' }}>
                    <SectionTitle style={{ marginTop: '4rem' }}>
                        Recent Herbarium Added
                    </SectionTitle>
                    <GalleryWrapper>
                        <IconButton onClick={() => handleRecentScroll('left')}>
                            <ChevronLeft size={24} />
                        </IconButton>
                        <CarouselContainer ref={recentScrollRef}>
                            {loading ? (
                                <div
                                    style={{
                                        padding: '20px',
                                        color: theme.mutedText,
                                    }}
                                >
                                    Loading recent items...
                                </div>
                            ) : (
                                recentSpecies.map((plant, i) => (
                                    <GalleryImage
                                        key={i}
                                        onClick={() =>
                                            router.get('/plant-details', {
                                                sheet_id: plant.id,
                                            })
                                        }
                                        style={{ cursor: 'pointer' }}
                                    >
                                        <img
                                            src={plant.image}
                                            alt={plant.name}
                                        />
                                        <GalleryNameOverlay>
                                            <span>
                                                {formatScientificName(
                                                    plant.name,
                                                )}
                                            </span>
                                        </GalleryNameOverlay>
                                    </GalleryImage>
                                ))
                            )}
                        </CarouselContainer>

                        <IconButton onClick={() => handleRecentScroll('right')}>
                            <ChevronRight size={24} />
                        </IconButton>
                    </GalleryWrapper>
                </div>

                <AboutSection>
                    <AboutMainContent>
                        <div
                            style={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.8rem',
                            }}
                        >
                            <h2>Project Overview</h2>
                            <p>
                                Automated Digitisation and Information
                                Extraction from Herbarium Specimens is a project
                                developed in collaboration with the Neuon Ai.
                                The project aims to digitise herbarium specimens
                                by converting physical plant records into
                                accessible digital data. By automatically
                                extracting important information such as species
                                names, collection dates, and collection
                                locations from specimen images, the system helps
                                preserve and manage botanical records more
                                efficiently. The project supports biodiversity
                                research, conservation efforts, and educational
                                purposes by improving access to herbarium data
                                in Sarawak.
                            </p>
                        </div>
                        <div
                            style={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.8rem',
                            }}
                        >
                            <h2>About the Initiative</h2>
                            <p>
                                The platform integrates custom-trained Optical
                                Character Recognition (OCR) systems and
                                automated parsing workflows to handle dense
                                labels smoothly. Backed by cutting-edge
                                cross-domain computer vision modeling, it links
                                contemporary field research directly with
                                cataloged herbarium sheets to streamline
                                biodiversity workflows.
                            </p>
                            <p>
                                By rendering legacy collections fully open and
                                searchable, the system accelerates scientific
                                output for global taxonomists, regional
                                conservation groups, and ecological educators
                                dedicated to mapping and tracking critical
                                forest distributions.
                            </p>
                        </div>
                    </AboutMainContent>

                    <AboutSidePanel>
                        <SidePanelTitle>Project Metadata</SidePanelTitle>

                        <MetaGridItem>
                            <label>Collaboration Partner</label>
                            <span>Neuon AI</span>
                        </MetaGridItem>

                        <MetaGridItem>
                            <label>Core Pipeline Focus</label>
                            <span>Machine Vision & Text Extraction</span>
                        </MetaGridItem>

                        <MetaGridItem>
                            <label>Target Region</label>
                            <span>Sarawak, Malaysian Borneo</span>
                        </MetaGridItem>

                        <MetaGridItem>
                            <label>System Modules</label>
                            <span
                                style={{
                                    fontSize: '0.9rem',
                                    fontWeight: 500,
                                    opacity: 0.9,
                                }}
                            >
                                â€¢ Label Parsing Engine (OCR)
                                <br />
                                â€¢ Cross-Domain Identification
                                <br />
                                â€¢ LeafMachine2 Analysis
                            </span>
                        </MetaGridItem>
                    </AboutSidePanel>
                </AboutSection>

                <PageFooter>
                    <FooterLeft>
                        <FooterHeading>
                            <BookOpen size={16} />
                            Acknowledgement &amp; Disclaimer
                        </FooterHeading>
                        <FooterText>
                            This project was developed in conjunction with
                            COS40005 Computing Technology Project A at Swinburne
                            University of Technology Sarawak Campus, under the
                            guidance of Ts. Dr. Lee Sue Han. All specimen data,
                            images, and AI-generated predictions are provided
                            for reference only and require expert verification
                            before use in scientific publications or
                            conservation assessments.
                        </FooterText>
                    </FooterLeft>

                    <FooterRight>
                        <FooterHeading>Students Involved</FooterHeading>
                        <FooterEmail href="mailto:102787350@swinburne.edu.my">
                            <Mail size={13} />
                            Natalie ROBERT
                        </FooterEmail>
                        <FooterEmail href="mailto:102789314@swinburne.edu.my">
                            <Mail size={13} />
                            Li Ying YEO
                        </FooterEmail>
                        <FooterEmail href="mailto:102787389@swinburne.edu.my">
                            <Mail size={13} />
                            Phyllis Kai Qi YONG
                        </FooterEmail>
                        <FooterEmail href="mailto:102788997@swinburne.edu.my">
                            <Mail size={13} />
                            Damian Wei-Quan CHOY
                        </FooterEmail>
                        <FooterEmail href="mailto:104381424@swinburne.edu.my">
                            <Mail size={13} />
                            Michael Joo Jia WONG
                        </FooterEmail>
                    </FooterRight>
                    <FooterCopyright>
                        &copy; {new Date().getFullYear()} HerbaScan. All rights
                        reserved.
                    </FooterCopyright>
                </PageFooter>
            </DashboardMainContent>
        </PageContainer>
    );
}
