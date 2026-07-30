import React, { useState, useEffect } from 'react';
import styled, { keyframes, useTheme } from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { formatScientificName } from '@/lib/formatScientificName';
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
} from 'lucide-react';
import { usePage } from '@inertiajs/react';
import { MapContainer, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import SuitabilityMapLayer, { SuitabilityLegend } from '@/components/SuitabilityMapLayer';
import {
    PageContainer,
    MainContent,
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

export default function PlantDetails() {
    const { plant, distributionModel } = usePage().props as any;
    const theme = useTheme();
    const [imageLoading, setImageLoading] = useState(true);
    const [zoomScale, setZoomScale] = useState(1);
    const [position, setPosition] = useState({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const [distResetSignal, setDistResetSignal] = useState(0);

    useEffect(() => {
        setImageLoading(true);
    }, [plant?.sheet_image_path]);

    if (!plant) {
        return (
            <PageContainer>
                <AppSidebar />
                <MainContent $gap="1.5rem">
                    <p>Loading specimen data...</p>
                </MainContent>
            </PageContainer>
        );
    }

    useEffect(() => {
        setZoomScale(1);
        setPosition({ x: 0, y: 0 });
    }, [plant?.sheet_image_path]);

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
                        Back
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
                                        alt={plant.scientific_name}
                                        onLoad={() => setImageLoading(false)}
                                        onError={(e) => {
                                            setImageLoading(false);
                                            (e.target as HTMLImageElement).src =
                                                'https://via.placeholder.com/400x600?text=Specimen+Image+Not+Found';
                                        }}
                                    />
                                </>
                            ) : (
                                <NoImageState>
                                    <ImageIcon size={64} strokeWidth={1} />
                                    <p>No specimen image available</p>
                                </NoImageState>
                            )}
                        </HerbariumImageContainer>

                        <DetailsContainer>
                            <DetailHeader>
                                <h2>Specimen Metadata</h2>
                                <Info size={20} color="#bdc3c7" />
                            </DetailHeader>

                            <InfoGrid>
                                <InfoItem>
                                    <label>
                                        <Leaf size={14} /> Species Name
                                    </label>
                                    <p>
                                        {formatScientificName(
                                            plant.scientific_name,
                                        )}
                                    </p>
                                </InfoItem>

                                <InfoItem>
                                    <label>
                                        <Leaf size={14} /> Family Name
                                    </label>
                                    <p>
                                        {plant.family_name || 'N/A'}
                                    </p>
                                </InfoItem>

                                <InfoItem>
                                    <label>
                                        <User size={14} /> Collector
                                    </label>
                                    <p>{plant.collector_name || 'Unknown'}</p>
                                </InfoItem>

                                <InfoItem>
                                    <label>
                                        <Globe size={14} /> Country
                                    </label>
                                    <p>{plant.country}</p>
                                </InfoItem>

                                <InfoItem>
                                    <label>
                                        <Calendar size={14} /> Collection Date
                                    </label>
                                    <p>
                                        {plant.collection_date
                                            ? formatDate(plant.collection_date)
                                            : 'N/A'}
                                    </p>
                                </InfoItem>

                                <InfoItem>
                                    <label>
                                        <Calendar size={14} /> Modified Date
                                    </label>
                                    <p>
                                        {plant.modified_date
                                            ? formatDate(plant.modified_date)
                                            : 'N/A'}
                                    </p>
                                </InfoItem>

                                <InfoItem>
                                    <label>
                                        <Building2 size={14} /> Institution
                                    </label>
                                    <p>{plant.institution_name || 'N/A'}</p>
                                </InfoItem>

                                <InfoItem>
                                    <label>
                                        <MapPin size={14} /> Institution Address
                                    </label>
                                    <p>{plant.address || 'N/A'}</p>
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
                                        <Trees size={14} /> Habitat
                                    </label>
                                    <p
                                        style={{
                                            marginTop: '0.4rem',
                                            fontSize: typography.sizes.large,
                                            fontWeight: 600,
                                        }}
                                    >
                                        {plant.habitat ||
                                            'No habitat data available.'}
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
                                        <MapPin size={14} /> Locality
                                    </label>
                                    <p
                                        style={{
                                            marginTop: '0.4rem',
                                            fontSize: typography.sizes.large,
                                            fontWeight: 600,
                                        }}
                                    >
                                        {plant.locality ||
                                            'No habitat data available.'}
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
                                        Description
                                    </label>
                                    <p
                                        style={{
                                            marginTop: '0.4rem',
                                            fontSize: typography.sizes.large,
                                            fontWeight: 600,
                                        }}
                                    >
                                        {plant.plant_description ||
                                            'No description available for this Sarawak specimen.'}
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
                    Back
                </BackButton>

                <SpecimenLayout>
                    <HerbariumImageContainer>
                        {plant.sheet_original_path || plant.sheet_image_path ? (
                            <>
                                {imageLoading && <ImageSkeleton />}
                                <ZoomControls>
                                    <ZoomButton
                                        onClick={handleZoomIn}
                                        title="Zoom In"
                                        disabled={zoomScale >= 3}
                                    >
                                        +
                                    </ZoomButton>
                                    <ZoomButton
                                        onClick={handleZoomOut}
                                        title="Zoom Out"
                                        disabled={zoomScale <= 1}
                                    >
                                        −
                                    </ZoomButton>
                                    <ResetZoomButton
                                        onClick={() => {
                                            setZoomScale(1);
                                            setPosition({ x: 0, y: 0 });
                                        }}
                                        title="Reset Zoom"
                                        disabled={
                                            zoomScale === 1 &&
                                            position.x === 0 &&
                                            position.y === 0
                                        }
                                    >
                                        RESET
                                    </ResetZoomButton>
                                </ZoomControls>
                                <SpecimenImage
                                    $isVisible={!imageLoading}
                                    $scale={zoomScale}
                                    $x={position.x}
                                    $y={position.y}
                                    $isDragging={isDragging}
                                    src={
                                        plant.sheet_original_path ??
                                        plant.sheet_image_path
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
                                            'https://via.placeholder.com/400x600?text=Specimen+Image+Not+Found';
                                    }}
                                />
                            </>
                        ) : (
                            <NoImageState>
                                <ImageIcon size={64} strokeWidth={1} />
                                <p>No specimen image available</p>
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
                                Specimen Metadata
                            </h2>
                        </DetailHeader>

                        <InfoGrid>
                            <InfoItem>
                                <label>
                                    <Leaf size={14} /> Species Name
                                </label>
                                <p>
                                    {formatScientificName(
                                        plant.scientific_name,
                                    )}
                                </p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Leaf size={14} /> Family Name
                                </label>
                                <p>
                                    {plant.family_name || 'N/A'}
                                </p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <User size={14} /> Collector
                                </label>
                                <p>{plant.collector_name || 'Unknown'}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Globe size={14} /> Country
                                </label>
                                <p>{plant.country}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Calendar size={14} /> Collection Date
                                </label>
                                <p>
                                    {plant.collection_date
                                        ? formatDate(plant.collection_date)
                                        : 'N/A'}
                                </p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Calendar size={14} /> Modified Date
                                </label>
                                <p>
                                    {plant.modified_date
                                        ? formatDate(plant.modified_date)
                                        : 'N/A'}
                                </p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Building2 size={14} /> Institution
                                </label>
                                <p>{plant.institution_name || 'N/A'}</p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <MapPin size={14} /> Institution Address
                                </label>
                                <p>{plant.address || 'N/A'}</p>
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
                                    <Trees size={14} /> Habitat
                                </label>
                                <p
                                    style={{
                                        marginTop: '0.4rem',
                                        fontSize: typography.sizes.large,
                                        fontWeight: 600,
                                    }}
                                >
                                    {plant.habitat ||
                                        'No habitat data available.'}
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
                                    <MapPin size={14} /> Locality
                                </label>
                                <p
                                    style={{
                                        marginTop: '0.4rem',
                                        fontSize: typography.sizes.large,
                                        fontWeight: 600,
                                    }}
                                >
                                    {plant.locality ||
                                        'No habitat data available.'}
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
                                    Description
                                </label>
                                <p
                                    style={{
                                        marginTop: '0.4rem',
                                        fontSize: typography.sizes.large,
                                        fontWeight: 600,
                                    }}
                                >
                                    {plant.plant_description ||
                                        'No description available for this Sarawak specimen.'}
                                </p>
                            </div>
                        </InfoGrid>
                    </DetailsContainer>
                </SpecimenLayout>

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
                                Predicted Distribution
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
                                <SuitabilityMapLayer distribution={distributionModel} layer="continuous" />
                            </MapContainer>
                            <DistMapToolbar>
                                <DistToolbarBtn onClick={() => setDistResetSignal((v) => v + 1)}>
                                    <RotateCcw size={14} /> RESET VIEW
                                </DistToolbarBtn>
                            </DistMapToolbar>
                            <DistMapLegend>
                                <SuitabilityLegend layer="continuous" metrics={distributionModel.metrics} />
                            </DistMapLegend>
                        </DistributionMapWrapper>
                        {(distributionModel.ensembleAuc || distributionModel.ensembleTss) && (
                            <p style={{ fontSize: typography.sizes.small, color: theme.mutedText }}>
                                Ensemble AUC: {distributionModel.ensembleAuc?.toFixed(3) ?? 'N/A'} · Ensemble TSS:{' '}
                                {distributionModel.ensembleTss?.toFixed(3) ?? 'N/A'}
                            </p>
                        )}
                    </DistributionCard>
                )}

                <AppFooter />
            </MainContent>
        </PageContainer>
    );
}
