import React, { useRef, useState, useEffect } from "react";
import styled, { useTheme } from "styled-components";
import { AppSidebar } from '@/components/app-sidebar';
import { formatScientificName } from '@/lib/formatScientificName';
import { ChevronLeft, ChevronRight, ScanText, Microscope, Ruler, ArrowRight } from 'lucide-react';
import axios from "axios";
import { Link, router, usePage } from '@inertiajs/react';

const PageContainer = styled.div`
  display: flex;
  background: ${props => props.theme.background};
  min-height: 100vh;
  width: 100%;
`;

const MainContent = styled.main`
  flex: 1;
  font-family: 'Segoe UI', Tahoma, sans-serif;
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
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04);
  width: 100%;
  box-sizing: border-box;

  h2 {
    color: ${props => props.theme.accent};
    font-size: 1.875rem;
    font-weight: 800;
    margin: 0 0 1rem 0;
    text-align: center;
  }
  p {
    color: ${props => props.theme.text};
    font-size: 1.10rem;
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

const GalleryImage = styled.div`
  width: calc((100% - 3rem) / 3);
  height: 450px;
  border-radius: 1.25rem;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
  flex-shrink: 0;
  cursor: pointer;
  position: relative;
  overflow: hidden;
  background: ${props => props.theme.background};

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
  transition: opacity 0.3s ease, transform 0.3s ease;
  border-radius: 0 0 1.25rem 1.25rem;

  ${GalleryImage}:hover & {
    opacity: 1;
    transform: translateY(0);
  }

  span {
    color: white;
    font-size: 1rem;
    font-weight: 600;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.5);
  }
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


const SectionTitle = styled.h3`
  color: ${props => props.theme.text};
  text-transform: uppercase;
  font-size: 1.125rem;
  letter-spacing: 0.15em;
  font-weight: 800;
  margin-bottom: 1.5rem;
  text-align: center;
`;

const PageHeader = styled.header`
  padding: 0.5rem 0 0.5rem 0;
  h1 {
    font-size: 1.80rem;
    font-weight: 800;
    color: ${props => props.theme.brandText};
    margin: 0;
    span {
      color: ${props => props.theme.accent};
    }
  }
  p {
    color: ${props => props.theme.mutedText};
    font-size: 0.70rem;
    letter-spacing: 0.15em;
    text-transform: uppercase;
    font-weight: 800;
    margin-top: 0.25rem;
  }
`;

const PageFooter = styled.footer`
  border-top: 1px solid ${props => props.theme.background};
  padding: 1.5rem 0;
  text-align: center;
  color: ${props => props.theme.mutedText};
  font-size: 0.8rem;
  font-weight: 500;
  width: 100%;
  box-sizing: border-box;
`;

const PipelineSection = styled.section`
  background: ${props => props.theme.cardBg};
  padding: 1.5rem 2rem;
  border-radius: 1.5rem;
  border: 1px solid ${props => props.theme.background};
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
  width: 100%;
  box-sizing: border-box;
  text-align: center;
`;

const PipelineLabel = styled.p`
  color: ${props => props.theme.accent};
  font-size: 0.75rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.2em;
  margin: 0 0 0.5rem 0;
`;

const PipelineTitle = styled.h2`
  color: ${props => props.theme.accent};
  font-size: 1.875rem;
  font-weight: 800;
  margin: 0 0 0.5rem 0;
`;

const PipelineSubtitle = styled.p`
  color: ${props => props.theme.mutedText};
  font-size: 1rem;
  margin: 0 0 1.5rem 0;
`;

const PipelineGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 1.5rem;
`;

const PipelineCard = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
  transition: transform 0.2s;

  &:hover {
    transform: translateY(-4px);
  }
`;

const PipelineIconCircle = styled.div`
  width: 52px;
  height: 52px;
  border-radius: 50%;
  background: ${props => props.theme.accent};
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
`;

const PipelineTryLink = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  color: ${props => props.theme.accent};
  font-size: 0.8rem;
  font-weight: 700;
  margin-top: 0.25rem;
  opacity: 0.8;
