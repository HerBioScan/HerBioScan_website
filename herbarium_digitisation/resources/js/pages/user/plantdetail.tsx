import React, { useState, useEffect } from 'react';
import styled, { keyframes, useTheme } from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { formatScientificName } from '@/lib/formatScientificName';
import { useTranslation } from '@/lib/i18n';
import { imageNotFoundPlaceholder } from '@/lib/utils';
import {
    Leaf,
    Info,
    Image as ImageIcon,
    User,
    Calendar,
    MapPin,
    Building2,
    Globe,
    Trees,
    FileText,
    RotateCcw,
    Plus,
    Minus,
    Pencil,
    History,
    Printer,
} from 'lucide-react';
import { Link, usePage } from '@inertiajs/react';
import { MapContainer, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import SuitabilityMapLayer, {
    OccurrencePointsLayer,
    SuitabilityLegend,
} from '@/components/SuitabilityMapLayer';
import {
    PageContainer,
    MainContent,
    PrimaryButton,
    ResetZoomButton,
    ZoomButton,
    typography,
} from '@/styles/shared';

const SpecimenLayout = styled.div`
    display: flex;
    flex-direction: row;
    gap: 2rem;
    /* CHANGE: stretch ensures both children have the exact same height */
    align-items: stretch;
    width: 100%;

    @media (max-width: 1100px) {
        flex-direction: column;
        align-items: flex-start;
    }
`;

const shimmer = keyframes`
  0% { background-position: -468px 0; }
  100% { background-position: 468px 0; }
`;

const HerbariumImageContainer = styled.div`
    background: ${(props) => props.theme.cardBg};
    flex: 0 0 450px;
    min-height: 600px;
    padding: 0.25rem;
    border-radius: 12px;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.05);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    border: 1px solid ${(props) => props.theme.mutedText}20;
    position: relative;
    overflow: hidden;
`;

const ImageSkeleton = styled.div`
    width: 100%;
    height: 100%;
    position: absolute;
    top: 0;
    left: 0;
    background: linear-gradient(to right, #f6f7f8 8%, #edeef1 18%, #f6f7f8 33%);
    background-size: 800px 104px;
    animation: ${shimmer} 1.5s linear infinite forwards;
    z-index: 1;
`;

const SpecimenImage = styled.img<{
    $isVisible: boolean;
    $scale: number;
    $x: number;
    $y: number;
    $isDragging: boolean;
}>`
    flex: 1;
    min-height: 0;
    max-height: 580px;
    width: 100%;
    object-fit: contain;
    background: white;
    border-radius: 4px;
    opacity: ${(props) => (props.$isVisible ? 1 : 0)};
    transform: ${({ $scale, $x, $y }) =>
        `translate(${$x}px, ${$y}px) scale(${$scale})`};
    transform-origin: center;
    transition: ${({ $isDragging }) =>
        $isDragging ? 'none' : 'opacity 0.3s ease, transform 0.2s ease-out'};
    cursor: ${({ $scale }) => ($scale > 1 ? 'grab' : 'default')};
    z-index: 2;

    &:active {
        cursor: ${({ $scale }) => ($scale > 1 ? 'grabbing' : 'default')};
    }
`;

const DetailsContainer = styled.div`
    flex: 1;
    background: ${(props) => props.theme.cardBg};
    border-radius: 12px;
    border: 1px solid ${(props) => props.theme.mutedText}20;
    display: flex;
    flex-direction: column;
    padding: 2.5rem;
    box-shadow: 0 4px 15px rgba(0, 0, 0, 0.03);
    /* No min-height needed here, SpecimenLayout will stretch it */
`;

const DetailHeader = styled.div`
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 1px solid ${(props) => props.theme.mutedText}20;
    padding-bottom: 1.2rem;
    margin-bottom: 2rem;

    h2 {
        font-size: ${typography.sizes.small};
        color: ${(props) => props.theme.mutedText};
        letter-spacing: 0.15em;
        font-weight: 800;
        text-transform: uppercase;
    }
`;

const InfoGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 2rem;
`;

const InfoItem = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.6rem;

    label {
        font-size: ${typography.sizes.small};
        color: ${(props) => props.theme.mutedText}A0;
        font-weight: 700;
        text-transform: uppercase;
        display: flex;
        align-items: center;
        gap: 8px;
    }

    p {
        font-size: ${typography.sizes.large};
        color: ${(props) => props.theme.text};
        font-weight: 600;
    }
`;

const HistoryList = styled.div`
    display: flex;
    flex-direction: column;
    gap: 1rem;
`;

const HistoryEntry = styled.div`
    border: 1px solid ${(props) => props.theme.mutedText}20;
    border-radius: 10px;
    padding: 1rem 1.25rem;
`;

const HistoryMeta = styled.div`
    font-size: ${typography.sizes.small};
    color: ${(props) => props.theme.mutedText};
    margin-bottom: 0.6rem;

    strong {
        color: ${(props) => props.theme.text};
        font-weight: 800;
    }
`;

const HistoryChangeRow = styled.div`
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
    font-size: ${typography.sizes.small};
    padding: 0.2rem 0;
    flex-wrap: wrap;

    .field {
        min-width: 110px;
        font-weight: 800;
        color: ${(props) => props.theme.mutedText};
        text-transform: uppercase;
        letter-spacing: 0.04em;
        font-size: 0.7rem;
    }

    .old {
        color: ${(props) => props.theme.mutedText};
        text-decoration: line-through;
    }

    .arrow {
        color: ${(props) => props.theme.mutedText}80;
    }

    .new {
        color: ${(props) => props.theme.text};
        font-weight: 700;
    }
`;

const NoImageState = styled.div`
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1rem;
    color: ${(props) => props.theme.mutedText};
    padding: 4rem 0;
`;

const ZoomControls = styled.div`
    position: absolute;
    top: 0.75rem;
    left: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    z-index: 15;
`;

const ViewToggleControls = styled.div`
    width: 100%;
    display: flex;
    justify-content: flex-end;
    padding: 0 0.25rem 0.5rem;
    z-index: 5;
`;


const DistributionCard = styled.div`
    background: ${(props) => props.theme.cardBg};
    border-radius: 12px;
    border: 1px solid ${(props) => props.theme.mutedText}20;
    padding: 2.5rem;
    box-shadow: 0 4px 15px rgba(0, 0, 0, 0.03);
    display: flex;
    flex-direction: column;
    gap: 1rem;
`;

const DistributionMapWrapper = styled.div`
    position: relative;
    height: 560px;
    border-radius: 8px;
    overflow: hidden;
`;

const DistMapToolbar = styled.div`
    position: absolute;
    bottom: 1.25rem;
    left: 1.25rem;
    z-index: 1000;
    display: flex;
    align-items: stretch;
    background: ${(props) => props.theme.sidebar};
    border: 1px solid ${(props) => props.theme.mutedText}20;
    border-radius: 10px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
    overflow: hidden;
`;

const DistToolbarBtn = styled.button`
    display: flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.65rem 1rem;
    background: transparent;
    color: ${(props) => props.theme.text};
    border: none;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    letter-spacing: 0.04em;
    cursor: pointer;
    transition: background 0.2s, color 0.2s;

    &:hover {
        background: ${(props) => props.theme.background};
    }
`;

const DistMapLegend = styled.div`
    position: absolute;
    bottom: 1.25rem;
    right: 1.25rem;
    z-index: 1000;
    background: ${(props) => props.theme.sidebar};
    border: 1px solid ${(props) => props.theme.mutedText}20;
    border-radius: 10px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
    padding: 0.65rem 0.9rem;
`;

const BackButton = styled.button`
    align-self: flex-start;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 0px;
    background: transparent;
    color: ${(props) => props.theme.accent};
    border: none;
    cursor: pointer;
    font-size: ${typography.sizes.small};
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    transition: color 0.2s;

    &:hover {
        color: ${(props) => props.theme.text};
    }
`;

function FitDistributionBounds({
    bounds,
    resetSignal,
}: {
    bounds: { west: number; south: number; east: number; north: number };
    resetSignal: number;
}) {
    const map = useMap();

    useEffect(() => {
        map.fitBounds(
            [
                [bounds.south, bounds.west],
                [bounds.north, bounds.east],
            ],
            { padding: [40, 40] },
        );
        // resetSignal is intentionally in the deps so clicking "Reset View"
        // re-fits even though bounds itself hasn't changed.
    }, [bounds, resetSignal, map]);

    return null;
}

const formatDate = (dateStr: string) => {
    const [datePart] = dateStr.split(' ');
    const [year, month, day] = datePart.split('-');
    const months = [
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec',
    ];
    return `${day} ${months[parseInt(month, 10) - 1]} ${year}`;
};

const formatDateTime = (dateStr: string) => {
    const [datePart, timePart] = dateStr.split(' ');
    const datePortion = formatDate(datePart);
    return timePart ? `${datePortion}, ${timePart.slice(0, 5)}` : datePortion;
};

export default function PlantDetails() {
    const { plant, distributionModel, editHistory } = usePage().props as any;
    const theme = useTheme();
    const { t } = useTranslation();
    const [imageLoading, setImageLoading] = useState(true);
    const [zoomScale, setZoomScale] = useState(1);
    const [position, setPosition] = useState({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const [distResetSignal, setDistResetSignal] = useState(0);
    const [imageView, setImageView] = useState<'display' | 'original'>('display');

    useEffect(() => {
        setImageLoading(true);
    }, [plant?.sheet_image_path, imageView]);

    useEffect(() => {
        setZoomScale(1);
        setPosition({ x: 0, y: 0 });
    }, [plant?.sheet_image_path]);

    useEffect(() => {
        setImageView('display');
    }, [plant?.sheet_id]);

    useEffect(() => {
        if (!plant) {
            // Surfaces in the browser console so a bad/missing sheet_id is
            // obvious during testing instead of silently showing "loading"
            // forever — see DetailsController::show() for the matching
            // server-side log when the lookup comes back empty.
            console.error(
                `plant-details: no specimen returned for sheet_id=${new URLSearchParams(window.location.search).get('sheet_id')}`,
            );
        }
    }, [plant]);

    if (!plant) {
        return (
            <PageContainer>
                <AppSidebar />
                <MainContent $gap="1.5rem">
                    <BackButton onClick={() => window.history.back()}>
                        <svg
                            width="18"
                            height="18"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <line x1="19" y1="12" x2="5" y2="12"></line>
                            <polyline points="12 19 5 12 12 5"></polyline>
                        </svg>
                        {t('common.back')}
                    </BackButton>
                    <p>{t('plantDetail.notFoundTitle')}</p>
                    <p>{t('plantDetail.notFoundBody')}</p>
                </MainContent>
            </PageContainer>
        );
    }

    const handleZoomIn = () => setZoomScale((prev) => Math.min(prev + 0.25, 3));
    const handleZoomOut = () =>
        setZoomScale((prev) => Math.max(prev - 0.25, 1));
    const handleMouseDown = (_e: React.MouseEvent) => {
        if (zoomScale > 1) setIsDragging(true);
    };
    const handleMouseMove = (e: React.MouseEvent) => {
        if (isDragging && zoomScale > 1) {
            setPosition((prev) => ({
                x: prev.x + e.movementX,
                y: prev.y + e.movementY,
            }));
        }
    };
    const handleMouseUp = () => setIsDragging(false);

    if (!plant) {
        return (
            <PageContainer>
                <AppSidebar />

                <MainContent $gap="1.5rem">
                    <BackButton onClick={() => window.history.back()}>
                        <svg
                            width="18"
                            height="18"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <line x1="19" y1="12" x2="5" y2="12"></line>
                            <polyline points="12 19 5 12 12 5"></polyline>
                        </svg>
                        {t('common.back')}
                    </BackButton>

                    <SpecimenLayout>
                        <HerbariumImageContainer>
                            {plant.sheet_original_path ||
                            plant.sheet_image_path ? (
                                <>
                                    {imageLoading && <ImageSkeleton />}
                                    <SpecimenImage
                                        $isVisible={!imageLoading}
                                        $scale={1}
                                        $x={0}
                                        $y={0}
                                        $isDragging={false}
                                        src={
                                            plant.sheet_original_path ??
                                            plant.sheet_image_path
                                        }
                                        alt={plant.identified_as ?? plant.scientific_name}
                                        onLoad={() => setImageLoading(false)}
                                        onError={(e) => {
                                            setImageLoading(false);
                                            (e.target as HTMLImageElement).src =
                                                imageNotFoundPlaceholder(400, 600, t('plantDetail.imageNotFound'));
                                        }}
                                    />
                                </>
                            ) : (
                                <NoImageState>
                                    <ImageIcon size={64} strokeWidth={1} />
                                    <p>{t('plantDetail.noSpecimenImage')}</p>
                                </NoImageState>
                            )}
                        </HerbariumImageContainer>

                        <DetailsContainer>
                            <DetailHeader>
                                <h2>{t('plantDetail.specimenMetadata')}</h2>
                                <Info size={20} color="#bdc3c7" />
                            </DetailHeader>

                            <InfoGrid>
                                <InfoItem>
                                    <label>
                                        <Leaf size={14} /> {t('plantDetail.speciesName')}
                                    </label>
                                    <p>
                                        {formatScientificName(
                                            plant.scientific_name,
                                        )}
                                    </p>
                                </InfoItem>

                                <InfoItem>
                                    <label>
                                        <Leaf size={14} /> {t('plantDetail.familyName')}
                                    </label>
                                    <p>
                                        {plant.family_name || t('common.notAvailable')}
                                    </p>
                                </InfoItem>

                                <InfoItem>
                                    <label>
                                        <User size={14} /> {t('plantDetail.collector')}
                                    </label>
                                    <p>{plant.collector_name || t('common.unknown')}</p>
                                </InfoItem>

                                <InfoItem>
                                    <label>
                                        <Globe size={14} /> {t('plantDetail.country')}
                                    </label>
                                    <p>{plant.country}</p>
                                </InfoItem>

                                <InfoItem>
                                    <label>
                                        <Calendar size={14} /> {t('plantDetail.collectionDate')}
                                    </label>
                                    <p>
                                        {plant.collection_date
                                            ? formatDate(plant.collection_date)
                                            : t('common.notAvailable')}
                                    </p>
                                </InfoItem>

                                <InfoItem>
                                    <label>
                                        <Calendar size={14} /> {t('plantDetail.modifiedDate')}
                                    </label>
                                    <p>
                                        {plant.modified_date
                                            ? formatDate(plant.modified_date)
                                            : t('common.notAvailable')}
                                    </p>
                                </InfoItem>

                                <InfoItem>
                                    <label>
                                        <Building2 size={14} /> {t('plantDetail.institution')}
                                    </label>
                                    <p>{plant.institution_name || t('common.notAvailable')}</p>
                                </InfoItem>

                                <InfoItem>
                                    <label>
                                        <MapPin size={14} /> {t('plantDetail.institutionAddress')}
                                    </label>
                                    {/* No free-text address column on herbarium_sheets yet -
                                        institution is resolved from the sheet's own institution_name
                                        column only, not the institutions table, so there's no address
                                        source to show here. */}
                                    <p>{t('common.notAvailable')}</p>
                                </InfoItem>

                                <div
                                    style={{
                                        gridColumn: '1 / -1',
                                        marginTop: '0.5rem',
                                    }}
                                >
                                    <label
                                        style={{
                                            fontSize: typography.sizes.small,
                                            fontWeight: 700,
                                            color: theme.mutedText + 'A0',
                                            textTransform: 'uppercase',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '8px',
                                        }}
                                    >
                                        <Trees size={14} /> {t('plantDetail.habitat')}
                                    </label>
                                    <p
                                        style={{
                                            marginTop: '0.4rem',
                                            fontSize: typography.sizes.large,
                                            fontWeight: 600,
                                        }}
                                    >
                                        {plant.habitat ||
                                            t('plantDetail.noHabitat')}
                                    </p>
                                </div>

                                <div
                                    style={{
                                        gridColumn: '1 / -1',
                                        marginTop: '0.5rem',
                                    }}
                                >
                                    <label
                                        style={{
                                            fontSize: typography.sizes.small,
                                            fontWeight: 700,
                                            color: theme.mutedText + 'A0',
                                            textTransform: 'uppercase',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '8px',
                                        }}
                                    >
                                        <MapPin size={14} /> {t('plantDetail.locality')}
                                    </label>
                                    <p
                                        style={{
                                            marginTop: '0.4rem',
                                            fontSize: typography.sizes.large,
                                            fontWeight: 600,
                                        }}
                                    >
                                        {plant.locality ||
                                            t('plantDetail.noLocality')}
                                    </p>
                                </div>

                                <div
                                    style={{
                                        gridColumn: '1 / -1',
                                        marginTop: '1rem',
                                    }}
                                >
                                    <label
                                        style={{
                                            fontSize: typography.sizes.small,
                                            fontWeight: 700,
                                            color: theme.mutedText + 'A0',
                                            textTransform: 'uppercase',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '8px',
                                        }}
                                    >
                                        <FileText size={14} />
                                        {t('plantDetail.description')}
                                    </label>
                                    <p
                                        style={{
                                            marginTop: '0.4rem',
                                            fontSize: typography.sizes.large,
                                            fontWeight: 600,
                                        }}
                                    >
                                        {plant.plant_description ||
                                            t('plantDetail.noDescription')}
                                    </p>
                                </div>
                            </InfoGrid>
                        </DetailsContainer>
                    </SpecimenLayout>
                </MainContent>
            </PageContainer>
        );
    }

    return (
        <PageContainer>
            <AppSidebar />

            <MainContent $gap="1.5rem">
                <BackButton onClick={() => window.history.back()}>
                    <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    >
                        <line x1="19" y1="12" x2="5" y2="12"></line>
                        <polyline points="12 19 5 12 12 5"></polyline>
                    </svg>
                    {t('common.back')}
                </BackButton>

                <SpecimenLayout>
                    <HerbariumImageContainer>
                        {plant.sheet_original_path || plant.sheet_image_path ? (
                            <>
                                {imageLoading && <ImageSkeleton />}
                                {plant.has_corrected_version && (
                                    <ViewToggleControls>
                                        <ToggleGroup
                                            type="single"
                                            variant="outline"
                                            value={imageView}
                                            onValueChange={(value) => {
                                                if (value) setImageView(value as 'display' | 'original');
                                            }}
                                            className="border-2 border-green-600 bg-white shadow-md"
                                        >
                                            <ToggleGroupItem
                                                value="display"
                                                aria-label={t('ocrResults.viewCorrected')}
                                                className="font-semibold text-green-700 data-[state=on]:bg-green-600 data-[state=on]:text-white"
                                            >
                                                {t('ocrResults.viewCorrected')}
                                            </ToggleGroupItem>
                                            <ToggleGroupItem
                                                value="original"
                                                aria-label={t('ocrResults.viewOriginal')}
                                                className="font-semibold text-green-700 data-[state=on]:bg-green-600 data-[state=on]:text-white"
                                            >
                                                {t('ocrResults.viewOriginal')}
                                            </ToggleGroupItem>
                                        </ToggleGroup>
                                    </ViewToggleControls>
                                )}
                                <ZoomControls>
                                    <ZoomButton
                                        onClick={handleZoomIn}
                                        title={t('digitisation.zoomIn')}
                                        disabled={zoomScale >= 3}
                                    >
                                        <Plus size={14} />
                                    </ZoomButton>
                                    <ZoomButton
                                        onClick={handleZoomOut}
                                        title={t('digitisation.zoomOut')}
                                        disabled={zoomScale <= 1}
                                    >
                                        <Minus size={14} />
                                    </ZoomButton>
                                    <ResetZoomButton
                                        onClick={() => {
                                            setZoomScale(1);
                                            setPosition({ x: 0, y: 0 });
                                        }}
                                        title={t('digitisation.resetZoom')}
                                        aria-label={t('digitisation.resetZoom')}
                                        disabled={
                                            zoomScale === 1 &&
                                            position.x === 0 &&
                                            position.y === 0
                                        }
                                    >
                                        <RotateCcw size={14} />
                                    </ResetZoomButton>
                                </ZoomControls>
                                <SpecimenImage
                                    $isVisible={!imageLoading}
                                    $scale={zoomScale}
                                    $x={position.x}
                                    $y={position.y}
                                    $isDragging={isDragging}
                                    src={
                                        imageView === 'original' && plant.has_corrected_version
                                            ? plant.sheet_uncorrected_path
                                            : plant.sheet_original_path ?? plant.sheet_image_path
                                    }
                                    alt={plant.scientific_name}
                                    onMouseDown={handleMouseDown}
                                    onMouseMove={handleMouseMove}
                                    onMouseUp={handleMouseUp}
                                    onMouseLeave={handleMouseUp}
                                    draggable={false}
                                    onLoad={() => setImageLoading(false)}
                                    onError={(e) => {
                                        setImageLoading(false);
                                        (e.target as HTMLImageElement).src =
                                            imageNotFoundPlaceholder(400, 600, t('plantDetail.imageNotFound'));
                                    }}
                                />
                            </>
                        ) : (
                            <NoImageState>
                                <ImageIcon size={64} strokeWidth={1} />
                                <p>{t('plantDetail.noSpecimenImage')}</p>
                            </NoImageState>
                        )}
                    </HerbariumImageContainer>

                    <DetailsContainer>
                        <DetailHeader>
                            <h2
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                }}
                            >
                                <Info size={20} color="#c7bebd" />
                                {t('plantDetail.specimenMetadata')}
                            </h2>
                            {plant.sheet_id && (
                                <div style={{ display: 'flex', gap: '0.6rem' }}>
                                    <Link href={`/manual-annotation?sheet_id=${plant.sheet_id}`}>
                                        <PrimaryButton
                                            type="button"
                                            style={{
                                                width: 'auto',
                                                padding: '0.5rem 1rem',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '0.4rem',
                                            }}
                                            title={t('plantDetail.editTitle')}
                                        >
                                            <Pencil size={14} />
                                            {t('plantDetail.edit')}
                                        </PrimaryButton>
                                    </Link>
                                    <Link href={`/labels?sheet_id=${plant.sheet_id}`}>
                                        <PrimaryButton
                                            type="button"
                                            style={{
                                                width: 'auto',
                                                padding: '0.5rem 1rem',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '0.4rem',
                                            }}
                                            title={t('plantDetail.generateLabelTitle')}
                                        >
                                            <Printer size={14} />
                                            {t('plantDetail.generateLabel')}
                                        </PrimaryButton>
                                    </Link>
                                </div>
                            )}
                        </DetailHeader>

                        <InfoGrid>
                            <InfoItem>
                                <label>
                                    <Leaf size={14} /> {t('plantDetail.speciesName')}
                                </label>
                                <p>
                                    {formatScientificName(
                                        plant.identified_as ?? plant.scientific_name,
                                    )}
                                </p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Leaf size={14} /> {t('plantDetail.familyName')}
                                </label>
                                <p>
                                    {plant.family_name || t('common.notAvailable')}
                                </p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <User size={14} /> {t('plantDetail.collector')}
                                </label>
                                <p>{plant.collector_name || t('common.unknown')}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Globe size={14} /> {t('plantDetail.country')}
                                </label>
                                <p>{plant.country}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Calendar size={14} /> {t('plantDetail.collectionDate')}
                                </label>
                                <p>
                                    {plant.collection_date
                                        ? formatDate(plant.collection_date)
                                        : t('common.notAvailable')}
                                </p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Calendar size={14} /> {t('plantDetail.modifiedDate')}
                                </label>
                                <p>
                                    {plant.modified_date
                                        ? formatDate(plant.modified_date)
                                        : t('common.notAvailable')}
                                </p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Building2 size={14} /> {t('plantDetail.institution')}
                                </label>
                                <p>{plant.institution_name || t('common.notAvailable')}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <MapPin size={14} /> {t('plantDetail.institutionAddress')}
                                </label>
                                <p>{t('common.notAvailable')}</p>
                            </InfoItem>

                            <div
                                style={{
                                    gridColumn: '1 / -1',
                                    marginTop: '0.5rem',
                                }}
                            >
                                <label
                                    style={{
                                        fontSize: typography.sizes.small,
                                        fontWeight: 700,
                                        color: theme.mutedText + 'A0',
                                        textTransform: 'uppercase',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                    }}
                                >
                                    <Trees size={14} /> {t('plantDetail.habitat')}
                                </label>
                                <p
                                    style={{
                                        marginTop: '0.4rem',
                                        fontSize: typography.sizes.large,
                                        fontWeight: 600,
                                    }}
                                >
                                    {plant.habitat ||
                                        t('plantDetail.noHabitat')}
                                </p>
                            </div>

                            <div
                                style={{
                                    gridColumn: '1 / -1',
                                    marginTop: '0.5rem',
                                }}
                            >
                                <label
                                    style={{
                                        fontSize: typography.sizes.small,
                                        fontWeight: 700,
                                        color: theme.mutedText + 'A0',
                                        textTransform: 'uppercase',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                    }}
                                >
                                    <MapPin size={14} /> {t('plantDetail.locality')}
                                </label>
                                <p
                                    style={{
                                        marginTop: '0.4rem',
                                        fontSize: typography.sizes.large,
                                        fontWeight: 600,
                                    }}
                                >
                                    {plant.locality ||
                                        t('plantDetail.noLocality')}
                                </p>
                            </div>

                            <div
                                style={{
                                    gridColumn: '1 / -1',
                                    marginTop: '1rem',
                                }}
                            >
                                <label
                                    style={{
                                        fontSize: typography.sizes.small,
                                        fontWeight: 700,
                                        color: theme.mutedText + 'A0',
                                        textTransform: 'uppercase',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                    }}
                                >
                                    <FileText size={14} />
                                    {t('plantDetail.description')}
                                </label>
                                <p
                                    style={{
                                        marginTop: '0.4rem',
                                        fontSize: typography.sizes.large,
                                        fontWeight: 600,
                                    }}
                                >
                                    {plant.plant_description ||
                                        t('plantDetail.noDescription')}
                                </p>
                            </div>
                        </InfoGrid>
                    </DetailsContainer>
                </SpecimenLayout>

                <DistributionCard>
                    <DetailHeader>
                        <h2
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                            }}
                        >
                            <History size={20} color="#c7bebd" />
                            {t('plantDetail.editHistory')}
                        </h2>
                    </DetailHeader>

                    {!editHistory || editHistory.length === 0 ? (
                        <p
                            style={{
                                color: theme.mutedText,
                                fontSize: typography.sizes.small,
                            }}
                        >
                            {t('plantDetail.noEdits')}
                        </p>
                    ) : (
                        <HistoryList>
                            {editHistory.map((entry: any, index: number) => (
                                <HistoryEntry key={index}>
                                    <HistoryMeta>
                                        <strong>
                                            {entry.editedByName ?? t('common.unknown')}
                                        </strong>
                                        {entry.editedAt
                                            ? ` · ${formatDateTime(entry.editedAt)}`
                                            : ''}
                                    </HistoryMeta>
                                    {Object.entries(entry.changes ?? {}).map(
                                        ([column, change]: [string, any]) => (
                                            <HistoryChangeRow key={column}>
                                                <span className="field">
                                                    {t(`plantDetail.historyFields.${column}` as any)}
                                                </span>
                                                <span className="old">
                                                    {change?.old || t('common.notAvailable')}
                                                </span>
                                                <span className="arrow">→</span>
                                                <span className="new">{change?.new}</span>
                                            </HistoryChangeRow>
                                        ),
                                    )}
                                </HistoryEntry>
                            ))}
                        </HistoryList>
                    )}
                </DistributionCard>

                {distributionModel && (
                    <DistributionCard>
                        <DetailHeader>
                            <h2
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                }}
                            >
                                <Trees size={20} color="#c7bebd" />
                                {t('plantDetail.predictedHabitat')}
                            </h2>
                        </DetailHeader>
                        <DistributionMapWrapper>
                            <MapContainer
                                style={{ height: '100%', width: '100%' }}
                                bounds={[
                                    [distributionModel.bounds.south, distributionModel.bounds.west],
                                    [distributionModel.bounds.north, distributionModel.bounds.east],
                                ]}
                                scrollWheelZoom
                            >
                                <TileLayer
                                    url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}"
                                    maxZoom={15}
                                />
                                <FitDistributionBounds
                                    bounds={distributionModel.bounds}
                                    resetSignal={distResetSignal}
                                />
                                <SuitabilityMapLayer distribution={distributionModel} />
                                {distributionModel.occurrencePoints && (
                                    <OccurrencePointsLayer points={distributionModel.occurrencePoints} />
                                )}
                            </MapContainer>
                            <DistMapToolbar>
                                <DistToolbarBtn onClick={() => setDistResetSignal((v) => v + 1)}>
                                    <RotateCcw size={14} /> {t('map.resetView')}
                                </DistToolbarBtn>
                            </DistMapToolbar>
                            <DistMapLegend>
                                <SuitabilityLegend />
                            </DistMapLegend>
                        </DistributionMapWrapper>
                    </DistributionCard>
                )}

                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
