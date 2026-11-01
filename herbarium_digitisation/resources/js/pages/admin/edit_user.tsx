import React, { useState } from 'react';
import styled from 'styled-components';
import { Link, usePage, useForm } from '@inertiajs/react';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { useTranslation } from '@/lib/i18n';
import { roleLabelKey } from '@/lib/roles';
import {
  ArrowLeft,
  Camera,
  Mail,
  Save,
  Shield,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import {
  Card,
  FormLabel,
  MainContent,
  MutedText,
  PageContainer,
  PageTitle,
  PrimaryButton,
  StatusBadge,
  typography,
    selectChevron,
} from '@/styles/shared';

type EditableUser = {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'junior_botanist' | 'senior_botanist';
  status: 'active' | 'inactive';
  createdAt: string | null;
  profilePhotoUrl: string | null;
};

const ContentArea = styled.div`
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  flex: 1;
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

const LayoutGrid = styled.div`
  display: grid;
  grid-template-columns: 320px 1fr;
  grid-template-rows: 1fr;
  gap: 1.5rem;
  align-items: stretch;
  flex: 1;

  @media (max-width: 720px) {
    grid-template-columns: 1fr;
  }
`;

const SummaryCard = styled(Card).attrs({
  $isColumn: true,
  $padding: '2.75rem 2rem',
})`
  align-items: center;
  text-align: center;
`;

const AvatarWrap = styled.div`
  position: relative;
  margin-bottom: 1.25rem;
`;

const Avatar = styled.div`
  width: 140px;
  height: 140px;
  border-radius: 45px;
  background: ${(props) => props.theme.accent};
  color: white;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: ${typography.sizes.xlarge};
  font-weight: ${typography.weights.black};
  box-shadow: 0 15px 30px rgba(74, 103, 65, 0.15);
  overflow: hidden;

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
`;

const CameraButton = styled.label`
  position: absolute;
  bottom: 2px;
  right: 2px;
  background: ${(props) => props.theme.text};
  color: ${(props) => props.theme.cardBg};
  padding: 10px;
  border-radius: 15px;
  border: 5px solid ${(props) => props.theme.cardBg};
  cursor: pointer;
  display: flex;
  transition: opacity 0.2s;

  &:hover {
    opacity: 0.8;
  }
`;

const RemovePhotoButton = styled.button`
  background: none;
  border: none;
  cursor: pointer;
  color: #dc2626;
  font-size: ${typography.sizes.labelTiny};
  font-weight: ${typography.weights.extrabold};
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-bottom: 1.25rem;
  padding: 0;

  &:hover {
    text-decoration: underline;
  }
`;

const SummaryName = styled.h2`
  margin: 0 0 0.25rem;
  font-size: ${typography.sizes.medium};
  color: ${(props) => props.theme.text};
`;

const SummaryEmail = styled.p`
  margin: 0 0 1.25rem;
  font-size: ${typography.sizes.small};
  color: ${(props) => props.theme.mutedText};
  word-break: break-all;
`;

const SummaryDetails = styled.div`
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
  padding-top: 1.5rem;
  margin-top: 0.5rem;
  border-top: 1px solid ${(props) => props.theme.mutedText}20;
`;

const SummaryRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: ${typography.sizes.small};

  span:first-child {
    color: ${(props) => props.theme.mutedText};
    font-weight: 600;
  }
`;

const FormCard = styled(Card).attrs({ $isColumn: true, $padding: '2.75rem 2.5rem' })`
  gap: 2.5rem;
  justify-content: space-between;
`;

const SectionHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 1.5rem;

  h3 {
    font-size: ${typography.sizes.small};
    font-weight: ${typography.weights.black};
    color: ${(props) => props.theme.accent};
    text-transform: uppercase;
    letter-spacing: 0.08em;
    margin: 0;
  }
`;

const FormGrid = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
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

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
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

function getInitials(name: string) {
  if (!name) return '?';
  const parts = name.trim().split(' ');
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function EditUserPage() {
  const { t } = useTranslation();
  const { user } = usePage().props as unknown as { user: EditableUser };

  const { data, setData, put, processing, errors } = useForm<{
    name: string;
    email: string;
    role: EditableUser['role'];
    status: EditableUser['status'];
    photo: File | null;
    remove_photo: boolean;
  }>({
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    photo: null,
    remove_photo: false,
  });

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [photoRemoved, setPhotoRemoved] = useState(false);

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setData((prev) => ({ ...prev, photo: file, remove_photo: false }));
      setPreviewUrl(URL.createObjectURL(file));
      setPhotoRemoved(false);
    }
  };

  const handleRemovePhoto = () => {
    setPreviewUrl(null);
    setPhotoRemoved(true);
    setData((prev) => ({ ...prev, photo: null, remove_photo: true }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    put(`/admin/users/${user.id}`, { preserveScroll: true });
  };

  const hasPhoto = !photoRemoved && !!(previewUrl || user.profilePhotoUrl);

  return (
    <PageContainer>
      <AppSidebar />

      <MainContent $gap="1.5rem" $overflowY="auto">
        <ContentArea>
          <div>
            <BackLink href="/admin/admin_dashboard">
              <ArrowLeft size={16} strokeWidth={3} />
              {t('admin.backToAccounts')}
            </BackLink>
            <PageTitle>{t('admin.editTitle')}</PageTitle>
            <MutedText>{t('admin.editSubtitle')}</MutedText>
          </div>

          <LayoutGrid>
            <SummaryCard>
              <AvatarWrap>
                <Avatar>
                  {hasPhoto ? (
                    <img src={previewUrl ?? user.profilePhotoUrl ?? ''} alt={data.name} />
                  ) : (
                    getInitials(data.name)
                  )}
                </Avatar>
                <CameraButton htmlFor="user-photo-upload">
                  <Camera size={18} />
                  <input
                    id="user-photo-upload"
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={handlePhotoChange}
                  />
                </CameraButton>
              </AvatarWrap>

              {hasPhoto && (
                <RemovePhotoButton type="button" onClick={handleRemovePhoto}>
                  {t('common.removePhoto')}
                </RemovePhotoButton>
              )}
              {errors.photo && <FieldError>{errors.photo}</FieldError>}

              <SummaryName>{data.name || t('admin.unnamedUser')}</SummaryName>
              <SummaryEmail>{data.email}</SummaryEmail>
              <StatusBadge $inline $tone={data.status}>
                {data.status === 'active' ? t('admin.status.active') : t('admin.status.inactive')}
              </StatusBadge>

              <SummaryDetails>
                <SummaryRow>
                  <span>{t('admin.role')}</span>
                  <span>{t(roleLabelKey(data.role))}</span>
                </SummaryRow>
                <SummaryRow>
                  <span>{t('admin.accountCreated')}</span>
                  <span>{user.createdAt ?? '—'}</span>
                </SummaryRow>
              </SummaryDetails>
            </SummaryCard>

            <FormCard as="form" onSubmit={handleSubmit}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2.5rem' }}>
                <div>
                  <SectionHeader>
                    <UserIcon size={18} strokeWidth={3} color="#4a6741" />
                    <h3>{t('admin.personalInformation')}</h3>
                  </SectionHeader>
                  <FormGrid>
                    <FieldGroup>
                      <FormLabel>{t('admin.fullName')}</FormLabel>
                      <FieldWrapper>
                        <UserIcon size={18} />
                        <Input
                          value={data.name}
                          onChange={(e) => setData('name', e.target.value)}
                          placeholder={t('admin.fullNamePlaceholder')}
                        />
                      </FieldWrapper>
                      {errors.name && <FieldError>{errors.name}</FieldError>}
                    </FieldGroup>

                    <FieldGroup>
                      <FormLabel>{t('admin.emailLabel')}</FormLabel>
                      <FieldWrapper>
                        <Mail size={18} />
                        <Input
                          type="email"
                          value={data.email}
                          disabled
                          placeholder="email@example.com"
                        />
                      </FieldWrapper>
                      {errors.email && <FieldError>{errors.email}</FieldError>}
                    </FieldGroup>
                  </FormGrid>
                </div>

                <div>
                  <SectionHeader>
                    <ShieldCheck size={18} strokeWidth={3} color="#4a6741" />
                    <h3>{t('admin.accountAccess')}</h3>
                  </SectionHeader>
                  <FormGrid>
                    <FieldGroup>
                      <FormLabel>{t('admin.role')}</FormLabel>
                      <FieldWrapper>
                        <Shield size={18} />
                        <Select
                          value={data.role}
                          onChange={(e) => setData('role', e.target.value as EditableUser['role'])}
                        >
                          <option value="junior_botanist">{t('profile.juniorBotanist')}</option>
                          <option value="senior_botanist">{t('profile.seniorBotanist')}</option>
                          <option value="admin">{t('profile.admin')}</option>
                        </Select>
                      </FieldWrapper>
                      {errors.role && <FieldError>{errors.role}</FieldError>}
                    </FieldGroup>

                    <FieldGroup>
                      <FormLabel>{t('admin.statusLabel')}</FormLabel>
                      <FieldWrapper>
                        <Shield size={18} />
                        <Select
                          value={data.status}
                          onChange={(e) => setData('status', e.target.value as EditableUser['status'])}
                        >
                          <option value="active">{t('admin.activate')}</option>
                          <option value="inactive">{t('admin.deactivate')}</option>
                        </Select>
                      </FieldWrapper>
                      {errors.status && <FieldError>{errors.status}</FieldError>}
                    </FieldGroup>
                  </FormGrid>
                </div>
              </div>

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
                  <Save size={18} />
                  {processing ? t('common.saving') : t('common.saveChanges')}
                </PrimaryButton>
              </Actions>
            </FormCard>
          </LayoutGrid>
        </ContentArea>

        <AppFooter />
      </MainContent>
    </PageContainer>
  );
}