`;

const PipelineStepTitle = styled.h4`
  color: ${props => props.theme.text};
  font-size: 1rem;
  font-weight: 700;
  margin: 0;
`;

const PipelineStepDesc = styled.p`
  color: ${props => props.theme.mutedText};
  font-size: 0.9rem;
  line-height: 1.5;
  margin: 0;
`;

export default function Home() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const recentScrollRef = useRef<HTMLDivElement>(null);
  const theme = useTheme() as any;
  const { auth } = usePage().props as any;
  const userName = auth?.user?.name ?? 'there';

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
      const scrollAmount = scrollRef.current.clientWidth;
      scrollRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth'
      });
    }
  };

  const handleRecentScroll = (direction: 'left' | 'right') => {
    if (recentScrollRef.current) {
      const scrollAmount = recentScrollRef.current.clientWidth;
      recentScrollRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth'
      });
    }
  };


  return (
    <PageContainer>
      <AppSidebar />
      
      <MainContent>
        <PageHeader>
          <h1>Welcome, <span>{userName}</span></h1>
          <p>Sarawak Herbarium Digitisation Platform</p>
        </PageHeader>

        <PipelineSection>
          <PipelineLabel>Our Pipeline</PipelineLabel>
          <PipelineTitle>How It Works</PipelineTitle>
          <PipelineSubtitle>Intelligent automation in three powerful steps.</PipelineSubtitle>
          <PipelineGrid>
            <PipelineCard onClick={() => router.get('/digitalisation')}>
              <PipelineIconCircle><ScanText size={22} /></PipelineIconCircle>
              <PipelineStepTitle>OCR</PipelineStepTitle>
              <PipelineStepDesc>Extracts text from plant images or labels.</PipelineStepDesc>
              <PipelineTryLink>Try it <ArrowRight size={13} /></PipelineTryLink>
            </PipelineCard>
            <PipelineCard onClick={() => router.get('/identification')}>
              <PipelineIconCircle><Microscope size={22} /></PipelineIconCircle>
              <PipelineStepTitle>Cross Domain Identification</PipelineStepTitle>
              <PipelineStepDesc>Plant species identification across domains.</PipelineStepDesc>
              <PipelineTryLink>Try it <ArrowRight size={13} /></PipelineTryLink>
            </PipelineCard>
            <PipelineCard onClick={() => router.get('/job')}>
              <PipelineIconCircle><Ruler size={22} /></PipelineIconCircle>
              <PipelineStepTitle>LeafMachine2</PipelineStepTitle>
              <PipelineStepDesc>Leaf measurement and masking analysis.</PipelineStepDesc>
              <PipelineTryLink>Try it <ArrowRight size={13} /></PipelineTryLink>
            </PipelineCard>
          </PipelineGrid>
        </PipelineSection>

        <div>
          <SectionTitle>Herbarium Gallery</SectionTitle>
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
                    onClick={() => {
                      router.get('/plant-details', { sheet_id: item.id });
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <img src={item.image_path} alt={item.name} />
                    <GalleryNameOverlay>
                      <span>{formatScientificName(item.name)}</span>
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

        <div>
          <SectionTitle>Recent Herbarium Added</SectionTitle>
          <GalleryWrapper>
            <IconButton onClick={() => handleRecentScroll('left')}>
              <ChevronLeft size={24} />
            </IconButton>

            <CarouselContainer ref={recentScrollRef}>
              {loading ? (
                <div style={{ padding: "20px", color: theme.mutedText }}>Loading recent items...</div>
              ) : (
                recentSpecies.map((plant, i) => (
                  <GalleryImage
                    key={i}
                    onClick={() => router.get('/plant-details', { sheet_id: plant.id })}
                    style={{ cursor: 'pointer' }}
                  >
                    <img src={plant.image} alt={plant.name} />
                    <GalleryNameOverlay>
                      <span>{formatScientificName(plant.name)}</span>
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

        <PageFooter>
          Acknowledgement — 
        </PageFooter>
      </MainContent>
    </PageContainer>
  );
}