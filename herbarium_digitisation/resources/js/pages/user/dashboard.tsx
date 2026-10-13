import { router, usePage } from '@inertiajs/react';
import axios from 'axios';
import {
    ChevronLeft,
    ChevronRight,
    ScanLine,
    Microscope,
    BarChart3,
    Mail,
    BookOpen,
} from 'lucide-react';
import React, { useRef, useState, useEffect } from 'react';
import styled, { useTheme } from 'styled-components';
import { AppSidebar } from '@/components/app-sidebar';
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
    margin: 0 0 3rem 0;
`;

const WorkflowSection = styled(PipelineSection)`
    padding: 1.5rem 2rem 2rem;

    h3 {
        margin-bottom: 0.4rem;
    }
`;

const WorkflowBlock = styled.div`
    max-width: 960px;
    margin: 0 auto;
`;

const WorkflowIntro = styled.p`
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.medium};
    line-height: 1.6;
    margin: 0 0 1rem;
`;

const WorkflowFrame = styled.div`
    max-width: 760px;
    margin: 0 auto;
    border-radius: 1rem;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.1);
    overflow: hidden;
    background: #fff;

    img {
        display: block;
        width: 100%;
        height: auto;
    }
`;

const WorkflowStages = styled.div`
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 1rem;
    margin-top: 1.5rem;
    text-align: left;

    @media (max-width: 1024px) {
        grid-template-columns: repeat(2, 1fr);
    }

    @media (max-width: 600px) {
        grid-template-columns: 1fr;
    }
`;

const WorkflowStage = styled.div`
    padding: 0.9rem 1rem;
    border-radius: 0.8rem;
    background: ${(props) => props.theme.background};
`;

const WorkflowStageTitle = styled.h4`
    margin: 0 0 0.35rem;
    color: ${(props) => props.theme.accent};
    font-size: ${typography.sizes.small};
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
`;

const WorkflowStageDesc = styled.p`
    margin: 0;
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.small};
    line-height: 1.5;
`;

const PipelineList = styled.div`
    display: flex;
    flex-direction: column;
    gap: 4.5rem;
    text-align: left;
`;

const PipelineRow = styled.div<{ $reverse?: boolean }>`
    display: grid;
    grid-template-columns: ${(p) => (p.$reverse ? '1.4fr 1fr' : '1fr 1.4fr')};
    gap: 3.5rem;
    align-items: center;

    & > :first-child {
        order: ${(p) => (p.$reverse ? 2 : 0)};
    }

    @media (max-width: 1024px) {
        grid-template-columns: 1fr;
        gap: 1.5rem;

        & > :first-child {
            order: 0;
        }
    }
`;

const PipelineText = styled.div`
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.75rem;
`;

const PipelineStepNumber = styled.span`
    color: ${(props) => props.theme.accent};
    font-size: ${typography.sizes.small};
    font-weight: 800;
    letter-spacing: 0.2em;
`;

const ScreenshotFrame = styled.div`
    position: relative;
    border-radius: 1rem;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.1);
    overflow: hidden;
    cursor: pointer;
    background: ${(props) => props.theme.background};
    transition:
        transform 0.25s ease,
        box-shadow 0.25s ease;

    &:hover {
        transform: translateY(-4px);
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.16);
    }

    img {
        display: block;
        width: 100%;
        height: auto;
    }
`;

const ScreenshotCollage = styled.div`
    position: relative;
    aspect-ratio: 3 / 2;
    cursor: pointer;

    @media (max-width: 600px) {
        aspect-ratio: auto;
        display: flex;
        flex-direction: column;
        gap: 1rem;
    }
`;

const CollageMain = styled.div`
    position: absolute;
    top: 0;
    right: 0;
    width: 74%;

    @media (max-width: 600px) {
        position: static;
        width: 100%;
    }
`;

const ScreenshotCollageImage = styled.img<{ $overlay?: boolean }>`
    display: block;
    width: ${(p) => (p.$overlay ? '48%' : '100%')};
    height: auto;
    border: 1px solid ${(props) => props.theme.mutedText}30;
    border-radius: 0.6rem;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.2);
    ${(p) =>
        p.$overlay ? 'position: absolute; bottom: 0; left: 0; z-index: 1;' : ''}

    transition:
        transform 0.25s ease,
        box-shadow 0.25s ease;

    ${ScreenshotCollage}:hover & {
        transform: translateY(-4px);
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.16);
    }

    @media (max-width: 600px) {
        position: static;
        width: 100%;
    }
`;

const ScreenshotFigure = styled.figure`
    margin: 0;
    display: flex;
    flex-direction: column;
