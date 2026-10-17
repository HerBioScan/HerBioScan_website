import React from "react";
import styled from "styled-components";
import { usePage, router, Link } from '@inertiajs/react';
import { ArrowLeft } from 'lucide-react';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { useTranslation } from '@/lib/i18n';
import {
  Card,
  MainContent,
  MutedText,
  PageContainer,
  PageTitle,
  StatusBadge,
  typography,
} from '@/styles/shared';

const BackLink = styled(Link)`
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  color: ${(props) => props.theme.accent};
  text-decoration: none;
  font-weight: ${typography.weights.extrabold};
  font-size: ${typography.sizes.small};
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-bottom: 0.75rem;

  &:hover {
    color: ${(props) => props.theme.text};
  }
`;

const SettingsGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1.5rem;

  @media (max-width: 900px) {
    grid-template-columns: 1fr;
  }
`;

const ServiceRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.5rem;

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
  const { t } = useTranslation();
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
  }> = (
    [
      ['iqc', iqcEnabled],
      ['cc', ccEnabled],
      ['ocr', ocrEnabled],
      ['herbascan', herbascanEnabled],
    ] as const
  ).map(([key, enabled]) => ({
    key,
    label: t(`pipeline.services.${key}.label`),
    description: t(`pipeline.services.${key}.description`),
    enabled,
  }));

  return (
    <PageContainer>
      <AppSidebar />

      <MainContent $gap="2rem" $overflowY="auto">
        <div>
          <BackLink href="/admin/admin_dashboard">
            <ArrowLeft size={16} strokeWidth={3} />
            {t('admin.backToDashboard')}
          </BackLink>
          <PageTitle>{t('admin.pipelineSettings')}</PageTitle>
          <MutedText>{t('pipeline.subtitle')}</MutedText>
        </div>

        <SettingsGrid>
          {services.map((service) => (
            <Card
              key={service.key}
              $isColumn
              $padding="1.5rem"
              $gap="0.75rem"
              style={{ height: '100%', boxSizing: 'border-box' }}
            >
              <ServiceRow>
                <h4>{service.label}</h4>
                <ServiceControls>
                  <StatusBadge $inline $tone={service.enabled ? 'active' : 'inactive'}>
                    {service.enabled ? t('pipeline.active') : t('pipeline.disabled')}
                  </StatusBadge>
                  <SwitchTrack
                    $on={service.enabled}
                    disabled={pending === service.key}
                    role="switch"
                    aria-checked={service.enabled}
                    aria-label={t('pipeline.toggle', { service: service.label })}
                    onClick={() => toggle(service.key, service.enabled)}
                  >
                    <SwitchThumb />
                  </SwitchTrack>
                </ServiceControls>
              </ServiceRow>
              <MutedText>{service.description}</MutedText>
            </Card>
          ))}
        </SettingsGrid>

        <AppFooter />
      </MainContent>
    </PageContainer>
  );
}
