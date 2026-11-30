import { router, usePage } from '@inertiajs/react';
import axios from 'axios';
import {
    ChevronLeft,
    ChevronRight,
    ScanLine,
    Microscope,
    Sprout,
    Map as MapIcon,
    ChartNoAxesCombined,
    ArrowUpRight,
    Mail,
    BookOpen,
} from 'lucide-react';
import React, { useRef, useState, useEffect } from 'react';
import styled from 'styled-components';
import { currentLocation } from '@/lib/backNavigation';
import { AppSidebar } from '@/components/app-sidebar';
import { LoadingIndicator } from '@/components/loading-indicator';
import { useNoImageFallback } from '@/components/no-image';
import { LanguageSwitcher } from '@/components/language-switcher';
import { formatScientificName } from '@/lib/formatScientificName';
import { useTranslation } from '@/lib/i18n';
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
    padding: 2rem;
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
    font-size: ${typography.sizes.medium};
    font-weight: 800;
    margin: 0 0 0.6rem 0;
`;

const PipelineSubtitle = styled.p`
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.medium};
    margin: 0 0 2rem 0;
`;

const WorkflowSection = styled(PipelineSection)`
    padding: 1.25rem 1.5rem 1.5rem;

    h3 {
        margin-bottom: 0.3rem;
    }
`;

const WorkflowBlock = styled.div`
    max-width: 1200px;
    margin: 0 auto;
`;

const WorkflowIntro = styled.p`
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.small};
    line-height: 1.5;
    margin: 0 0 0.75rem;
`;

const WorkflowFrame = styled.div`
    max-width: 1100px;
    margin: 0 auto;
    border-radius: 0.8rem;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.1);
    overflow: hidden;

    img {
        display: block;
        /* The PNG is transparent, so let the card show through. Its last 30px
           (of 6138) are empty, which read as a gap beside the Knowledge box;
           overscan by that fraction and let the frame clip it. */
        width: calc(100% * 6138 / 6108);
        max-width: none;
        height: auto;
    }
`;

const WorkflowStages = styled.div`
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 0.75rem;
    /* Clears the frame's 28px-blur drop shadow above. */
    margin-top: 2.5rem;
    text-align: left;

    @media (max-width: 1024px) {
        grid-template-columns: 1fr;
    }

    @media (max-width: 600px) {
        grid-template-columns: 1fr;
    }
`;

const WorkflowStage = styled.div`
    padding: 0.6rem 0.75rem;
    border-radius: 0.6rem;
    background: ${(props) => props.theme.background};
`;

const WorkflowStageTitle = styled.h4`
    margin: 0 0 0.25rem;
    color: ${(props) => props.theme.accent};
    font-size: 0.9rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
`;

const WorkflowStageDesc = styled.p`
    margin: 0;
    color: ${(props) => props.theme.mutedText};
    font-size: 0.85rem;
    line-height: 1.4;
`;

const StepGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 1.25rem;
    text-align: left;

    @media (max-width: 1100px) {
        grid-template-columns: repeat(3, 1fr);
    }

    @media (max-width: 680px) {
        grid-template-columns: repeat(2, 1fr);
    }

    @media (max-width: 420px) {
        grid-template-columns: 1fr;
    }
`;

const StepCard = styled.button`
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    height: 100%;
    gap: 0.6rem;
    padding: 1.25rem;
    border-radius: 1rem;
    border: 1px solid ${(props) => props.theme.background};
    background: ${(props) => props.theme.background};
    text-align: left;
    cursor: pointer;
    font: inherit;
    transition:
        box-shadow 0.15s ease,
        border-color 0.15s ease;

    &:hover {
        box-shadow: 0 10px 24px rgba(0, 0, 0, 0.1);
        border-color: ${(props) => props.theme.secondaryGreen};
    }

    /* Connector chevron to the next step -- only once the grid is a
       single row of 5 (matches StepGrid's 1100px breakpoint); hidden
       once cards wrap, since the next step then sits below, not beside. */
    @media (min-width: 1101px) {
        &:not(:last-child)::after {
            content: '';
            position: absolute;
            top: 50%;
            right: -0.95rem;
            width: 9px;
            height: 9px;
            border-top: 2px solid ${(props) => props.theme.mutedText};
            border-right: 2px solid ${(props) => props.theme.mutedText};
            transform: translateY(-50%) rotate(45deg);
            opacity: 0.6;
            pointer-events: none;
        }
    }
`;