`;

const ScreenshotCaption = styled.figcaption<{ $width?: string }>`
    width: ${(p) => p.$width ?? '100%'};
    margin-top: 0.6rem;
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.small};
    line-height: 1.5;
    text-align: center;

    @media (max-width: 600px) {
        width: 100%;
    }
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
        key: 'input',
        titleKey: 'dashboard.pipeline.workflow.stages.input.title' as const,
        descKey: 'dashboard.pipeline.workflow.stages.input.desc' as const,
    },
    {
        key: 'process',
        titleKey: 'dashboard.pipeline.workflow.stages.process.title' as const,
        descKey: 'dashboard.pipeline.workflow.stages.process.desc' as const,
    },
    {
        key: 'ai',
        titleKey: 'dashboard.pipeline.workflow.stages.ai.title' as const,
        descKey: 'dashboard.pipeline.workflow.stages.ai.desc' as const,
    },
    {
        key: 'database',
        titleKey: 'dashboard.pipeline.workflow.stages.database.title' as const,
        descKey: 'dashboard.pipeline.workflow.stages.database.desc' as const,
    },
    {
        key: 'output',
        titleKey: 'dashboard.pipeline.workflow.stages.output.title' as const,
        descKey: 'dashboard.pipeline.workflow.stages.output.desc' as const,
    },
];

const pipelineSteps = [
    {
        key: 'ocr',
        titleKey: 'dashboard.pipeline.ocr.title' as const,
        descKey: 'dashboard.pipeline.ocr.desc' as const,
        icon: <ScanLine size={32} />,
        href: '/digitisation',
        images: [
            {
                src: '/SheetDigitisation.png',
                captionKey: 'dashboard.pipeline.ocr.caption' as const,
            },
        ],
    },
    {
        key: 'crossDomain',
        titleKey: 'dashboard.pipeline.crossDomain.title' as const,
        descKey: 'dashboard.pipeline.crossDomain.desc' as const,
        icon: <Microscope size={32} />,
        href: '/identification',
        images: [
            {
                src: '/CrossDomainIdentification.png',
                captionKey: 'dashboard.pipeline.crossDomain.caption' as const,
            },
        ],
    },
    {
        key: 'analytics',
        titleKey: 'dashboard.pipeline.analytics.title' as const,
        descKey: 'dashboard.pipeline.analytics.desc' as const,
        icon: <BarChart3 size={32} />,
        href: '/stats',
        images: [
            {
                src: '/DataAnalytics1.png',
                captionKey: 'dashboard.pipeline.analytics.caption1' as const,
            },
            {
                src: '/DataAnalytics2.png',
                captionKey: 'dashboard.pipeline.analytics.caption2' as const,
            },
        ],
    },
];

export default function Home() {
    const scrollRef = useRef<HTMLDivElement>(null);
    const theme = useTheme() as any;
    const { t } = useTranslation();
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

                    <PipelineList>
                        {pipelineSteps.map((step, i) => (
                            <PipelineRow key={step.key} $reverse={i % 2 === 1}>
                                <PipelineText>
                                    <PipelineIconCircle>
                                        {step.icon}
                                    </PipelineIconCircle>
                                    <PipelineStepNumber>
                                        {String(i + 1).padStart(2, '0')}
                                    </PipelineStepNumber>
                                    <PipelineStepTitle>
                                        {t(step.titleKey)}
                                    </PipelineStepTitle>
                                    <PipelineStepDesc>
                                        {t(step.descKey)}
                                    </PipelineStepDesc>
                                    <PipelineTryButton
                                        onClick={() => router.get(step.href)}
                                    >
                                        {t('dashboard.pipeline.tryItOut')}
                                    </PipelineTryButton>
                                </PipelineText>
                                <ScreenshotFigure>
                                    {step.images.length > 1 ? (
                                        <>
                                            <ScreenshotCollage
                                                onClick={() =>
                                                    router.get(step.href)
                                                }
                                            >
                                                <CollageMain>
                                                    <ScreenshotCollageImage
                                                        src={step.images[0].src}
                                                        alt={t(
                                                            step.images[0]
                                                                .captionKey,
                                                        )}
                                                        loading="lazy"
                                                    />
                                                    <ScreenshotCaption
                                                        $width="65%"
                                                        style={{
                                                            marginLeft: 'auto',
                                                        }}
                                                    >
                                                        {t(
                                                            step.images[0]
                                                                .captionKey,
                                                        )}
                                                    </ScreenshotCaption>
                                                </CollageMain>
                                                <ScreenshotCollageImage
                                                    $overlay
                                                    src={step.images[1].src}
                                                    alt={t(
                                                        step.images[1]
                                                            .captionKey,
                                                    )}
                                                    loading="lazy"
                                                />
                                            </ScreenshotCollage>
                                            <ScreenshotCaption $width="48%">
                                                {t(step.images[1].captionKey)}
                                            </ScreenshotCaption>
                                        </>
                                    ) : (
                                        <>
                                            <ScreenshotFrame
                                                onClick={() =>
                                                    router.get(step.href)
                                                }
                                            >
                                                <img
                                                    src={step.images[0].src}
                                                    alt={t(
                                                        step.images[0]
                                                            .captionKey,
                                                    )}
                                                    loading="lazy"
                                                />
                                            </ScreenshotFrame>
                                            <ScreenshotCaption>
                                                {t(step.images[0].captionKey)}
                                            </ScreenshotCaption>
                                        </>
                                    )}
                                </ScreenshotFigure>
                            </PipelineRow>
                        ))}
                    </PipelineList>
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
