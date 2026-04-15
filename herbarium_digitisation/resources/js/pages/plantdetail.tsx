import React from "react";
import styled from "styled-components";
import { AppSidebar } from '@/components/app-sidebar';
import { Leaf, Info, Image as ImageIcon, RotateCcw } from "lucide-react";
import { usePage, router } from '@inertiajs/react';

const MainLayout = styled.div`
  display: flex;
  width: 100%;
  height: 100vh;
  background: ${props => props.theme.background};
`;

const ContentArea = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  margin-left: 16rem; 
  height: 100vh;
  padding: 2rem;
  gap: 1.5rem;
  overflow-y: auto;
`;

const HerbariumImageContainer = styled.div`
  background: ${props => props.theme.cardBg};
  height: 400px; 
  border-radius: 12px;
  box-shadow: 0 2px 10px rgba(0,0,0,0.05);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border: 1px solid ${props => props.theme.mutedText}20;
  position: relative;
  overflow: hidden;
`;

const SpecimenImage = styled.img`
  width: 100%;
  height: 100%;
  object-fit: contain; 
  background: ${props => props.theme.background}80;
`;

const DetailsContainer = styled.div`
  flex: 1;
  background: ${props => props.theme.cardBg};
  border-radius: 12px;
  border: 1px solid ${props => props.theme.mutedText}20;
  display: flex;
  flex-direction: column;
  padding: 2.5rem;
  box-shadow: 0 4px 15px rgba(0,0,0,0.03);
`;

const DetailHeader = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid ${props => props.theme.mutedText}20;
  padding-bottom: 1.2rem;
  margin-bottom: 2rem;

  h2 {
    font-size: 0.85rem;
    color: ${props => props.theme.mutedText};
    letter-spacing: 0.15em;
    font-weight: 800;
    text-transform: uppercase;
  }
`;

const InfoGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 2.5rem;
`;

const InfoItem = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.6rem;

  label {
    font-size: 0.75rem;
    color: ${props => props.theme.mutedText}A0;
    font-weight: 700;
    text-transform: uppercase;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  p {
    font-size: 1.1rem;
    color: ${props => props.theme.text};
    font-weight: 600;
  }
`;

const NoImageState = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1rem;
  color: ${props => props.theme.mutedText};
  
  p {
    font-size: 0.9rem;
    font-weight: 500;
  }
`;

const BackButton = styled.button`
  align-self: flex-start;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 0px;
  background: transparent;
  color: ${props => props.theme.accent};
  border: none;
  cursor: pointer;
  font-size: 0.85rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  transition: all 0.2s ease;

  svg {
    transition: transform 0.2s ease;
  }

  &:hover {
    color: ${props => props.theme.text};
    
    svg {
      transform: translateX(-4px); 
    }
  }
`;

export default function PlantDetails() {
  const { plant } = usePage().props as any;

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
        {/* BACK BUTTON */}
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
          Return to Map
        </BackButton>

        {/* HERBARIUM IMAGE */}
        <HerbariumImageContainer>
          {plant.sample_image_path ? (
            <SpecimenImage 
              src={plant.sample_image_path} 
              alt={plant.scientific_name} 
              onError={(e) => {
                (e.target as HTMLImageElement).src = 'https://via.placeholder.com/400x600?text=Specimen+Image+Not+Found';
              }}
            />
          ) : (
            <NoImageState>
              <ImageIcon size={64} strokeWidth={1} />
              <p>No specimen image available for this record</p>
            </NoImageState>
          )}
        </HerbariumImageContainer>

        {/* DETAILS */}
        <DetailsContainer>
          <DetailHeader>
            <h2>Specimen Metadata</h2>
            <Info size={20} color="#bdc3c7" />
          </DetailHeader>

          <InfoGrid>
            <InfoItem>
              <label><Leaf size={14} /> Species Name</label>
              <p>{plant.scientific_name}</p>
            </InfoItem>
            {/* <InfoItem>
              <label><Calendar size={14} /> Collection Date</label>
              <p>{specimenData.date}</p>
            </InfoItem>
            <InfoItem>
              <label><Tag size={14} /> Family</label>
              <p>{specimenData.family}</p>
            </InfoItem>
            <InfoItem>
              <label><MapPin size={14} /> Location</label>
              <p>{specimenData.location}</p>
            </InfoItem> */}
            
            <div style={{ gridColumn: '1 / -1', marginTop: '1rem' }}>
              <label>Description</label>
              <p style={{ lineHeight: '1.7', color: '#7f8c8d', marginTop: '0.6rem', fontWeight: '400' }}>
                {plant.description || "No additional description available for this Sarawak herbarium specimen."}
              </p>
            </div>
          </InfoGrid>
        </DetailsContainer>
      </ContentArea>
    </MainLayout>
  );
}