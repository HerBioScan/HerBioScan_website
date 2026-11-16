import React from "react";
import styled from "styled-components";

import { useTranslation } from "@/lib/i18n";
import type { WorkflowStep } from "@/lib/workflow-progress";
import { typography } from "@/styles/shared";

type WorkflowStepperProps = {
  steps: WorkflowStep[];
  compact?: boolean;
};

const StepperContainer = styled.div<{ $compact?: boolean }>`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin: ${({ $compact }) => ($compact ? "0.85rem 0 0.2rem 0" : "2.5rem 0 1rem 0")};
  width: 100%;
  padding: 0 0.5rem;
`;

const StepWrapper = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  position: relative;
  z-index: 2;
  flex: 1; 
  min-width: 0;
  margin-bottom: 1.5rem;
`;

const StepCircle = styled.div<{ $state: WorkflowStep["state"] }>`
  width: 2.4rem;
  height: 2.4rem;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 800;
  font-size: ${typography.sizes.small};
  transition: all 0.3s ease;
  background-color: white;

  ${({ $state }) => $state === "completed" && `
    background-color: #5d7356;
    color: white;
    border: 2px solid #5d7356;
  `}

  ${({ $state }) => $state === "active" && `
    color: #5d7356;
    background-color: white;
    border: 1px solid #5d7356;
    box-shadow: 0 0 0 2px white, 0 0 0 4px #5d7356;
  `}

  ${({ $state }) => $state === "failed" && `
    color: #b91c1c;
    background-color: #fee2e2;
    border: 2px solid #fca5a5;
  `}

  ${({ $state }) => $state === "pending" && `
    color: #d1d5db;
    border: 2px solid #f3f4f6;
  `}
`;

const StepLine = styled.div<{ $state: WorkflowStep["state"] }>`
  height: 2px;
  flex: 1;
  margin: calc(1.2rem - 1px) 12px 0;
  z-index: 1;
  background-color: ${({ $state }) => {
    if ($state === "failed") {
      return "#fca5a5";
    }

    if ($state === "completed") {
      return "#5d7356";
    }

    return "#e5e7eb";
  }};
`;

const StepText = styled.span<{ $state: WorkflowStep["state"] }>`
  font-size: ${typography.sizes.small};
  font-weight: 700;
  text-transform: uppercase;
  margin-top: 1rem;
  letter-spacing: 0.05em;
  text-align: center;
  transition: color 0.3s ease;

  color: ${({ $state }) => {
    if ($state === "failed") {
      return "#b91c1c";
    }

    if ($state === "active" || $state === "completed") {
      return "#5d7356";
    }

    return "#d1d5db";
  }};
`;

export function WorkflowStepper({ steps, compact = false }: WorkflowStepperProps) {
  const { t } = useTranslation();
  // The four steps have fixed ids; their translated names live in digitisation.steps.
  const stepLabel = (step: WorkflowStep): string => {
    const key = `digitisation.steps.s${step.id}` as const;
    return step.id >= 1 && step.id <= 4 ? t(key as "digitisation.steps.s1") : step.label;
  };

  if (steps.length === 0) {
    return null;
  }

  return (
    <StepperContainer $compact={compact}>
      {steps.map((step, index) => {
        const marker = step.state === "failed" ? "!" : String(step.id);

        return (
          <React.Fragment key={step.id}>
            <StepWrapper>
              <StepCircle $state={step.state}>{marker}</StepCircle>
              <StepText $state={step.state}>{stepLabel(step)}</StepText>
            </StepWrapper>

            {index < steps.length - 1 ? <StepLine $state={step.state} /> : null}
          </React.Fragment>
        );
      })}
    </StepperContainer>
  );
}
