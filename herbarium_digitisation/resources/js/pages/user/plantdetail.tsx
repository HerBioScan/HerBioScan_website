import React, { useState, useEffect } from 'react';
import styled, { keyframes } from 'styled-components';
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
} from 'lucide-react';
import { usePage } from '@inertiajs/react';

const MainLayout = styled.div`
    display: flex;
    width: 100%;
    min-height: 100vh;
    background: ${(props) => props.theme.background};
`;

const ContentArea = styled.div`
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    padding: 2.5rem;
    gap: 1.5rem;
`;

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
    flex: 0 0 450px; /* Maintains your preferred width */
    min-height: 600px;
    padding: 1.5rem;
    border-radius: 12px;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.05);
    display: flex;
    flex-direction: column; /* Stack children vertically */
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

const SpecimenImage = styled.img<{ $isVisible: boolean }>`
    width: 100%;
    height: 100%; /* Force image to fill the container height */
    max-height: 750px;
    object-fit: contain;
    background: white;
    border-radius: 4px;
    opacity: ${(props) => (props.$isVisible ? 1 : 0)};
    transition: opacity 0.3s ease-in-out;
    z-index: 2;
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
        font-size: 0.85rem;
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
        font-size: 0.75rem;
        color: ${(props) => props.theme.mutedText}A0;
        font-weight: 700;
        text-transform: uppercase;
        display: flex;
        align-items: center;
        gap: 8px;
    }

    p {
        font-size: 1.1rem;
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
    font-size: 0.85rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    transition: all 0.2s ease;

    &:hover {
        color: ${(props) => props.theme.text};
        svg {
            transform: translateX(-4px);
        }
    }
`;

export default function PlantDetails() {
    const { plant } = usePage().props as any;
    const [imageLoading, setImageLoading] = useState(true);

    useEffect(() => {
        setImageLoading(true);
    }, [plant?.sheet_image_path]);

    if (!plant) {
        return (
            <MainLayout>
                <AppSidebar />
                <ContentArea>
                    <p>Loading specimen data...</p>
                </ContentArea>
            </MainLayout>
        );
    }

    return (
        <MainLayout>
            <AppSidebar />

            <ContentArea>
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
                    Return
                </BackButton>

                <SpecimenLayout>
                    <HerbariumImageContainer>
                        {plant.sheet_original_path || plant.sheet_image_path ? (
                            <>
                                {imageLoading && <ImageSkeleton />}
                                <SpecimenImage
                                    $isVisible={!imageLoading}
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
                                <p style={{ fontStyle: 'italic' }}>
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
                                        ? plant.collection_date.split(' ')[0]
                                        : 'N/A'}
                                </p>
                            </InfoItem>

                            <InfoItem>
                                <label>
                                    <Calendar size={14} /> Modified Date
                                </label>
                                <p>
                                    {plant.modified_date
                                        ? plant.modified_date.split(' ')[0]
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
                                        fontSize: '0.75rem',
                                        fontWeight: 700,
                                        color: '#94a3b8',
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
                                        fontWeight: 500,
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
                                        fontSize: '0.75rem',
                                        fontWeight: 700,
                                        color: '#94a3b8',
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
                                        fontWeight: 500,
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
                                        fontSize: '0.75rem',
                                        fontWeight: 700,
                                        color: '#94a3b8',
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
                                        fontWeight: 500,
                                    }}
                                >
                                    {plant.plant_description ||
                                        'No description available for this Sarawak specimen.'}
                                </p>
                            </div>
                        </InfoGrid>
                    </DetailsContainer>
                </SpecimenLayout>
            </ContentArea>
        </MainLayout>
    );
}
