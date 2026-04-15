import React, { useCallback, useEffect, useMemo, useState } from "react";
import styled, { keyframes } from "styled-components";
import { AppSidebar } from "@/components/app-sidebar";
import { WorkflowStepper } from "@/components/workflow-stepper";
import { buildMainWorkflowProgress, normalizeWorkflowStatus } from "@/lib/workflow-progress";

type OcrImageResult = {
  image_id: number;
  original_filename: string;
  stored_path: string;
  preview_url?: string;
  ocr_status: string;
  llm_verified: Record<string, unknown>;
  editable_details?: EditableDetails;
};

type OcrResultsResponse = {
  job_id: string;
  status: string;
  iqc_status: string;
  ocr_status: string;
  ocr_engine?: string | null;
  ocr_progress_step: string | null;
  ocr_error_message: string | null;
  leafmachine_status: string;
  leafmachine_progress_step: string | null;
  uploaded_images_count: number;
  accepted_images_count: number;
  rejected_images_count: number;
  leafmachine_started_at: string | null;
  leafmachine_completed_at: string | null;
  leafmachine_failed_at: string | null;
  images: OcrImageResult[];
};

type PersistedMeasurement = {
  measurement_id: number;
  component_name: string | null;
  component_type: string | null;
  perimeter: number | null;
  area: number | null;
  bbox_min_long_side: number | null;
  bbox_min_short_side: number | null;
  units: number | null;
  conversion_factor: number | null;
  aspect_ratio: string | null;
  source_filename?: string | null;
};

type SegmentationArtifact = {
  artifact_id: number;
  source_path: string;
  kind: string | null;
  media_type: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  storage_status: string;
  preview_url: string | null;
};

type PersistedOutputsResponse = {
  job_id: string;
  leafmachine_status: string;
  results_imported_at: string | null;
  measurements: PersistedMeasurement[];
  segmentation_artifacts: SegmentationArtifact[];
};

type EditableDetails = Record<string, string>;

const pulse = keyframes`
  0% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.2); opacity: 0.7; }
  100% { transform: scale(1); opacity: 1; }
`;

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
  min-height: 100vh;
`;

const ContentWrapper = styled.div`
  max-width: 88rem;
  width: 100%;
  margin: 0 auto;
  padding: 0 2.5rem 2.5rem 2.5rem;
  display: flex;
  flex-direction: column;
  flex: 1;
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

const StatusPanel = styled.section`
  // background: white;
  // border-radius: 1rem;
  // border: 1px solid #e5e7eb;
  // padding: 0.85rem 1rem;
  // display: flex;
  // justify-content: space-between;
  // align-items: center;
  // gap: 0.75rem;
  // flex-wrap: wrap;
  // margin-bottom: 1.5rem;
`;

const StatusBadge = styled.span<{ $tone: "ok" | "warn" | "error" }>`
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  border-radius: 999px;
  padding: 0.4rem 0.8rem;
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  background: ${({ $tone }) => ($tone === "ok" ? "#dcfce7" : $tone === "error" ? "#fee2e2" : "#fef3c7")};
  color: ${({ $tone }) => ($tone === "ok" ? "#166534" : $tone === "error" ? "#991b1b" : "#92400e")};
`;

const LayoutGrid = styled.div`
  display: flex;
  gap: 2rem;
  flex: 1;
  min-height: 0;
  padding-bottom: 2rem;
`;

const PreviewCard = styled.div`
  flex: 1;
  background: ${props => props.theme.cardBg};
  border-radius: 1.5rem;
  border: 1px solid ${props => props.theme.mutedText}30;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
  padding: 1.5rem;
  position: relative;
  display: flex;
`;

const ImageStage = styled.div`
  flex: 1;
  background: ${props => props.theme.background};
  border: 1px solid ${props => props.theme.mutedText}20;
  box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.02);
  border-radius: 1.25rem;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2.5rem;
`;

const PlaceholderText = styled.p`
  color: ${props => props.theme.mutedText};
  font-weight: 800;
  font-size: 1.5rem;
  text-transform: uppercase;
  opacity: 0.2;
`;

const StageImage = styled.img`
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: 0.75rem;
`;

