// history.tsx
import React from "react";
import styled from "styled-components";
import { AppSidebar } from '@/components/app-sidebar';
import { formatScientificName } from '@/lib/formatScientificName';
import { useEffect, useState } from "react";
import { Link, router } from '@inertiajs/react';

// ---------- Styled components (mirroring job.tsx) ----------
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
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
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
  /* height: 520px;  ❌ REMOVE FIXED HEIGHT */
  overflow: hidden;
  position: relative;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);

  &:hover {
    box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
    border-color: ${props => props.theme.accent};
  }
`;
interface StatusProps {
  $tone: 'ready' | 'processing' | 'failed';
}

const StatusBadge = styled.div<StatusProps>`
  position: absolute;
  top: 1rem;
  right: 1rem;
  background: ${props => {
    if (props.$tone === 'ready') return '#dcfce7';
    if (props.$tone === 'failed') return '#fee2e2';
    return '#fff7ed';
  }};
  color: ${props => {
    if (props.$tone === 'ready') return '#166534';
    if (props.$tone === 'failed') return '#991b1b';
    return '#9a3412';
  }};
  padding: 0.25rem 0.6rem;
  border-radius: 1rem;
  font-size: 9px;
  font-weight: 800;
  text-transform: uppercase;
  z-index: 5;
  border: 1px solid
    ${props => {
    if (props.$tone === 'ready') return '#bbf7d0';
    if (props.$tone === 'failed') return '#fecaca';
    return '#ffedd5';
  }};
`;
const HumanBadge = styled.div`
  position: absolute;
  bottom: 2rem;   // below status badge
  right : 1rem;

  background: #dce7fc;
  color: #166534;
  border: 1px solid #bbf7d0;

  padding: 0.25rem 0.6rem;
  border-radius: 1rem;

  font-size: 9px;
  font-weight: 800;
  text-transform: uppercase;

  border: 1px solid #bae6fd;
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
  padding-top: 0.5rem;
  font-size: 1rem;
  font-weight: 700;
  color: ${props => props.theme.text};
  margin: 0;
  line-height: 1.3;
}
`;

const CardImageStage = styled.div`
  height: 260px;   // FIXED HEIGHT
  background: ${props => props.theme.background};
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  position: relative;
`;

const CardImagePreview = styled.img`
  width: 100%;
  height: 100%;
  object-fit: contain;
`;

const EmptyImageText = styled.span`
  font-size: 0.72rem;
  text-transform: uppercase;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: ${props => props.theme.mutedText};
`;

const ProgressFooter = styled.div`
  padding: 1.25rem;
  background: ${props => props.theme.cardBg};
  display: flex;
  flex-direction: column;
  gap: 1rem;
  margin-top:auto;
`;

const PredictionRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;

  label {
    display: flex;
    justify-content: space-between;
    font-size: 9px;
    font-weight: 800;
    color: ${props => props.theme.mutedText};
    text-transform: uppercase;
    margin-bottom: 4px;
  }

  .species-name {
    font-size: 0.8rem;
    font-weight: 600;
    color: ${props => props.theme.text};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
`;

const BarBg = styled.div`
  height: 6px;
  background: ${props => props.theme.background};
  border-radius: 10px;
  overflow: hidden;
`;

interface BarFillProps {
  $width: number;
  $color?: string;
}

const BarFill = styled.div<BarFillProps>`
  height: 100%;
  width: ${props => props.$width}%;
  background: ${props => props.$color || '#5d7356'};
  transition: width 0.8s ease-in-out;
`;

const AdditionalMatches = styled.div`
  margin-top: 8px;
  border-top: 1px solid ${props => props.theme.background}80;
  padding-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const MatchItem = styled.div`
  display: flex;
  justify-content: space-between;
  font-size: 0.7rem;
  font-weight: 500;
  color: ${props => props.theme.text};

  .match-percent {
    font-weight: 800;
    color: ${props => props.theme.accent};
  }
`;

const InlineMeta = styled.div`
  font-size: 0.68rem;
  font-weight: 700;
  color: ${props => props.theme.mutedText};
  margin-top: 8px;
  text-align: center;
`;

const Banner = styled.div<{ $tone: 'error' | 'info' }>`
  border-radius: 0.8rem;
  border: 1px solid ${props => (props.$tone === 'error' ? '#fecaca' : '#dbeafe')};
  background: ${props => (props.$tone === 'error' ? '#fef2f2' : '#eff6ff')};
  color: ${props => (props.$tone === 'error' ? '#991b1b' : '#1d4ed8')};
  padding: 0.75rem 0.9rem;
  margin-bottom: 1rem;
  font-size: 0.78rem;
  font-weight: 700;
