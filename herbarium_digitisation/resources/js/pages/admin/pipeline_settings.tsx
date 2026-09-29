import React from "react";
import styled from "styled-components";
import { usePage, router } from '@inertiajs/react';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import {
  Card,
  MainContent,
  MutedText,
  PageContainer,
  PageTitle,
  StatusBadge,
  typography,
} from '@/styles/shared';

const SettingsGrid = styled.div`
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  max-width: 640px;
`;

const ServiceRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.5rem;
`;

const ServiceInfo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.35rem;

  h4 {
    margin: 0;
    font-size: ${typography.sizes.medium};
    font-weight: ${typography.weights.bold};
  }
`;

const ServiceControls = styled.div`
  display: flex;
  align-items: center;
  gap: 1rem;
  flex-shrink: 0;
`;

const SwitchTrack = styled.button<{ $on: boolean }>`
  width: 3rem;
  height: 1.65rem;
  border-radius: 999px;
  border: none;
  padding: 0.2rem;
  cursor: pointer;
  background: ${(p) => (p.$on ? p.theme.secondaryGreen : '#d1d5db')};
  display: flex;
  align-items: center;
  justify-content: ${(p) => (p.$on ? 'flex-end' : 'flex-start')};
  transition: background 0.2s ease;

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

const SwitchThumb = styled.span`
  width: 1.25rem;
  height: 1.25rem;
  border-radius: 50%;
  background: white;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
  display: block;
`;

type ServiceKey = 'iqc' | 'cc' | 'ocr' | 'herbascan';

export default function PipelineSettings() {
  const { iqcEnabled, ccEnabled, ocrEnabled, herbascanEnabled } = usePage().props as unknown as {
    iqcEnabled: boolean;
    ccEnabled: boolean;
    ocrEnabled: boolean;
    herbascanEnabled: boolean;
  };
  const [pending, setPending] = React.useState<ServiceKey | null>(null);

  const toggle = (service: ServiceKey, current: boolean) => {
    setPending(service);
    router.post(
      '/admin/pipeline-settings',
      { service, enabled: !current },
      {
        preserveScroll: true,
        preserveState: true,
        onFinish: () => setPending(null),
      },
    );
  };

  const services: Array<{
    key: ServiceKey;
    label: string;
    description: string;
    enabled: boolean;
  }> = [
    {
      key: 'iqc',
      label: 'Image Quality Check',
      description:
        'Screens uploaded images and rejects blurry or unusable ones before extraction. When off, all uploads are auto-accepted.',
      enabled: iqcEnabled,
    },
    {
      key: 'cc',
      label: 'Colour Correction',
      description:
        'Corrects colour using a reference colour card before images are sent for extraction. When off, original images are used as-is.',
      enabled: ccEnabled,
    },
    {
      key: 'ocr',
      label: 'OCR Extraction',
      description:
        'Extracts text from accepted images after submission. When off, submissions skip OCR without blocking HerbaScan.',
      enabled: ocrEnabled,
    },
    {
      key: 'herbascan',
      label: 'HerbaScan',
      description:
        'Sends accepted images to HerbaScan for measurement and segmentation. When off, submissions skip HerbaScan without blocking OCR.',
      enabled: herbascanEnabled,
    },
  ];

  return (
    <PageContainer>
      <AppSidebar />

      <MainContent $gap="2rem" $overflowY="auto">
        <div>
          <PageTitle>Pipeline Settings</PageTitle>
          <MutedText>
            Turn digitisation services on or off. Disabled services are skipped automatically —
            the flow keeps working either way.
          </MutedText>
        </div>

        <SettingsGrid>
          {services.map((service) => (
            <Card key={service.key} $isColumn $padding="1.5rem" $gap="1rem">
              <ServiceRow>
                <ServiceInfo>
                  <h4>{service.label}</h4>
                  <MutedText>{service.description}</MutedText>
                </ServiceInfo>
                <ServiceControls>
                  <StatusBadge $inline $tone={service.enabled ? 'active' : 'inactive'}>
                    {service.enabled ? 'Active' : 'Disabled'}
                  </StatusBadge>
                  <SwitchTrack
                    $on={service.enabled}
                    disabled={pending === service.key}
                    role="switch"
                    aria-checked={service.enabled}
                    aria-label={`Toggle ${service.label}`}
                    onClick={() => toggle(service.key, service.enabled)}
                  >
                    <SwitchThumb />
                  </SwitchTrack>
                </ServiceControls>
              </ServiceRow>
            </Card>
          ))}
        </SettingsGrid>

        <AppFooter />
      </MainContent>
    </PageContainer>
  );
}