const ValidationOverlay = styled.div`
  position: absolute;
  bottom: 1.5rem;
  right: 1.5rem;
  background:${props => props.theme.cardBg}E6;
  backdrop-filter: blur(10px);
  border: 1px solid ${props => props.theme.mutedText}40;
  padding: 1rem;
  border-radius: 1.25rem;
  box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
  min-width: 160px;
  z-index: 10;
  text-align: right;
`;

const StatusText = styled.div<{ $tone: "ok" | "warn" | "error" }>`
  font-size: 10px;
  font-weight: 800;
  text-transform: uppercase;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.5rem;
  color: ${props => props.theme.text};
  margin-top: 0.3rem;

  .dot {
    width: 8px;
    height: 8px;
    background: ${({ $tone }) => ($tone === "ok" ? "#22c55e" : $tone === "error" ? "#ef4444" : "#f59e0b")};
    border-radius: 50%;
    box-shadow: 0 0 8px ${({ $tone }) => ($tone === "ok" ? "#22c55e" : $tone === "error" ? "#ef4444" : "#f59e0b")};
    animation: ${pulse} 2s infinite ease-in-out;
  }

  .highlight {
    color: ${({ $tone }) => ($tone === "ok" ? "#16a34a" : $tone === "error" ? "#dc2626" : "#b45309")};
  }
`;

const DetailsSidebar = styled.div`
  width: 400px;
  background: ${props => props.theme.cardBg};
  border-radius: 1.5rem;
  border: 1px solid ${props => props.theme.mutedText}30;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
  padding: 2rem;
  display: flex;
  flex-direction: column;
`;

const DetailsTitle = styled.h2`
  text-align: center;
  font-size: 0.7rem;
  font-weight: 800;
  color: ${props => props.theme.mutedText};
  text-transform: uppercase;
  letter-spacing: 0.3em;
  margin-bottom: 1.5rem;
`;

const SelectWrap = styled.div`
  margin-bottom: 1rem;

  label {
    display: block;
    font-size: 10px;
    font-weight: 800;
    color: ${props => props.theme.mutedText};
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin-bottom: 0.25rem;
  }

  select {
    width: 100%;
    border: 1px solid ${props => props.theme.mutedText}40;
    border-radius: 0.6rem;
    padding: 0.5rem 0.65rem;
    font-size: 0.85rem;
    color: ${props => props.theme.text};
    background: ${props => props.theme.background};
  }
`;

const Form = styled.form`
  display: flex;
  flex-direction: column;
  flex: 1;
  gap: 1.5rem;
`;

const InputGroup = styled.div`
  border-bottom: 1px solid ${props => props.theme.mutedText}30;
  padding-bottom: 0.5rem;

  label {
    display: block;
    font-size: 10px;
    font-weight: 800;
    color: ${props => props.theme.mutedText};
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin-bottom: 0.25rem;
  }

  input {
    width: 100%;
    border: none;
    outline: none;
    padding: 0;
    font-size: 0.95rem;
    font-weight: 600;
    color: ${props => props.theme.text};
    background: transparent;

    &::placeholder {
      color: ${props => props.theme.mutedText}80;
    }

    &.italic {
      font-style: italic;
    }
  }
`;

const SaveButton = styled.button`
  width: 100%;
  background: ${props => props.theme.secondaryGreen};
  color: white;
  padding: 1rem;
  border-radius: 0.75rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.2em;
  font-size: 0.8rem;
  border: none;
  cursor: pointer;
  box-shadow: 0 10px 15px -3px rgba(93, 115, 86, 0.3);
  margin-top: auto;
  transition: all 0.2s;

  &:hover {
    background: ${props => props.theme.accent};
    transform: translateY(-2px);
    box-shadow: 0 12px 20px -5px rgba(74, 103, 65, 0.4);
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
    transform: none;
  }
`;

const ErrorText = styled.p`
  margin: 0;
  color: #b91c1c;
  font-size: 0.8rem;
`;

const SaveMessage = styled.p<{ $tone: "success" | "error" }>`
  margin: 0 0 0.75rem 0;
  font-size: 0.8rem;
  font-weight: 600;
  color: ${({ $tone }) => ($tone === "success" ? "#166534" : "#b91c1c")};
`;

const OutputsSection = styled.section`
  margin-top: 1.5rem;
  background: ${props => props.theme.cardBg};
  border-radius: 1.5rem;
  border: 1px solid ${props => props.theme.mutedText}30;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
  padding: 1.5rem;
`;

