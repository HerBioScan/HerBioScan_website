export type WorkflowStepState = "pending" | "active" | "completed" | "failed";

export type WorkflowStep = {
  id: 1 | 2 | 3 | 4;
  label: string;
  state: WorkflowStepState;
};

export type WorkflowProgress = {
  steps: WorkflowStep[];
  isCompleted: boolean;
  isFailed: boolean;
};

export type WorkflowProgressInput = {
  hasUploadedImages: boolean;
  iqcStatus?: string | null;
  ocrStatus?: string | null;
  herbascanStatus?: string | null;
  // Metadata of every accepted sheet is saved to the species catalogue.
  metadataSaved?: boolean;
  // Sheets whose segmentation still needs a reviewer (null review data counts as reviewed).
  unreviewedSheets?: number;
  // IQC passed but the job has not been started yet (the "Review & Start Job" state).
  pendingStart?: boolean;
};

export type JobStage = "pending_start" | "in_progress" | "in_review" | "completed" | "failed";

const normalizeStatus = (value?: string | null): string => (value ?? "").trim().toLowerCase();

export const normalizeWorkflowStatus = normalizeStatus;

export const isCompletedStatus = (value?: string | null): boolean => normalizeStatus(value) === "completed";

export const isFailedStatus = (value?: string | null): boolean => normalizeStatus(value) === "failed";

export const isTerminalStatus = (value?: string | null): boolean => {
  const normalized = normalizeStatus(value);
  return normalized === "completed" || normalized === "failed";
};

const stateFor = (
  completed: boolean,
  active: boolean,
  failed: boolean,
): WorkflowStepState => {
  if (failed) {
    return "failed";
  }

  if (completed) {
    return "completed";
  }

  if (active) {
    return "active";
  }

  return "pending";
};

const serviceDone = (status: string): boolean => status === "completed" || status === "skipped";

// The one lifecycle every page shares: Pending start > In progress > In review > Completed (or Failed).
// Completed needs the metadata saved to the catalogue AND no sheet left to review.
export const jobStage = (input: WorkflowProgressInput): JobStage => {
  const iqcStatus = normalizeStatus(input.iqcStatus);
  const ocrStatus = normalizeStatus(input.ocrStatus);
  const herbascanStatus = normalizeStatus(input.herbascanStatus);

  if (iqcStatus === "failed" || ocrStatus === "failed" || herbascanStatus === "failed") {
    return "failed";
  }

  if (serviceDone(ocrStatus) && serviceDone(herbascanStatus)) {
    return input.metadataSaved && (input.unreviewedSheets ?? 0) === 0 ? "completed" : "in_review";
  }

  return input.pendingStart ? "pending_start" : "in_progress";
};

export const buildMainWorkflowProgress = (input: WorkflowProgressInput): WorkflowProgress => {
  const stage = jobStage(input);
  const uploaded = input.hasUploadedImages;
  const extractionDone = stage === "in_review" || stage === "completed";
  const completed = stage === "completed";
  const failed = stage === "failed";

  const steps: WorkflowStep[] = [
    {
      id: 1,
      label: "Upload Image",
      state: stateFor(uploaded, !uploaded, false),
    },
    {
      id: 2,
      label: "Extraction",
      state: stateFor(extractionDone, uploaded && !failed, failed),
    },
    {
      id: 3,
      label: "Under Review",
      state: stateFor(completed, extractionDone, false),
    },
    {
      id: 4,
      label: "Completed",
      state: stateFor(completed, false, false),
    },
  ];

  return {
    steps,
    isCompleted: completed,
    isFailed: failed,
  };
};

export const serviceProgressPercent = (status?: string | null, progressStep?: string | null): number => {
  const normalizedStatus = normalizeStatus(status);
  const normalizedStep = normalizeStatus(progressStep);

  if (normalizedStatus === "completed" || normalizedStatus === "failed" || normalizedStatus === "skipped") {
    return 100;
  }

  if (normalizedStatus === "running") {
    return 75;
  }

  if (normalizedStatus === "accepted") {
    return 25;
  }

  if (normalizedStatus === "queued") {
    return 0;
  }

  if (normalizedStep.includes("completed") || normalizedStep.includes("failed")) {
    return 100;
  }

  if (normalizedStep.includes("running")) {
    return 75;
  }

  if (normalizedStep.includes("submitted") || normalizedStep.includes("accepted")) {
    return 25;
  }

  if (normalizedStep.includes("queued") || normalizedStep.includes("dispatch")) {
    return 0;
  }

  return 0;
};
