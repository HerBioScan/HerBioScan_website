import React, { useState } from "react";
import styled from "styled-components";
import { AppSidebar } from '@/components/app-sidebar';
import { Leaf, Calendar, Info, MapPin, Tag, Image as ImageIcon } from "lucide-react";

const MainLayout = styled.div`
  display: flex;
  width: 100%;
  height: 100vh;
  background: #f4f4f4; 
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
  background: white;
  height: 400px; /* Fixed height for the specimen view */
  border-radius: 12px;
  box-shadow: 0 2px 10px rgba(0,0,0,0.05);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border: 1px solid #e0e0e0;
  position: relative;
  overflow: hidden;
`;

const SpecimenImage = styled.img`
  width: 100%;
  height: 100%;
  object-fit: contain; /* Ensures the herbarium sheet is fully visible */
  background: #fafafa;
`;

const ImageOverlay = styled.div`
  position: absolute;
  top: 1rem;
  left: 1rem;
  background: rgba(44, 62, 80, 0.8);
  color: white;
  padding: 0.5rem 1rem;
  border-radius: 6px;
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 1px;
  text-transform: uppercase;
`;

const DetailsContainer = styled.div`
  flex: 1;
  background: #ffffff;
  border-radius: 12px;
  border: 1px solid #e0e0e0;
  display: flex;
  flex-direction: column;
  padding: 2.5rem;
  box-shadow: 0 4px 15px rgba(0,0,0,0.03);
`;

const DetailHeader = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid #eee;
  padding-bottom: 1.2rem;
  margin-bottom: 2rem;

  h2 {
    font-size: 0.85rem;
    color: #95a5a6;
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
    color: #bdc3c7;
    font-weight: 700;
    text-transform: uppercase;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  p {
    font-size: 1.1rem;
    color: #2c3e50;
    font-weight: 600;
  }
`;

const NoImageState = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1rem;
  color: #bdc3c7;
  
  p {
    font-size: 0.9rem;
    font-weight: 500;
  }
`;

export default function PlantDetails() {
  const [imageSrc, setImageSrc] = useState<string | null>(null); 

  const specimenData = {
    name: "Nepenthes rajah",
    date: "April 04, 2026",
    family: "Nepenthaceae",
    location: "Mount Kinabalu, Sabah",
    notes: "High-resolution digitization of a mature pitcher plant specimen. AI analysis suggests high leaf venation clarity."
  };

  return (
    <MainLayout>
      <AppSidebar />

      <ContentArea>
        {/* HERBARIUM IMAGE */}
        <HerbariumImageContainer>
          
          {imageSrc ? (
            <SpecimenImage src={imageSrc} alt="Digitized Specimen" />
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
            <Info size={20} color="#ecf0f1" />
          </DetailHeader>

          <InfoGrid>
            <InfoItem>
              <label><Leaf size={14} /> Species Name</label>
              <p>{specimenData.name}</p>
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
                {specimenData.notes}
              </p>
            </div>
          </InfoGrid>
        </DetailsContainer>
      </ContentArea>
    </MainLayout>
  );
}