const StepHeader = styled.div`
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.2rem;
`;

const StepIconCircle = styled.div`
    flex-shrink: 0;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: ${(props) => props.theme.accent};
    display: flex;
    align-items: center;
    justify-content: center;
    color: white;
    margin-bottom: 0.3rem;

    svg {
        width: 20px;
        height: 20px;
    }
`;

const StepHeaderText = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    min-width: 0;
`;

const StepNumber = styled.span`
    color: ${(props) => props.theme.accent};
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.18em;
`;

const StepTitle = styled.h4`
    color: ${(props) => props.theme.text};
    font-size: ${typography.sizes.medium};
    font-weight: 700;
    margin: 0;
`;

const StepPages = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
`;

const StepPageLine = styled.p`
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.small};
    line-height: 1.5;
    margin: 0;
`;

const StepPageName = styled.span`
    color: ${(props) => props.theme.text};
    font-weight: 700;
`;

const StepCornerLink = styled.span`
    position: absolute;
    top: 1.25rem;
    right: 1.25rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 38px;
    border-radius: 50%;
    background: ${(props) => props.theme.cardBg};
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
    color: ${(props) => props.theme.secondaryGreen};
    transition:
        background 0.15s ease,
        color 0.15s ease;

    svg {
        width: 18px;
        height: 18px;
    }

    ${StepCard}:hover & {
        background: ${(props) => props.theme.secondaryGreen};
        color: white;
        opacity: 1;
    }
`;

const HeaderRow = styled.div`
    margin-bottom: -1.25rem;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
`;

const HeaderActions = styled.div`
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-shrink: 0;
`;

const workflowStages = [
    {
        key: 'extraction',
        titleKey:
            'dashboard.pipeline.workflow.stages.extraction.title' as const,
        descKey: 'dashboard.pipeline.workflow.stages.extraction.desc' as const,
    },
    {
        key: 'information',
        titleKey:
            'dashboard.pipeline.workflow.stages.information.title' as const,
        descKey: 'dashboard.pipeline.workflow.stages.information.desc' as const,
    },
    {
        key: 'knowledge',
        titleKey: 'dashboard.pipeline.workflow.stages.knowledge.title' as const,
        descKey: 'dashboard.pipeline.workflow.stages.knowledge.desc' as const,
    },
];

const pipelineSteps = [
    {
        key: 'digitise',
        titleKey: 'dashboard.pipeline.digitise.title' as const,
        pages: [
            {
                nameKey: 'nav.digitisation' as const,
                descKey: 'dashboard.pipeline.digitise.pageDesc' as const,
            },
        ],
        icon: <ScanLine size={24} />,
        href: '/digitisation',
    },
    {
        key: 'catalog',
        titleKey: 'dashboard.pipeline.catalog.title' as const,
        pages: [
            {
                nameKey: 'nav.species' as const,
                descKey: 'dashboard.pipeline.catalog.pageDesc' as const,
            },
        ],
        icon: <Sprout size={24} />,
        href: '/species',
    },
    {
        key: 'identify',
        titleKey: 'dashboard.pipeline.identify.title' as const,
        pages: [
            {
                nameKey: 'nav.identification' as const,
                descKey: 'dashboard.pipeline.identify.pageDesc' as const,
            },
        ],
        icon: <Microscope size={24} />,
        href: '/identification',
    },
    {
        key: 'explore',
        titleKey: 'dashboard.pipeline.explore.title' as const,
        pages: [
            {
                nameKey: 'nav.map' as const,
                descKey: 'dashboard.pipeline.explore.page1Desc' as const,
            },
            {
                nameKey: 'nav.speciesDistribution' as const,
                descKey: 'dashboard.pipeline.explore.page2Desc' as const,
            },
        ],
        icon: <MapIcon size={24} />,
        href: '/map',
    },
    {
        key: 'stats',
        titleKey: 'dashboard.pipeline.stats.title' as const,
        pages: [
            {
                nameKey: 'nav.statistics' as const,
                descKey: 'dashboard.pipeline.stats.pageDesc' as const,
            },
        ],
        icon: <ChartNoAxesCombined size={24} />,
        href: '/stats',
    },
];

