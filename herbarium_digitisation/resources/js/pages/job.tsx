import React from "react";
import styled from "styled-components";
import { Link } from '@inertiajs/react';
import { AppSidebar } from '@/components/app-sidebar';

interface BarFillProps {
  $width: number;
  $color?: string;
}

interface StatusProps {
  $isComplete: boolean;
}

const PageContainer = styled.div`
  display: flex;
  background: ${props => props.theme.background};
  min-height: 100vh;
`;

const MainContent = styled.main`
  margin-left: 16rem; 
  flex: 1;
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow-y: auto;
`;

const ContentWrapper = styled.div`
  max-width: 80rem;
  width: 100%;
  margin: 0 auto;
  padding: 0 2.5rem 2.5rem 2.5rem;
`;

const Header = styled.header`
  padding: 1.5rem 0 2.5rem 0;
  h1 {
    font-size: 1.875rem;
    font-weight: 800;
    color: ${props => props.theme.brandText};
    margin: 0;
  }
  p {
    color: ${props => props.theme.mutedText};
    font-size: 0.75rem;
    letter-spacing: 0.15em;
    text-transform: uppercase;
    font-weight: 700;
    margin-top: 0.25rem;
  }
`;

const HistoryGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 2rem;
  padding-bottom: 3rem;
`;

const HistoryCard = styled.div`
  background: ${props => props.theme.cardBg};
  border-radius: 1.5rem;
  border: 1px solid ${props => props.theme.background};
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  position: relative;

  &:hover {
    // transform: translateY(-8px);
    box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
    border-color: ${props => props.theme.accent};
  }
`;

const StatusBadge = styled.div<StatusProps>`
  position: absolute;
  top: 1rem;
  right: 1rem;
  background: ${props => props.$isComplete ? '#dcfce7' : '#fff7ed'};
  color: ${props => props.$isComplete ? '#166534' : '#9a3412'};
  padding: 0.25rem 0.6rem;
  border-radius: 1rem;
  font-size: 9px;
  font-weight: 800;
  text-transform: uppercase;
  z-index: 5;
  border: 1px solid ${props => props.$isComplete ? '#bbf7d0' : '#ffedd5'};
`;

const CardTitleArea = styled.div`
  padding: 1.25rem;
  border-bottom: 1px solid ${props => props.theme.background};
  text-align: center;

  .species-label {
    font-size: 9px;
    font-weight: 800;
    color: ${props => props.theme.mutedText};
    text-transform: uppercase;
    letter-spacing: 0.1em;
    margin-bottom: 4px;
  }

  h3 {
    font-size: 1rem;
    font-weight: 700;
    color: ${props => props.theme.text};
    font-style: italic;
    margin: 0;
  }
`;

const CardImageStage = styled.div`
  height: 180px;
  background: ${props => props.theme.background};
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  position: relative;

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
`;

const ProgressFooter = styled.div`
  padding: 1.25rem;
  background: ${props => props.theme.cardBg};
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const ClickableModule = styled(Link)<{ $enabled: boolean }>`
  text-decoration: none;
  display: block;
  padding: 10px;
  border-radius: 1rem;
  transition: all 0.2s ease;
  cursor: ${props => props.$enabled ? 'pointer' : 'default'};
  border: 1px solid transparent;

  ${props => props.$enabled && `
    &:hover {
      background: ${props.theme.background};
      border-color: ${props.theme.accent}40;
      transform: translateY(-2px);
    }
  `}

  label {
    display: flex;
    justify-content: space-between;
    font-size: 9px;
    font-weight: 800;
    color: ${props => props.theme.mutedText};
    text-transform: uppercase;
    margin-bottom: 6px;
    cursor: inherit;

    .action-text {
      color: ${props => props.theme.accent};
      opacity: ${props => props.$enabled ? 1 : 0};
    }
  }
`;

const BarBg = styled.div`
  height: 6px;
  background: ${props => props.theme.background};
  border-radius: 10px;
  overflow: hidden;
`;

const BarFill = styled.div<BarFillProps>`
  height: 100%;
  width: ${props => props.$width}%;
  background: ${props => props.$color || '#5d7356'};
  transition: width 0.8s ease-in-out;
`;

export default function HistoryPage() {
  const historyItems = [
    { id: 1, name: "Quercus alba", ocr: 100, lm2: 100, img: "https://images.unsplash.com/photo-1542601906990-b4d3fb778b09?q=80&w=300" },
    { id: 2, name: "Acer saccharum", ocr: 100, lm2: 45, img: "https://images.unsplash.com/photo-1502082553048-f009c37129b9?q=80&w=300" },
    { id: 3, name: "Fagus grandifolia", ocr: 20, lm2: 100, img: "https://images.unsplash.com/photo-1523712999610-f77fbcfc3843?q=80&w=300" },
  ];

  return (
    <PageContainer>
      <AppSidebar />
      <MainContent>
        <ContentWrapper>
          <Header>
            <h1>Digitisation Job</h1>
            <p>Review and access specific module details</p>
          </Header>

          <HistoryGrid>
            {historyItems.map((item) => {
              const isOcrDone = item.ocr === 100;
              const isLm2Done = item.lm2 === 100;
              const isFullyComplete = isOcrDone && isLm2Done;

              return (
                <HistoryCard key={item.id}>
                  <StatusBadge $isComplete={isFullyComplete}>
                    {isFullyComplete ? "● Ready" : "Processing"}
                  </StatusBadge>
                  
                  <CardTitleArea>
                    <div className="species-label">Identified Species</div>
                    <h3>{item.name}</h3>
                  </CardTitleArea>

                  <CardImageStage>
                    <img src={item.img} alt={item.name} />
                  </CardImageStage>

                  <ProgressFooter>
                    {/* OCR LINK SECTION */}
                    <ClickableModule 
                      href={isOcrDone ? `/digitalisation1` : "#"} 
                      // href={isOcrDone ? `/ocr-details/${item.id}` : "#"} 
                      $enabled={isOcrDone}
                    >
                      <label>
                        <span>OCR Module {isOcrDone && "→"}</span>
                        <span className="action-text">{isOcrDone ? "VIEW DETAILS" : `${item.ocr}%`}</span>
                      </label>
                      <BarBg>
                        <BarFill $width={item.ocr} $color={isOcrDone ? "#4a6741" : "#5d7356"} />
                      </BarBg>
                    </ClickableModule>

                    {/* LEAF MACHINE LINK SECTION */}
                    <ClickableModule 
                      href={isLm2Done ? `/digitalisation${item.id}` : "#"} 
                      // href={isLm2Done ? `/ml-details/${item.id}` : "#"} 
                      $enabled={isLm2Done}
                    >
                      <label>
                        <span>LeafMachine Module {isLm2Done && "→"}</span>
                        <span className="action-text">{isLm2Done ? "VIEW DETAILS" : `${item.lm2}%`}</span>
                      </label>
                      <BarBg>
                        <BarFill $width={item.lm2} $color={isLm2Done ? "#4a6741" : "#5d7356"} />
                      </BarBg>
                    </ClickableModule>
                  </ProgressFooter>
                </HistoryCard>
              );
            })}
          </HistoryGrid>
        </ContentWrapper>
      </MainContent>
    </PageContainer>
  );
}