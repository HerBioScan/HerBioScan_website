import React from 'react';
import { useForm, Link } from '@inertiajs/react';
import styled from 'styled-components';
import { ArrowLeft, Mail, Shield, User as UserIcon, UserPlus } from 'lucide-react';
import { AppSidebar } from '@/components/app-sidebar';
import { AppFooter } from '@/components/app-footer';
import { useTranslation } from '@/lib/i18n';
import {
  Card,
  FormLabel,
  MainContent,
  MutedText,
  PageContainer,
  PageTitle,
  PrimaryButton,
  typography,
    selectChevron,
} from '@/styles/shared';

const ContentArea = styled.div`
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
`;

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

const FormCard = styled(Card).attrs({ $isColumn: true, $padding: '2.5rem' })`
  width: 100%;
  gap: 1.75rem;
`;

const FieldGroup = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
`;

const FieldWrapper = styled.div`
  position: relative;
  display: flex;
  align-items: center;

  svg {
    position: absolute;
    left: 1.1rem;
    color: ${(props) => props.theme.accent};
    opacity: 0.6;
  }
`;

const fieldStyles = `
  width: 100%;
  padding: 1rem 1rem 1rem 3.1rem;
  border-radius: 1rem;
  border: 2px solid transparent;
  font-size: ${typography.sizes.small};
  font-weight: ${typography.weights.semibold};
  box-sizing: border-box;
  transition: all 0.2s ease;
`;

const Input = styled.input`
  ${fieldStyles}
  background: ${(props) => props.theme.background};
  color: ${(props) => props.theme.text};

  &:focus {
    outline: none;
    border-color: ${(props) => props.theme.accent};
  }
`;

const Select = styled.select`
  ${fieldStyles}
  background: ${(props) => props.theme.background};
  color: ${(props) => props.theme.text};
  cursor: pointer;

  &:focus {
    outline: none;
    border-color: ${(props) => props.theme.accent};
  }
    ${selectChevron}
`;

const FieldError = styled.span`
  color: #dc2626;
  font-size: ${typography.sizes.small};
`;

const Actions = styled.div`
  display: flex;
  gap: 1rem;
  justify-content: flex-end;
`;

const CancelLink = styled(Link)`
  display: inline-flex;
  align-items: center;
  padding: 0.75rem 1.5rem;
  border-radius: 0.75rem;
  border: 1px solid rgba(0, 0, 0, 0.15);
  color: #64748b;
  text-decoration: none;
  font-weight: 600;
  font-size: ${typography.sizes.small};

  &:hover {
    background: rgba(0, 0, 0, 0.03);
  }
`;

export default function CreateUser() {
  const { t } = useTranslation();
  const { data, setData, post, processing, errors } = useForm({
    name: '',
    email: '',
    role: 'junior_botanist',
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    post('/admin/users');
  };

  return (
    <PageContainer>
      <AppSidebar />
      <MainContent $gap="2rem" $overflowY="auto">
        <ContentArea>
          <div>
            <BackLink href="/admin/admin_dashboard">
              <ArrowLeft size={16} strokeWidth={3} />
              {t('admin.backToAccounts')}
            </BackLink>
            <PageTitle>{t('admin.createTitle')}</PageTitle>
            <MutedText>{t('admin.createSubtitle')}</MutedText>
          </div>

          <FormCard as="form" onSubmit={handleSubmit}>
            <FieldGroup>
              <FormLabel>{t('admin.fullName')}</FormLabel>
              <FieldWrapper>
                <UserIcon size={18} />
                <Input
                  value={data.name}
                  onChange={(e) => setData('name', e.target.value)}
                  placeholder={t('admin.namePlaceholder')}
                />
              </FieldWrapper>
              {errors.name && <FieldError>{errors.name}</FieldError>}
            </FieldGroup>

            <FieldGroup>
              <FormLabel>{t('admin.email')}</FormLabel>
              <FieldWrapper>
                <Mail size={18} />
                <Input
                  type="email"
                  value={data.email}
                  onChange={(e) => setData('email', e.target.value)}
                  placeholder={t('admin.emailPlaceholder')}
                />
              </FieldWrapper>
              {errors.email && <FieldError>{errors.email}</FieldError>}
            </FieldGroup>

            <FieldGroup>
              <FormLabel>{t('admin.role')}</FormLabel>
              <FieldWrapper>
                <Shield size={18} />
                <Select value={data.role} onChange={(e) => setData('role', e.target.value)}>
                  <option value="junior_botanist">{t('profile.juniorBotanist')}</option>
                  <option value="senior_botanist">{t('profile.seniorBotanist')}</option>
                  <option value="admin">{t('profile.admin')}</option>
                </Select>
              </FieldWrapper>
              {errors.role && <FieldError>{errors.role}</FieldError>}
            </FieldGroup>

            <MutedText>
              {t('admin.inviteNote')}
            </MutedText>

            <Actions>
              <CancelLink href="/admin/admin_dashboard">{t('common.cancel')}</CancelLink>
              <PrimaryButton
                type="submit"
                disabled={processing}
                style={{
                  padding: '0.75rem 1.75rem',
                  borderRadius: '0.75rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  width: 'auto',
                }}
              >
                <UserPlus size={18} />
                {processing ? t('auth.creating') : t('admin.createUser')}
              </PrimaryButton>
            </Actions>
          </FormCard>
        </ContentArea>

        <AppFooter />
      </MainContent>
    </PageContainer>
  );
}
