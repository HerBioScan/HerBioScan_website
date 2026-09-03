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
  ocrProgressStep?: string | null;
  herbascanProgressStep?: string | null;
};

const normalizeStatus = (value?: string | null): string => (value ?? "").trim().toLowerCase();

export const normalizeWorkflowStatus = normalizeStatus;

export const isCompletedStatus = (value?: string | null): boolean => normalizeStatus(value) === "completed";

export const isFailedStatus = (value?: string | null): boolean => normalizeStatus(value) === "failed";

export const isTerminalStatus = (value?: string | null): boolean => {
  const normalized = normalizeStatus(value);
  return normalized === "completed" || normalized === "failed";
};

const hasServiceSubmission = (input: WorkflowProgressInput): boolean => {
  const ocrStatus = normalizeStatus(input.ocrStatus);
  const ocrStep = normalizeStatus(input.ocrProgressStep);
  const leafStep = normalizeStatus(input.herbascanProgressStep);

  if (["queued", "running", "completed", "failed"].includes(ocrStatus)) {
    return true;
  }

  if (
    ocrStep.includes("queued")
    || ocrStep.includes("running")
    || ocrStep.includes("completed")
    || ocrStep.includes("failed")
  ) {
    return true;
  }

  return leafStep.includes("submitted");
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

export const buildMainWorkflowProgress = (input: WorkflowProgressInput): WorkflowProgress => {
  const iqcStatus = normalizeStatus(input.iqcStatus);
  const ocrStatus = normalizeStatus(input.ocrStatus);
  const herbascanStatus = normalizeStatus(input.herbascanStatus);

  const step1Completed = input.hasUploadedImages;
  const step1Failed = false;

  const step2Completed = iqcStatus === "completed";
  const step2Failed = iqcStatus === "failed";

  const step3Completed = hasServiceSubmission(input);
  const step3Failed = false;

  const ocrDone = ocrStatus === "completed" || ocrStatus === "skipped";
  const herbascanDone = herbascanStatus === "completed" || herbascanStatus === "skipped";
  const step4Completed = ocrDone && herbascanDone;
  const step4Failed = ocrStatus === "failed" || herbascanStatus === "failed";

  const steps: WorkflowStep[] = [
    {
      id: 1,
      label: "Upload Image",
      state: stateFor(step1Completed, !step1Completed, step1Failed),
    },
    {
      id: 2,
      label: "Image Quality Check",
      state: stateFor(step2Completed, step1Completed && !step2Completed && !step2Failed, step2Failed),
    },
    {
      id: 3,
      label: "Extraction",
      state: stateFor(step3Completed, step2Completed && !step3Completed && !step4Failed, step3Failed),
    },
    {
      id: 4,
      label: "Completed",
      state: stateFor(step4Completed, step3Completed && !step4Completed && !step4Failed, step4Failed),
    },
  ];

  return {
    steps,
    isCompleted: step4Completed,
    isFailed: steps.some((step) => step.state === "failed"),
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
