import React from "react";
import styled from "styled-components";
import { AppSidebar } from '@/components/app-sidebar';
import { formatScientificName } from '@/lib/formatScientificName';
import { useEffect, useState } from "react";

const PageContainer = styled.div`
  display: flex;
  background: ${props => props.theme.background};
  min-height: 100vh;
`;

const MainContent = styled.main`
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 2.5rem;
`;

const ContentWrapper = styled.div`
  max-width: 80rem;
  width: 100%;
  margin: 0;
  display: flex;
  flex-direction: column;
  flex: 1;
  box-sizing: border-box;
  padding: 0;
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
    // font-style: italic;
    font-weight: 600;
    color: ${props => props.theme.text};
  }

  .match-percent {
    font-size: 0.75rem;
    font-weight: 800;
    color: ${props => props.theme.accent};
  }
`;

const Banner = styled.div<{ $tone: 'error' | 'info' }>`
  border-radius: 0.8rem;
  border: 1px solid ${props => props.$tone === 'error' ? '#fecaca' : '#dbeafe'};
  background: ${props => props.$tone === 'error' ? '#fef2f2' : '#eff6ff'};
  color: ${props => props.$tone === 'error' ? '#991b1b' : '#1d4ed8'};
  padding: 0.75rem 0.9rem;
  margin-bottom: 1rem;
  font-size: 0.78rem;
  font-weight: 700;
`;

export default function HistoryPage() {
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchDashboard() {
      try {
        const response = await fetch("/api/identification-dashboard");
        const data = await response.json();

        setJobs(data.jobs || []);
      } catch (error) {
        console.error("Failed to fetch dashboard:", error);
      } finally {
        setLoading(false);
      }
    }

    fetchDashboard();
  }, []);

  return (
    <PageContainer>
      <AppSidebar />

      <MainContent>
        <ContentWrapper>
          <Header>
            <h1>Identification Jobs</h1>
            <p>All uploaded specimens and processing status</p>
          </Header>

          {/* ================= LOADING ================= */}
          {loading && jobs.length === 0 ? (
            <Banner $tone="info">Loading jobs...</Banner>
          ) : null}

          {/* ================= EMPTY STATE ================= */}
          {!loading && jobs.length === 0 ? (
            <Banner $tone="info">
              No identification jobs found. Upload an image to start.
            </Banner>
          ) : null}

          {/* ================= JOB GRID ================= */}
          {jobs.length > 0 && (
            <HistoryGrid>
              {jobs.map((job) => (
                <HistoryCard key={job.id}>
                  {/* ================= IMAGE ================= */}
                  <CardImageStage>
                    <img
                      src={
                        job.file_path
                          ? `/storage/${job.file_path}`
                          : "/placeholder.jpg"
                      }
                      alt="specimen"
                    />
                  </CardImageStage>

                  {/* ================= STATUS BADGE ================= */}
                  <div style={{ marginBottom: "10px" }}>
                    <span
                      style={{
                        fontSize: "10px",
                        padding: "4px 8px",
                        borderRadius: "6px",
                        color: "white",
                        textTransform: "uppercase",
                        fontWeight: 700,
                        background:
                          job.status === "completed"
                            ? "#4a6741"
                            : job.status === "processing"
                            ? "#f59e0b"
                            : "#ef4444",
                      }}
                    >
                      {job.status}
                    </span>
                  </div>

                  {/* ================= CONTENT ================= */}
                  <TopSpeciesList>
                    {/* COMPLETED */}
                    {job.status === "completed" && job.result ? (
                      <>
                        <span className="list-header">
                          Top Prediction
                        </span>

                        <SpeciesMatchRow>
                          <span className="match-name">
                            {formatScientificName(
                              job.result.predictions?.[0]?.species ||
                                "Unknown"
                            )}
                          </span>

                          <span className="match-percent">
                            {(
                              (job.result.predictions?.[0]
                                ?.confidence || 0) * 100
                            ).toFixed(2)}
                            %
                          </span>
                        </SpeciesMatchRow>
                      </>
                    ) : null}

                    {/* PROCESSING */}
                    {job.status === "processing" && (
                      <span
                        style={{
                          fontSize: "12px",
                          color: "#9ca3af",
                        }}
                      >
                        Processing image... please wait
                      </span>
                    )}

                    {/* FAILED */}
                    {job.status === "failed" && (
                      <span
                        style={{
                          fontSize: "12px",
                          color: "#ef4444",
                        }}
                      >
                        Failed: {job.error || "Unknown error"}
                      </span>
                    )}

                    {/* ================= TIMESTAMP ================= */}
                    <span
                      style={{
                        fontSize: "10px",
                        color: "#9ca3af",
                        marginTop: "10px",
                        display: "block",
                      }}
                    >
                      Created:{" "}
                      {new Date(job.created_at).toLocaleString()}
                    </span>
                  </TopSpeciesList>
                </HistoryCard>
              ))}
            </HistoryGrid>
          )}
        </ContentWrapper>
      </MainContent>
    </PageContainer>
  );
}