const OutputsTitle = styled.h3`
  margin: 0;
  font-size: 0.75rem;
  font-weight: 800;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: ${props => props.theme.mutedText};
`;

const OutputsGrid = styled.div`
  margin-top: 1rem;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 1rem;
`;

const OutputCard = styled.div`
  border: 1px solid ${props => props.theme.mutedText}30;
  border-radius: 1rem;
  padding: 0.9rem;
  min-height: 220px;
`;

const OutputCardTitle = styled.h4`
  margin: 0 0 0.55rem 0;
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: ${props => props.theme.text};
`;

const SegmentationGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
  gap: 0.55rem;
`;

const SegmentationThumbLink = styled.a`
  display: block;
  border: 1px solid ${props => props.theme.mutedText}40;
  border-radius: 0.6rem;
  overflow: hidden;
  background: ${props => props.theme.background};
  text-decoration: none;
  height: 96px;

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
`;

const TableWrap = styled.div`
  max-height: 300px;
  overflow: auto;
  border: 1px solid ${props => props.theme.mutedText}30;
  border-radius: 0.6rem;
`;

const MeasurementTable = styled.table`
  width: 100%;
  border-collapse: collapse;
  min-width: 520px;

  th,
  td {
    padding: 0.45rem 0.55rem;
    border-bottom: 1px solid ${props => props.theme.mutedText}20;
    font-size: 0.74rem;
    text-align: left;
    color: ${props => props.theme.text};
    white-space: nowrap;
  }

  th {
    position: sticky;
    top: 0;
    background: ${props => props.theme.background};
    font-size: 0.7rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: ${props => props.theme.mutedText};
  }
`;

const EmptyOutputText = styled.p`
  margin: 0;
  font-size: 0.8rem;
  color: ${props => props.theme.mutedText};
`;

const FilterCaption = styled.p`
  margin: 0.35rem 0 0 0;
  font-size: 0.72rem;
  font-weight: 700;
  color: ${props => props.theme.mutedText};