`;


// ---------- Component ----------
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

  // Helper to map status to badge tone
  const getBadgeTone = (status: string): StatusProps['$tone'] => {
    if (status === 'completed' || status === 'corrected') return 'ready';
    if (status === 'failed') return 'failed';
    return 'processing';
  };

  const formatConfidence = (confidence: number) => Number(confidence).toFixed(2);

  return (
    <PageContainer>
      <AppSidebar />
      <MainContent>
        <ContentWrapper>
          <Header>
            <h1>Identification Jobs</h1>
            <p>All uploaded specimens and processing status</p>
          </Header>

          {loading && jobs.length === 0 ? (
            <Banner $tone="info">Loading jobs...</Banner>
          ) : null}

          {!loading && jobs.length === 0 ? (
            <Banner $tone="info">
              No identification jobs found. Upload an image to start.
            </Banner>
          ) : null}

          {jobs.length > 0 && (
            <HistoryGrid>
              {jobs.map((job) => {
                const tone = getBadgeTone(job.status);
                const statusLabel =
                  job.status === 'completed'
                    ? 'Completed'
                    : job.status === 'corrected'
                      ? 'Corrected'
                      : job.status === 'processing'
                        ? 'Processing'
                        : 'Failed';

                // Top prediction (first in predictions array)
                const topPrediction = job.predictions?.[0] || null;

                const topSpecies = topPrediction
                  ? formatScientificName(topPrediction.species)
                  : job.predicted_species
                    ? formatScientificName(job.predicted_species)
                    : '—';
                const topConfidence = topPrediction
                  ? topPrediction.confidence
                  : job.confidence || 0;

                const correctedSpecies = job.corrected_species
                  ? formatScientificName(job.corrected_species)
                  : null;

                // Additional predictions (skip first)
                const additionalPredictions = job.predictions?.slice(1) || [];

                return (
                  <Link href={`/api/identification/${job.id}`} style={{ textDecoration: 'none', display: 'block', height: '100%' }} key={job.id}>
                    <HistoryCard key={job.id}>
                      <StatusBadge $tone={tone}>{statusLabel}</StatusBadge>

                      <CardTitleArea>
                        <div className="species-label">
                          Job ID
                        </div>

                        <h3>
                          #{job.id}
                        </h3>
                      </CardTitleArea>

                      <CardImageStage>
                        {job.status === 'corrected' && (
                          <HumanBadge>
                            Human Corrected
                          </HumanBadge>
                        )}
                        {job.image_path ? (
                          <CardImagePreview
                            src={`/storage/${job.image_path}`}
                            alt="specimen"
                          />
                        ) : (
                          <EmptyImageText>No image</EmptyImageText>
                        )}
                      </CardImageStage>

                      <ProgressFooter>

                        {/* =========================
      HUMAN CORRECTION MODE
  ========================== */}
                        {job.status === 'corrected' && job.corrected_species && (
                          <>
                            {/* Human correction (TOP MATCH) */}
                            <PredictionRow>
                              <label>
                                <span>Human correction</span>
                                <span>100%</span>
                              </label>

                              <div className="species-name">
                                {formatScientificName(job.corrected_species)}
                              </div>

                              <BarBg>
                                <BarFill $width={100} $color="#2563eb" />
                              </BarBg>
                            </PredictionRow>

                            {/* Model predictions */}
                            {job.predictions?.length > 0 && (
                              <AdditionalMatches>
                                <label>Model predictions</label>

                                {job.predictions.slice(0, 3).map((pred: any, idx: number) => (
                                  <MatchItem key={idx}>
                                    <span>{formatScientificName(pred.species)}</span>
                                    <span className="match-percent">
                                      {formatConfidence(pred.confidence)}%
                                    </span>
                                  </MatchItem>
                                ))}
                              </AdditionalMatches>
                            )}
                          </>
                        )}

                        {/* =========================
                              NORMAL COMPLETED MODE
                          ========================== */}
                        {job.status === 'completed' && topPrediction && (
                          <>
                            <PredictionRow>
                              <label>
                                <span>Top match</span>
                                <span>{formatConfidence(topConfidence)}%</span>
                              </label>

                              <div className="species-name">{topSpecies}</div>

                              <BarBg>
                                <BarFill $width={topConfidence} />
                              </BarBg>
                            </PredictionRow>

                            {additionalPredictions.length > 0 && (
                              <AdditionalMatches>
                                <label>Model predictions</label>

                                {additionalPredictions.slice(0, 3).map((pred: any, idx: number) => (
                                  <MatchItem key={idx}>
                                    <span>{formatScientificName(pred.species)}</span>
                                    <span className="match-percent">
                                      {formatConfidence(pred.confidence)}%
                                    </span>
                                  </MatchItem>
                                ))}
                              </AdditionalMatches>
                            )}
                          </>
                        )}

                        {/* =========================
                            PROCESSING
                        ========================== */}
                        {job.status === 'processing' && (
                          <PredictionRow>
                            <label>Processing</label>
                            <div className="species-name">
                              Your image is being analysed…
                            </div>
                            <BarBg>
                              <BarFill $width={0} />
                            </BarBg>
                          </PredictionRow>
                        )}

                        {/* =========================
                              FAILED
                          ========================== */}
                        {job.status === 'failed' && (
                          <PredictionRow>
                            <label>Error</label>
                            <div className="species-name">
                              {job.error_message || 'Identification failed'}
                            </div>
                            <BarBg>
                              <BarFill $width={0} $color="#ef4444" />
                            </BarBg>
                          </PredictionRow>
                        )}

                        <InlineMeta>
                          Created: {new Date(job.created_at).toLocaleString()}
                        </InlineMeta>

                      </ProgressFooter>
                    </HistoryCard>
                  </Link>
                );
              })}
            </HistoryGrid>
          )}
        </ContentWrapper>
      </MainContent>
    </PageContainer>
  );
}