export default function Home() {
    const scrollRef = useRef<HTMLDivElement>(null);
    const { t } = useTranslation();
    const noImage = useNoImageFallback();
    const { auth } = usePage().props as any;
    const userName = auth?.user?.name ?? t('common.guest');

    const [galleryImages, setGalleryImages] = useState<any[]>([]);
    const [loading, setLoading] = useState<boolean>(true);

    useEffect(() => {
        const fetchDashboardContent = async () => {
            try {
                const response = await axios.get('/home-data');
                setGalleryImages(response.data.gallery || []);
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

    return (
        <PageContainer>
            <AppSidebar />

            <DashboardMainContent style={{ gap: '3rem' }}>
                <HeaderRow>
                    <PageHeader>
                        <h1>
                            {t('dashboard.hero.welcome')}{' '}
                            <span>{userName}</span>
                        </h1>
                        <p>{t('dashboard.hero.subtitle')}</p>
                    </PageHeader>
                    <HeaderActions>
                        <LanguageSwitcher />
                    </HeaderActions>
                </HeaderRow>

                <PipelineSection>
                    <SectionTitle>
                        {t('dashboard.pipeline.eyebrow')}
                    </SectionTitle>
                    <PipelineTitle>
                        {t('dashboard.pipeline.title')}
                    </PipelineTitle>
                    <PipelineSubtitle>
                        {t('dashboard.pipeline.subtitle')}
                    </PipelineSubtitle>

                    <StepGrid>
                        {pipelineSteps.map((step, i) => (
                            <StepCard
                                key={step.key}
                                onClick={() => router.get(step.href)}
                                aria-label={`${t(step.titleKey)} — ${t('dashboard.pipeline.tryItOut')}`}
                            >
                                <StepCornerLink aria-hidden="true">
                                    <ArrowUpRight />
                                </StepCornerLink>
                                <StepHeader>
                                    <StepIconCircle>{step.icon}</StepIconCircle>
                                    <StepHeaderText>
                                        <StepNumber>
                                            {String(i + 1).padStart(2, '0')}
                                        </StepNumber>
                                        <StepTitle>
                                            {t(step.titleKey)}
                                        </StepTitle>
                                    </StepHeaderText>
                                </StepHeader>
                                <StepPages>
                                    {step.pages.map((page) => (
                                        <StepPageLine key={page.nameKey}>
                                            <StepPageName>
                                                {t(page.nameKey)}:
                                            </StepPageName>{' '}
                                            {t(page.descKey)}
                                        </StepPageLine>
                                    ))}
                                </StepPages>
                            </StepCard>
                        ))}
                    </StepGrid>
                </PipelineSection>

                <WorkflowSection>
                    <WorkflowBlock>
                        <SectionTitle>
                            {t('dashboard.pipeline.workflow.title')}
                        </SectionTitle>
                        <WorkflowIntro>
                            {t('dashboard.pipeline.workflow.intro')}
                        </WorkflowIntro>
                        <WorkflowFrame>
                            <img
                                src="/SystemWorkflow.png"
                                alt={t('dashboard.pipeline.workflow.alt')}
                                loading="lazy"
                            />
                        </WorkflowFrame>
                        <WorkflowStages>
                            {workflowStages.map((stage, i) => (
                                <WorkflowStage key={stage.key}>
                                    <WorkflowStageTitle>
                                        {i + 1}. {t(stage.titleKey)}
                                    </WorkflowStageTitle>
                                    <WorkflowStageDesc>
                                        {t(stage.descKey)}
                                    </WorkflowStageDesc>
                                </WorkflowStage>
                            ))}
                        </WorkflowStages>
                    </WorkflowBlock>
                </WorkflowSection>

                <div style={{ scrollSnapAlign: 'start', marginBottom: '4rem' }}>
                    <SectionTitle style={{ marginTop: '4rem' }}>
                        {t('dashboard.gallery.title')}
                    </SectionTitle>
                    <GalleryWrapper>
                        <IconButton onClick={() => handleScroll('left')}>
                            <ChevronLeft size={24} />
                        </IconButton>

                        <CarouselContainer ref={scrollRef}>
                            {loading ? (
                                <LoadingIndicator
                                    label={t('dashboard.gallery.loading')}
                                />
                            ) : (
                                galleryImages.map((item: any, index) => (
                                    <GalleryImage
                                        key={index}
                                        onClick={() => {
                                            router.get('/plant-details', {
                                                sheet_id: item.id,
                                                from: currentLocation(),
                                            });
                                        }}
                                        style={{ cursor: 'pointer' }}
                                    >
                                        <img
                                            src={item.image_path || noImage.src}
                                            alt={item.name}
                                            onError={noImage.onError}
                                        />
                                        <GalleryNameOverlay>
                                            <span>
                                                {formatScientificName(
                                                    item.name,
                                                    t(
                                                        'dashboard.gallery.unknownSpecies',
                                                    ),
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

                <AboutSection>
                    <AboutMainContent>
                        <div
                            style={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.8rem',
                            }}
                        >
                            <h2>{t('dashboard.about.overview.title')}</h2>
                            <p>{t('dashboard.about.overview.body')}</p>
                        </div>
                        <div
                            style={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.8rem',
                            }}
                        >
                            <h2>{t('dashboard.about.initiative.title')}</h2>
                            <p>{t('dashboard.about.initiative.body1')}</p>
                            <p>{t('dashboard.about.initiative.body2')}</p>
                        </div>
                    </AboutMainContent>

                    <AboutSidePanel>
                        <SidePanelTitle>
                            {t('dashboard.about.metadata.title')}
                        </SidePanelTitle>

                        <MetaGridItem>
                            <label>
                                {t(
                                    'dashboard.about.metadata.collaborationPartner',
                                )}
                            </label>
                            <span>Neuon AI</span>
                        </MetaGridItem>

                        <MetaGridItem>
                            <label>
                                {t(
                                    'dashboard.about.metadata.corePipelineFocus',
                                )}
                            </label>
                            <span>
                                {t(
                                    'dashboard.about.metadata.corePipelineFocusValue',
                                )}
                            </span>
                        </MetaGridItem>

                        <MetaGridItem>
                            <label>
                                {t('dashboard.about.metadata.targetRegion')}
                            </label>
                            <span>
                                {t(
                                    'dashboard.about.metadata.targetRegionValue',
                                )}
                            </span>
                        </MetaGridItem>

                        <MetaGridItem>
                            <label>
                                {t('dashboard.about.metadata.systemModules')}
                            </label>
                            <span
                                style={{
                                    fontSize: '0.9rem',
                                    fontWeight: 500,
                                    opacity: 0.9,
                                }}
                            >
                                •{' '}
                                {t(
                                    'dashboard.about.metadata.moduleLabelParsing',
                                )}
                                <br />•{' '}
                                {t(
                                    'dashboard.about.metadata.moduleCrossDomain',
                                )}
                                <br />•{' '}
                                {t('dashboard.about.metadata.moduleHerbascan')}
                                <br />•{' '}
                                {t('dashboard.about.metadata.moduleCatalogue')}
                                <br />•{' '}
                                {t('dashboard.about.metadata.moduleDistribution')}
                            </span>
                        </MetaGridItem>
                    </AboutSidePanel>
                </AboutSection>

                <PageFooter>
                    <FooterLeft>
                        <FooterHeading>
                            <BookOpen size={16} />
                            {t('dashboard.acknowledgement.heading')}
                        </FooterHeading>
                        <FooterText>
                            {t('dashboard.acknowledgement.body')}
                        </FooterText>
                    </FooterLeft>

                    <FooterRight>
                        <FooterHeading>
                            {t('dashboard.studentsInvolved.heading')}
                        </FooterHeading>
                        <FooterEmail href="mailto:102787350@students.swinburne.edu.my">
                            <Mail size={13} />
                            Natalie ROBERT
                        </FooterEmail>
                        <FooterEmail href="mailto:102789314@students.swinburne.edu.my">
                            <Mail size={13} />
                            Li Ying YEO
                        </FooterEmail>
                        <FooterEmail href="mailto:102787389@students.swinburne.edu.my">
                            <Mail size={13} />
                            Phyllis Kai Qi YONG
                        </FooterEmail>
                        <FooterEmail href="mailto:102788997@students.swinburne.edu.my">
                            <Mail size={13} />
                            Damian Wei-Quan CHOY
                        </FooterEmail>
                        <FooterEmail href="mailto:104381424@students.swinburne.edu.my">
                            <Mail size={13} />
                            Michael Joo Jia WONG
                        </FooterEmail>
                    </FooterRight>
                    <FooterCopyright>
                        {t('dashboard.footer.copyright', {
                            year: new Date().getFullYear(),
                        })}
                    </FooterCopyright>
                </PageFooter>
            </DashboardMainContent>
        </PageContainer>
    );
}
