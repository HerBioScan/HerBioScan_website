import React, { useRef, useState, useEffect } from "react";
import styled, { useTheme } from "styled-components";
import { AppSidebar } from '@/components/app-sidebar';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import axios from "axios";
import { Link, router  } from '@inertiajs/react';

const PageContainer = styled.div`
  display: flex;
  background: ${props => props.theme.background};
  min-height: 100vh;
  width: 100%;
`;

const MainContent = styled.main`
  flex: 1;
  padding: 2.5rem;
  display: flex;
  flex-direction: column;
  gap: 3rem;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
`;

const AboutSection = styled.section`
  background: ${props => props.theme.cardBg};
  padding: 2.5rem;
  border-radius: 1.5rem;
  border: 1px solid ${props => props.theme.background};
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
  width: 100%;
  box-sizing: border-box;
  
  h2 {
    color: ${props => props.theme.accent};
    font-size: 1.875rem;
    font-weight: 800;
    margin: 0 0 1rem 0;
  }
  p {
    color: #6b7280;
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
  
  &::-webkit-scrollbar { display: none; }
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
  background-image: url(${props => props.src});
  background-size: contain;
  background-position: center;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
  flex-shrink: 0;
  cursor: pointer;
`;

const IconButton = styled.button`
  background: ${props => props.theme.cardBg};
  border: none;
  width: 45px;
  height: 45px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 4px 6px rgba(0,0,0,0.05);
  color: ${props => props.theme.secondaryGreen};
  transition: all 0.2s;
  z-index: 2;
  flex-shrink: 0;

  &:hover {
    background: ${props => props.theme.secondaryGreen};
    color: white;
    transform: scale(1.1);
  }
`;

const SpeciesGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 2rem;
  width: 100%;
`;

const SpeciesCard = styled.div`
  background: ${props => props.theme.cardBg};
  border-radius: 1.25rem;
  overflow: hidden;
  border: 1px solid ${props => props.theme.background};
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
  transition: transform 0.2s, box-shadow 0.2s;

  &:hover {
    transform: translateY(-5px);
    box-shadow: 0 12px 20px -5px rgba(0, 0, 0, 0.1);
  }

  .img-container {
    height: 400px;
    width: 100%;
    background: #fdfcf9;
    border-bottom: 1px solid ${props => props.theme.background};
    overflow: hidden;
    
    img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
  }

  .info {
    padding: 1.5rem;
    h3 { 
      margin: 0; 
      font-size: 1.1rem; 
      color: ${props => props.theme.text};
      font-weight: 700;
    }
    span { 
      display: block;
      margin-top: 0.25rem;
      font-size: 0.85rem; 
      color: ${props => props.theme.mutedText};
      font-style: italic; 
    }
  }
`;

const SectionTitle = styled.h3`
  color: ${props => props.theme.mutedText}; 
  text-transform: uppercase; 
  font-size: 0.75rem; 
  letter-spacing: 0.2em; 
  font-weight: 800;
  margin-bottom: 1.5rem;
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

export default function Home() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const theme = useTheme() as any;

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
        console.error("Dashboard controller synchronization failed:", error);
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
        behavior: 'smooth'
      });
    }
  };

  const formatScientificName = (fullName: string) => {
    if (!fullName) return "Unknown Species";
    
    const words = fullName.split(" ");
    
    // If the name is short (2 words or less), italicize the whole thing
    if (words.length <= 2) {
      return <i>{fullName}</i>;
    }

    // Extract genus and species (first two words) -> Italicized
    const botanicalName = words.slice(0, 2).join(" ");
    
    // Extract authors (everything else) -> Plain Text
    const authorCitation = words.slice(2).join(" ");

    return (
      <>
        <i>{botanicalName}</i> {authorCitation}
      </>
    );
  };

  return (
    <PageContainer>
      <AppSidebar />
      
      <MainContent>
        <AboutSection>
          <h2>About</h2>
          <p>
            Automated Digitisation and Information Extraction from Herbarium Specimens is a project being developed in conjunction with the Sarawak Forest Department (FDS). By automatically extracting important information from specimen images such as species names, collection dates, and locations, the technology seeks to digitise herbarium specimens and convert physical plant records into easily accessible digital data.
          </p>
          <p>
            The software detects and extracts text from herbarium specimen labels using technologies like optical character recognition (OCR), and natural language processing (NLP). Additionally, it has a plant identification tool that allows users to submit field or herbarium photos to accurately predict the species name, helping in the conversion of physical plant records into digital data that can be used for conservation and research.
          </p>
          <p>
            Our goal is to increase access to herbarium data in order to help biodiversity study and conservation. The method makes it easier and more effective for researchers, conservationists, and educators to study Sarawak's botanical record by digitizing specimen data.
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
                <div style={{ padding: "20px", color: theme.mutedText }}>Loading gallery items...</div>
              ) : (
                galleryImages.map((item: any, index) => (
                  <GalleryImage 
                    key={index} 
                    src={item.image_path} 
                    onClick={() => {
                      // Send scientific_name instead of id
                      router.get('/plant-details', { scientific_name: item.name });
                    }}
                    style={{ cursor: 'pointer' }}
                  />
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
                  router.get('/plant-details', { scientific_name: plant.name });
                }}
              >
                <div className="img-container">
                  <img src={plant.image} alt={plant.name} />
                </div>
                <div className="info">
                  <h3>{formatScientificName(plant.name)}</h3>
                  {/* <span>{plant.scientific}</span> */}
                </div>
              </SpeciesCard>
            ))}
          </SpeciesGrid>
        </div>

        <FooterLogoContainer>
        <img 
          src={theme.background === '#f3f4f6' ? "/NeuonAi.png" : "/NeuonAi1.png"} 
          alt="NeuonAi Logo" 
        />
        <img 
          src={theme.background === '#f3f4f6' ? "/Swinburne.png" : "/Swinburne1.png"} 
          alt="Swinburne Logo" 
        />
      </FooterLogoContainer>
      </MainContent>
    </PageContainer>
  );
}