`;

function toneForStatus(status: string): "ok" | "warn" | "error" {
  if (status === "completed") return "ok";
  if (status === "failed") return "error";
  return "warn";
}

function normalizeEditableDetails(payload: unknown): EditableDetails {
  const asRecord = (payload && typeof payload === "object") ? payload as Record<string, unknown> : {};
  const output: EditableDetails = {};

  for (const [key, value] of Object.entries(asRecord)) {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      output[key] = String(value);
    } else if (Array.isArray(value)) {
      output[key] = value
        .map((item) => (typeof item === "string" || typeof item === "number" || typeof item === "boolean") ? String(item) : "")
        .filter((item) => item !== "")
        .join(", ");
    } else {
      output[key] = "";
    }
  }

  return output;
}

function labelizeField(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function normalizedStem(value: string | null | undefined): string {
  if (!value) {
    return "";
  }

  const normalized = value.replace(/\\/g, "/");
  const base = normalized.split("/").pop() ?? normalized;
  const withoutExt = base.replace(/\.[^.]+$/, "");
  return withoutExt.trim().toLowerCase();
}

function buildImageTokens(image: OcrImageResult | null): string[] {
  if (!image) {
    return [];
  }

  const tokens = new Set<string>();

  [image.original_filename, image.stored_path]
    .map((value) => normalizedStem(value))
    .filter((value) => value !== "")
    .forEach((value) => {
      tokens.add(value);
    });

  return Array.from(tokens);
}

function containsImageToken(value: string | null | undefined, tokens: string[]): boolean {
  if (!value || tokens.length === 0) {
    return false;
  }

  const haystack = value.toLowerCase();
  return tokens.some((token) => haystack.includes(token));
}

export default function Digitalisation1() {
  const jobId = useMemo(() => {
    if (typeof window === "undefined") {
      return null;
    }

    const params = new URLSearchParams(window.location.search);
    return params.get("job_id");
  }, []);

  const [data, setData] = useState<OcrResultsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedImageId, setSelectedImageId] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [formData, setFormData] = useState<EditableDetails>({});
  const [outputs, setOutputs] = useState<PersistedOutputsResponse | null>(null);
  const [outputsError, setOutputsError] = useState<string | null>(null);
  const csrfToken = useMemo(
    () => document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') ?? "",
    []
  );

  const fetchOutputs = useCallback(async (): Promise<void> => {
    if (!jobId) {
      return;
    }

    try {
      const response = await fetch(`/api/digitisation/jobs/${encodeURIComponent(jobId)}/outputs`, {
        headers: {
          Accept: "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        credentials: "same-origin",
      });

      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(payload.message || "Failed to load persisted outputs.");
      }

      setOutputs(payload as PersistedOutputsResponse);
      setOutputsError(null);
    } catch (err) {
      setOutputsError(err instanceof Error ? err.message : "Failed to load persisted outputs.");
    }
  }, [jobId]);

  useEffect(() => {
    if (!jobId) {
      setLoading(false);
      setError("Missing job id. Return to Digitisation and submit a validated batch.");
      setOutputs(null);
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;

    const fetchResults = async (): Promise<string | null> => {
      try {
        const response = await fetch(`/api/digitisation/jobs/${encodeURIComponent(jobId)}/ocr-results`, {
          headers: {
            Accept: "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
          credentials: "same-origin",
        });

        const payload = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(payload.message || "Failed to load OCR results.");
        }

        if (cancelled) {
          return null;
        }

        const typedPayload = payload as OcrResultsResponse;
        setData(typedPayload);
        setError(null);
        await fetchOutputs();
        return `${typedPayload.ocr_status}|${typedPayload.leafmachine_status}`;
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load OCR results.");
        }
        return null;
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    const poll = async () => {
      const status = await fetchResults();

      if (cancelled) {
        return;
      }

      const [ocrState, leafState] = (status || "|").split("|");
      const ocrTerminal = ocrState === "completed" || ocrState === "failed";
      const leafTerminal = leafState === "completed" || leafState === "failed";
      const shouldContinue = !status || !ocrTerminal || !leafTerminal;

      if (shouldContinue) {
        timerId = window.setTimeout(() => {
          void poll();
        }, 4000);
      }
    };

    void poll();

    return () => {
      cancelled = true;
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [jobId, fetchOutputs]);

  const cards = data?.images ?? [];
  const statusText = data?.ocr_status ?? "pending";
  const iqcStatus = data?.iqc_status ?? "pending";
  const leafmachineStatus = data?.leafmachine_status ?? data?.status ?? "pending";
  const leafmachineTone = toneForStatus(leafmachineStatus);
  const workflowProgress = buildMainWorkflowProgress({
    hasUploadedImages: (data?.uploaded_images_count ?? 0) > 0,
    iqcStatus,
    ocrStatus: normalizeWorkflowStatus(statusText),
    leafmachineStatus: normalizeWorkflowStatus(leafmachineStatus),
    ocrProgressStep: data?.ocr_progress_step ?? null,
    leafmachineProgressStep: data?.leafmachine_progress_step ?? null,
  });

  const measurements = outputs?.measurements ?? [];
  const segmentationArtifacts = outputs?.segmentation_artifacts ?? [];
  const storedSegmentations = segmentationArtifacts.filter((artifact) => Boolean(artifact.preview_url));

  useEffect(() => {
    if (cards.length === 0) {
      setSelectedImageId(null);
      return;
    }

    if (!cards.some((card) => card.image_id === selectedImageId)) {
      setSelectedImageId(cards[0].image_id);
    }
  }, [cards, selectedImageId]);

  const selectedCard = cards.find((card) => card.image_id === selectedImageId) ?? null;
  const selectedImageTokens = useMemo(() => buildImageTokens(selectedCard), [selectedCard]);

  const filteredSegmentations = useMemo(() => {
    if (!selectedCard) {
      return storedSegmentations;
    }

    return storedSegmentations.filter((artifact) =>
      containsImageToken(artifact.source_path, selectedImageTokens)
    );
  }, [selectedCard, storedSegmentations, selectedImageTokens]);

  const filteredMeasurements = useMemo(() => {
    if (!selectedCard) {
      return measurements;
    }

    if (selectedImageTokens.length === 0) {
      return [];
    }

    const bySourceFilename = measurements.filter((measurement) =>
      containsImageToken(measurement.source_filename, selectedImageTokens)
    );

    if (bySourceFilename.length > 0) {
      return bySourceFilename;
    }

    return measurements.filter((measurement) =>
      containsImageToken(measurement.component_name, selectedImageTokens)
      || containsImageToken(measurement.component_type, selectedImageTokens)
    );
  }, [measurements, selectedCard, selectedImageTokens]);

  useEffect(() => {
    if (!selectedCard) {
      setFormData({});
      setSaveError(null);
      setSaveSuccess(null);
      return;
    }

    setFormData(
      selectedCard.editable_details
        ? normalizeEditableDetails(selectedCard.editable_details)
        : {}
    );
    setSaveError(null);
    setSaveSuccess(null);
  }, [selectedCard]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!jobId || !selectedCard) {
      setSaveError("No image selected.");
      return;
    }

    setIsSaving(true);
    setSaveError(null);
    setSaveSuccess(null);

    try {
      const response = await fetch(
        `/api/digitisation/jobs/${encodeURIComponent(jobId)}/images/${selectedCard.image_id}/details`,
        {
          method: "POST",
          headers: {
            "Accept": "application/json",
            "Content-Type": "application/json",
            "X-Requested-With": "XMLHttpRequest",
            "X-CSRF-TOKEN": csrfToken,
          },
          credentials: "same-origin",
          body: JSON.stringify({ editable_details: formData }),
        }
      );

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.message || "Failed to save image details.");
      }

      const nextEditable = normalizeEditableDetails(payload.editable_details);
      const nextLlmVerified = (payload.llm_verified && typeof payload.llm_verified === "object")
        ? payload.llm_verified as Record<string, unknown>
        : selectedCard.llm_verified;

      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          images: prev.images.map((img) =>
            img.image_id === selectedCard.image_id
              ? {
                  ...img,
                  editable_details: nextEditable,
                  llm_verified: nextLlmVerified,
                }
              : img
          ),
        };
      });

      setFormData(nextEditable);
      setSaveSuccess(payload.message || "Image details saved.");
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to save image details.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <PageContainer>
      <AppSidebar />

      <MainContent>
        <ContentWrapper>
          <Header>
            <h1>Plant Details</h1>
            <p>Analyze and Save Specimen Data</p>
          </Header>

          <StatusPanel>
            <div>
              <strong>Job:</strong> {jobId ?? "-"}
            </div>
            <StatusBadge $tone={toneForStatus(statusText)}>
              OCR: {statusText}
            </StatusBadge>
            <StatusBadge $tone="warn">
              Engine: {data?.ocr_engine === 'qwen' ? 'Qwen OCR' : data?.ocr_engine === 'tesseract' ? 'Tesseract OCR' : (data?.ocr_engine ?? 'Default')}
            </StatusBadge>
            <StatusBadge $tone={leafmachineTone}>
              LeafMachine: {leafmachineStatus}
            </StatusBadge>
            <div>{data?.ocr_progress_step ? `Step: ${data.ocr_progress_step}` : "Waiting for OCR callback..."}</div>

            <WorkflowStepper steps={workflowProgress.steps} compact />
          </StatusPanel>

          {error ? <ErrorText>{error}</ErrorText> : null}
          {!error && data?.ocr_error_message ? <ErrorText>{data.ocr_error_message}</ErrorText> : null}

          <LayoutGrid>
            <PreviewCard>
              <ImageStage>
                {selectedCard?.preview_url ? (
                  <StageImage
                    src={selectedCard.preview_url}
                    alt={selectedCard.original_filename}
                  />
                ) : selectedCard ? (
                  <PlaceholderText>{selectedCard.original_filename}</PlaceholderText>
                ) : loading ? (
                  <PlaceholderText>Loading OCR Results</PlaceholderText>
                ) : (
                  <PlaceholderText>No Image Selected</PlaceholderText>
                )}
              </ImageStage>

              <ValidationOverlay>
                <p
                  style={{
                    fontSize: "9px",
                    color: "#9ca3af",
                    fontWeight: 800,
                    textTransform: "uppercase",
                    letterSpacing: "0.1em",
                    marginBottom: "4px",
                    borderBottom: "1px solid #f3f4f6",
                    paddingBottom: "2px",
                  }}
                >
                  OCR Validation
                </p>
                <StatusText $tone={toneForStatus(selectedCard?.ocr_status ?? statusText)}>
                  Status: <span className="highlight">{selectedCard?.ocr_status ?? statusText}</span>
                  <span className="dot" />
                </StatusText>
              </ValidationOverlay>

            </PreviewCard>

            <DetailsSidebar>
              <DetailsTitle>Details</DetailsTitle>

              <Form onSubmit={handleSave}>
                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "1.5rem" }}>
                  {saveSuccess ? <SaveMessage $tone="success">{saveSuccess}</SaveMessage> : null}
                  {saveError ? <SaveMessage $tone="error">{saveError}</SaveMessage> : null}

                  <SelectWrap>
                    <label>Image</label>
                    <select
                      value={selectedImageId ?? ""}
                      onChange={(e) => setSelectedImageId(Number(e.target.value))}
                      disabled={cards.length === 0}
                    >
                      {cards.length === 0 ? <option value="">No OCR images yet</option> : null}
                      {cards.map((card) => (
                        <option key={card.image_id} value={card.image_id}>
                          {card.original_filename}
                        </option>
                      ))}
                    </select>
                  </SelectWrap>

                  {Object.keys(formData).length === 0 ? (
                    <ErrorText></ErrorText>
                  ) : (
                    Object.entries(formData).map(([fieldKey, fieldValue]) => (
                      <InputGroup key={fieldKey}>
                        <label>{labelizeField(fieldKey)}</label>
                        <input
                          type="text"
                          name={fieldKey}
                          placeholder={`Enter ${labelizeField(fieldKey)}...`}
                          value={fieldValue}
                          onChange={handleInputChange}
                        />
                      </InputGroup>
                    ))
                  )}
                </div>

                <SaveButton type="submit" disabled={!selectedCard || isSaving}>
                  {isSaving ? "Saving..." : "Edit & Save"}
                </SaveButton>
              </Form>
            </DetailsSidebar>
          </LayoutGrid>

          <OutputsSection>
            <OutputsTitle>Persisted Outputs</OutputsTitle>
            <FilterCaption>
              {selectedCard
                ? `Filtered by selected image: ${selectedCard.original_filename}`
                : "Select an image to filter segmented outputs and measurements."}
            </FilterCaption>
            {outputsError ? <ErrorText>{outputsError}</ErrorText> : null}

            <OutputsGrid>
              <OutputCard>
                <OutputCardTitle>Segmented Images</OutputCardTitle>

                {filteredSegmentations.length === 0 ? (
                  <EmptyOutputText>
                    {!selectedCard
                      ? "Select an image to view its segmented outputs."
                      : leafmachineStatus === "completed"
                        ? "No segmented images matched the selected image."
                        : "Segmented images will appear here once LeafMachine output persistence completes."}
                  </EmptyOutputText>
                ) : (
                  <SegmentationGrid>
                    {filteredSegmentations.map((artifact) => (
                      <SegmentationThumbLink
                        key={artifact.artifact_id}
                        href={artifact.preview_url ?? "#"}
                        target="_blank"
                        rel="noreferrer"
                        title={artifact.source_path}
                      >
                        <img
                          src={artifact.preview_url ?? ""}
                          alt={artifact.source_path}
                          loading="lazy"
                        />
                      </SegmentationThumbLink>
                    ))}
                  </SegmentationGrid>
                )}
              </OutputCard>

              <OutputCard>
                <OutputCardTitle>Measurements</OutputCardTitle>

                {filteredMeasurements.length === 0 ? (
                  <EmptyOutputText>
                    {!selectedCard
                      ? "Select an image to view its measurements."
                      : leafmachineStatus === "completed"
                        ? "No measurements matched the selected image."
                        : "Measurements will appear here after LeafMachine finishes processing."}
                  </EmptyOutputText>
                ) : (
                  <TableWrap>
                    <MeasurementTable>
                      <thead>
                        <tr>
                          <th>Component</th>
                          <th>Type</th>
                          <th>Area</th>
                          <th>Perimeter</th>
                          <th>Aspect</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredMeasurements.map((measurement) => (
                          <tr key={measurement.measurement_id}>
                            <td>{measurement.component_name ?? "-"}</td>
                            <td>{measurement.component_type ?? "-"}</td>
                            <td>{measurement.area ?? "-"}</td>
                            <td>{measurement.perimeter ?? "-"}</td>
                            <td>{measurement.aspect_ratio ?? "-"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </MeasurementTable>
                  </TableWrap>
                )}
              </OutputCard>
            </OutputsGrid>
          </OutputsSection>
        </ContentWrapper>
      </MainContent>
    </PageContainer>
  );
}
