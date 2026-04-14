import React from "react";
import styled from "styled-components";
import { AppSidebar } from '@/components/app-sidebar';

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

  &:hover {
    // transform: translateY(-4px);
    box-shadow: 0 12px 20px -5px rgba(0, 0, 0, 0.1);
    border-color: ${props => props.theme.accent};
  }
`;

const CardImageStage = styled.div`
  height: 380px; 
  background: #fdfdfd; 
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  padding: 10px;

  img {
    width: 100%;
    height: 100%;
    object-fit: contain; 
  }
`;

const TopSpeciesList = styled.div`
  padding: 1.25rem;
  border-top: 1px solid ${props => props.theme.background};
  background: ${props => props.theme.cardBg};

  .list-header {
    font-size: 9px;
    font-weight: 800;
    color: ${props => props.theme.mutedText};
    text-transform: uppercase;
    margin-bottom: 12px;
    display: block;
  }
`;

const SpeciesMatchRow = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 0;
  border-bottom: 1px solid ${props => props.theme.background}80;

  &:last-child { border-bottom: none; }

  .match-name {
    font-size: 0.875rem;
    font-style: italic;
    font-weight: 600;
    color: ${props => props.theme.text};
  }

  .match-percent {
    font-size: 0.75rem;
    font-weight: 800;
    color: ${props => props.theme.accent};
  }
`;

export default function HistoryPage() {
  const historyItems = [
    { 
      id: 1, 
      name: "Quercus alba", 
      img: "/sample/373/1.jpg",
      topMatches: [
        { name: "Quercus alba", confidence: "98%" }
      ]
    },
    { 
      id: 2, 
      name: "Acer saccharum", 
      img: "https://images.unsplash.com/photo-1502082553048-f009c37129b9?q=80&w=300",
      topMatches: [
        { name: "Acer saccharum", confidence: "94%" }
      ]
    },
    { 
      id: 3, 
      name: "Fagus grandifolia", 
      img: "https://images.unsplash.com/photo-1523712999610-f77fbcfc3843?q=80&w=300",
      topMatches: [
        { name: "Fagus grandifolia", confidence: "89%" }
      ]
    },
  ];

  return (
    <PageContainer>
      <AppSidebar />
      <MainContent>
        <ContentWrapper>
          <Header>
            <h1>Identification History</h1>
            <p>Review and access specific herbarium sheet details</p>
          </Header>

          <HistoryGrid>
            {historyItems.map((item) => (
              <HistoryCard key={item.id}>
                <CardImageStage>
                  <img src={item.img} alt={item.name} />
                </CardImageStage>

                <TopSpeciesList>
                  <span className="list-header">Top Species Matches</span>
                  {item.topMatches.map((match, index) => (
                    <SpeciesMatchRow key={index}>
                      <span className="match-name">{match.name}</span>
                      <span className="match-percent">{match.confidence}</span>
                    </SpeciesMatchRow>
                  ))}
                </TopSpeciesList>
              </HistoryCard>
            ))}
          </HistoryGrid>
        </ContentWrapper>
      </MainContent>
    </PageContainer>
  );
}