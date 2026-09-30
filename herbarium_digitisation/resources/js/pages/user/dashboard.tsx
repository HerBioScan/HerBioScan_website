import { router, usePage } from '@inertiajs/react';
import axios from 'axios';
import {
    ChevronLeft,
    ChevronRight,
    ChevronDown,
    ChevronUp,
    ScanLine,
    Microscope,
    BarChart3,
    Mail,
    BookOpen,
    RefreshCw,
} from 'lucide-react';
import React, { useRef, useState, useEffect } from 'react';
import styled, { useTheme } from 'styled-components';
import { AppSidebar } from '@/components/app-sidebar';
import { useServiceStatus } from '@/hooks/use-service-status';
import { formatScientificName } from '@/lib/formatScientificName';
import { useTranslation } from '@/lib/i18n';
import { rankServices, SERVICE_ICONS, statusToneFor } from '@/lib/serviceStatus';
import {
    IconButton,
    MainContent,
    PageContainer,
    PageHeader,
    StatusBadge,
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

const StatusWidget = styled.div`
    align-self: flex-start;
    width: 320px;
    max-width: 100%;
    background: ${(props) => props.theme.cardBg};
    border: 1px solid ${(props) => props.theme.background};
    border-radius: 1rem;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    overflow: hidden;
    margin-bottom: 2rem;
`;

const StatusWidgetHeaderRow = styled.div`
    display: flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.6rem 0.6rem 0.6rem 1rem;
`;

const StatusWidgetToggle = styled.button`
    flex: 1;
    display: flex;
    align-items: center;
    gap: 0.65rem;
    background: transparent;
    border: none;
    padding: 0.15rem 0;
    cursor: pointer;
    text-align: left;
    color: inherit;
`;

const StatusDot = styled.span<{ $tone: 'success' | 'warning' | 'error' | 'neutral' }>`
    width: 9px;
    height: 9px;
    border-radius: 50%;
    flex-shrink: 0;
    background: ${(props) => {
        switch (props.$tone) {
            case 'success':
                return '#22c55e';
            case 'warning':
                return '#f59e0b';
            case 'error':
                return '#ef4444';
            default:
                return props.theme.mutedText;
        }
    }};
`;

const StatusWidgetLabel = styled.span`
    flex: 1;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    color: ${(props) => props.theme.text};
`;

const StatusWidgetIconBtn = styled.button<{ $spinning?: boolean }>`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    border: none;
    background: transparent;
    color: ${(props) => props.theme.mutedText};
    cursor: pointer;
    transition:
        background 0.2s,
        color 0.2s;

    &:hover:not(:disabled) {
        background: ${(props) => props.theme.background};
        color: ${(props) => props.theme.accent};
    }

    &:disabled {
        opacity: 0.6;
        cursor: default;
    }

    svg {
        animation: ${(props) =>
            props.$spinning ? 'status-widget-spin 0.8s linear infinite' : 'none'};
    }

    @keyframes status-widget-spin {
        from {
            transform: rotate(0deg);
        }
        to {
            transform: rotate(360deg);
        }
    }
`;

const StatusWidgetPanel = styled.div`
    border-top: 1px solid ${(props) => props.theme.background};
    padding: 0.4rem;
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
`;

const StatusWidgetRow = styled.div`
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.45rem 0.6rem;
    border-radius: 0.6rem;
    color: ${(props) => props.theme.accent};

    &:hover {
        background: ${(props) => props.theme.background};
    }
`;

const StatusWidgetRowLabel = styled.span`
    flex: 1;
    font-size: ${typography.sizes.small};
    color: ${(props) => props.theme.text};
    font-weight: 600;
`;

const StatusWidgetFooter = styled.div`
    padding: 0.35rem 0.6rem 0.6rem;
`;

const StatusWidgetLink = styled.button`
    width: 100%;
    background: transparent;
    border: none;
    padding: 0.5rem 0.6rem;
    border-radius: 0.6rem;
    color: ${(props) => props.theme.accent};
    font-size: ${typography.sizes.small};
    font-weight: 700;
    text-align: left;
    cursor: pointer;

    &:hover {
        background: ${(props) => props.theme.background};
    }
`;

// Manual on/off switch for the service status widget below - flip to false
// to hide it from the user-facing home page without ripping the feature out.
const SHOW_SERVICE_STATUS = true;

export default function Home() {
    const scrollRef = useRef<HTMLDivElement>(null);
    const recentScrollRef = useRef<HTMLDivElement>(null);
    const theme = useTheme() as any;
    const { t } = useTranslation();
    const { auth } = usePage().props as any;
    const userName = auth?.user?.name ?? t('common.guest');

    const [galleryImages, setGalleryImages] = useState<any[]>([]);
    const [recentSpecies, setRecentSpecies] = useState<any[]>([]);
    const [loading, setLoading] = useState<boolean>(true);

    const {
        services: serviceStatuses,
        loading: statusLoading,
        checked: statusChecked,
        refresh: refreshServiceStatus,
    } = useServiceStatus(SHOW_SERVICE_STATUS);
    const [statusExpanded, setStatusExpanded] = useState<boolean>(false);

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
                        {t('dashboard.hero.welcome')} <span>{userName}</span>
                    </h1>
                    <p>{t('dashboard.hero.subtitle')}</p>
                </PageHeader>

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
                    <PipelineGrid>
                        <PipelineCard>
                            <PipelineIconCircle>
                                <ScanLine size={32} />
                            </PipelineIconCircle>
                            <PipelineStepTitle>
                                {t('dashboard.pipeline.ocr.title')}
                            </PipelineStepTitle>
                            <PipelineStepDesc>
                                {t('dashboard.pipeline.ocr.desc')}
                            </PipelineStepDesc>
                            <PipelineTryButton
                                onClick={() => router.get('/digitisation')}
                            >
                                {t('dashboard.pipeline.tryItOut')}
                            </PipelineTryButton>
                        </PipelineCard>
                        <PipelineCard>
                            <PipelineIconCircle>
                                <Microscope size={32} />
                            </PipelineIconCircle>
                            <PipelineStepTitle>
                                {t('dashboard.pipeline.crossDomain.title')}
                            </PipelineStepTitle>
                            <PipelineStepDesc>
                                {t('dashboard.pipeline.crossDomain.desc')}
                            </PipelineStepDesc>
                            <PipelineTryButton
                                onClick={() => router.get('/identification')}
                            >
                                {t('dashboard.pipeline.tryItOut')}
                            </PipelineTryButton>
                        </PipelineCard>
                        <PipelineCard>
                            <PipelineIconCircle>
                                <BarChart3 size={32} />
                            </PipelineIconCircle>
                            <PipelineStepTitle>
                                {t('dashboard.pipeline.analytics.title')}
                            </PipelineStepTitle>
                            <PipelineStepDesc>
                                {t('dashboard.pipeline.analytics.desc')}
                            </PipelineStepDesc>
                            <PipelineTryButton
                                onClick={() => router.get('/stats')}
                            >
                                {t('dashboard.pipeline.tryItOut')}
                            </PipelineTryButton>
                        </PipelineCard>
                    </PipelineGrid>
                </PipelineSection>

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
                                <div
                                    style={{
                                        padding: '20px',
                                        color: theme.mutedText,
                                    }}
                                >
                                    {t('dashboard.gallery.loading')}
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

                <div style={{ scrollSnapAlign: 'start', marginBottom: '4rem' }}>
                    <SectionTitle style={{ marginTop: '4rem' }}>
                        {t('dashboard.recent.title')}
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
                                    {t('dashboard.recent.loading')}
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
                            </span>
                        </MetaGridItem>
                    </AboutSidePanel>
                </AboutSection>

                {SHOW_SERVICE_STATUS &&
                    (() => {
                        const ranked = rankServices(
                            serviceStatuses,
                            statusChecked,
                        );
                        const topRanked = ranked.slice(0, 5);
                        const onlineCount = serviceStatuses.filter(
                            (s) => s.status === 'online',
                        ).length;
                        const summaryTone: 'success' | 'warning' | 'error' | 'neutral' =
                            !statusChecked
                                ? 'neutral'
                                : onlineCount === 0
                                  ? 'error'
                                  : onlineCount === serviceStatuses.length
                                    ? 'success'
                                    : 'warning';

                        return (
                            <StatusWidget>
                                <StatusWidgetHeaderRow>
                                    <StatusWidgetToggle
                                        onClick={() =>
                                            setStatusExpanded((v) => !v)
                                        }
                                        aria-expanded={statusExpanded}
                                    >
                                        <StatusDot $tone={summaryTone} />
                                        <StatusWidgetLabel>
                                            {statusChecked
                                                ? t(
                                                      'dashboard.serviceStatus.summary',
                                                      {
                                                          online: onlineCount,
                                                          total: serviceStatuses.length,
                                                      },
                                                  )
                                                : t(
                                                      'dashboard.serviceStatus.pending',
                                                  )}
                                        </StatusWidgetLabel>
                                        {statusExpanded ? (
                                            <ChevronUp size={16} />
                                        ) : (
                                            <ChevronDown size={16} />
                                        )}
                                    </StatusWidgetToggle>
                                    <StatusWidgetIconBtn
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            refreshServiceStatus();
                                        }}
                                        disabled={statusLoading}
                                        $spinning={statusLoading}
                                        aria-label={t(
                                            'dashboard.serviceStatus.refresh',
                                        )}
                                    >
                                        <RefreshCw size={14} />
                                    </StatusWidgetIconBtn>
                                </StatusWidgetHeaderRow>

                                {statusExpanded && (
                                    <StatusWidgetPanel>
                                        {topRanked.map(({ key, status }) => {
                                            const Icon = SERVICE_ICONS[key];
                                            return (
                                                <StatusWidgetRow key={key}>
                                                    <Icon size={16} />
                                                    <StatusWidgetRowLabel>
                                                        {t(
                                                            `dashboard.serviceStatus.services.${key}`,
                                                        )}
                                                    </StatusWidgetRowLabel>
                                                    <StatusBadge
                                                        $inline
                                                        $tone={statusToneFor(
                                                            status,
                                                        )}
                                                    >
                                                        {t(
                                                            `dashboard.serviceStatus.status.${status}`,
                                                        )}
                                                    </StatusBadge>
                                                </StatusWidgetRow>
                                            );
                                        })}
                                        <StatusWidgetFooter>
                                            <StatusWidgetLink
                                                type="button"
                                                onClick={() =>
                                                    router.get('/profile')
                                                }
                                            >
                                                {t(
                                                    'dashboard.serviceStatus.viewAll',
                                                )}
                                            </StatusWidgetLink>
                                        </StatusWidgetFooter>
                                    </StatusWidgetPanel>
                                )}
                            </StatusWidget>
                        );
                    })()}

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
                        {t('dashboard.footer.copyright', {
                            year: new Date().getFullYear(),
                        })}
                    </FooterCopyright>
                </PageFooter>
            </DashboardMainContent>
        </PageContainer>
    );
}
