import React, { useEffect, useState } from "react";
import styled from "styled-components";
import { Link, usePage, router } from '@inertiajs/react';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { LanguageSwitcher } from '@/components/language-switcher';
import { useTranslation } from '@/lib/i18n';
import { roleLabelKey } from '@/lib/roles';
import {
  UserPlus,
  Search,
  ShieldCheck,
  UserCog,
  Trash2,
  Mail ,
  X,
  Check
} from 'lucide-react';
import {
  InlineClearButton,
  MainContent,
  MutedText,
  PageContainer,
  PageTitle,
  PrimaryButton,
  StatusBadge,
    typography,
} from '@/styles/shared';

const HeaderRow = styled.header`
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1.5rem;
`;

const HeaderActions = styled.div`
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.75rem;
`;

const StatsGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 1.5rem;
`;

const StatCard = styled.div`
  background: ${props => props.theme.cardBg};
  padding: 1.5rem;
  border-radius: 1rem;
  border: 1px solid rgba(0,0,0,0.05);
  display: flex;
  flex-direction: column;
  
  span { font-size: ${typography.sizes.small}; color: #64748b; font-weight: 600; }
  h4 { font-size: ${typography.sizes.large}; margin: 0.5rem 0 0 0; color: ${props => props.theme.accent}; }
`;

const TableContainer = styled.div`
  background: ${props => props.theme.cardBg};
  border-radius: 1.25rem;
  border: 1px solid rgba(0,0,0,0.05);
  overflow: hidden;
`;

const Toolbar = styled.div`
  padding: 1.5rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid ${props => props.theme.background};

  .search-box {
    display: flex;
    align-items: center;
    background: ${props => props.theme.background};
    padding: 0.5rem 1rem;
    border-radius: 0.75rem;
    gap: 0.5rem;

    svg { color: ${props => props.theme.mutedText}; flex-shrink: 0; }

    input {
      border: none;
      background: transparent;
      outline: none;
      width: 250px;
      color: ${props => props.theme.text};

      &::placeholder { color: ${props => props.theme.mutedText}; }
    }
  }
`;

const UserTable = styled.table`
  width: 100%;
  border-collapse: collapse;
  text-align: left;

  th {
    padding: 1rem 1.5rem;
    background: ${props => props.theme.cardBg};
    font-size: ${typography.sizes.small};
    text-transform: uppercase;
    color: ${props => props.theme.mutedText};
    letter-spacing: 0.05em;
  }

  td {
    padding: 1rem 1.5rem;
    border-bottom: 1px solid ${props => props.theme.background};
    font-size: ${typography.sizes.small};
  }

  tbody tr:hover { background-color: ${props => props.theme.background}; }
`;

const ActionBtn = styled.button`
  background: transparent;
  border: none;
  cursor: pointer;
  color: #64748b;
  &:hover { color: ${props => props.theme.accent}; }
`;

const ActionLink = styled(Link)`
  background: transparent;
  border: none;
  cursor: pointer;
  color: #64748b;
  display: inline-flex;
  align-items: center;
  text-decoration: none;
  &:hover { color: ${props => props.theme.accent}; }
`;

const UserName = styled.div`
  font-weight: 600;
`;

const UserEmail = styled.div`
  font-size: ${typography.sizes.small};
  color: ${props => props.theme.mutedText};
`;

const ModalOverlay = styled.div`
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.4);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
`;

const ModalContent = styled.div`
  background: ${props => props.theme.cardBg || '#ffffff'};
  padding: 1.75rem;
  border-radius: 1.25rem;
  width: 100%;
  max-width: 480px;
  box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04);

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 1rem;

    h3 {
      margin: 0;
      font-size: ${typography.sizes.medium};
    }
  }

  textarea {
    width: 100%;
    height: 120px;
    padding: 0.75rem;
    border-radius: 0.75rem;
    border: 1px solid rgba(0,0,0,0.1);
    background: ${props => props.theme.background};
    margin: 1rem 0;
    resize: vertical;
    font-family: inherit;
    font-size: ${typography.sizes.small};
    outline: none;

    &:focus {
      border-color: ${props => props.theme.accent};
    }
  }
`;

const ModalFooter = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
`;

const SecondaryButton = styled.button`
  background: transparent;
  border: 1px solid rgba(0, 0, 0, 0.15);
  padding: 0.6rem 1.2rem;
  border-radius: 0.75rem;
  font-weight: 600;
  font-size: ${typography.sizes.small};
  cursor: pointer;
  color: #64748b;
  &:hover { background: rgba(0, 0, 0, 0.03); }
`;

// Red confirm button for destructive actions (delete account pop-up).
const DangerButton = styled.button`
  background: #dc2626;
  border: 1px solid #dc2626;
  padding: 0.6rem 1.2rem;
  border-radius: 0.75rem;
  font-weight: 600;
  font-size: ${typography.sizes.small};
  cursor: pointer;
  color: #ffffff;
  &:hover:not(:disabled) { background: #b91c1c; border-color: #b91c1c; }
  &:disabled { opacity: 0.6; cursor: not-allowed; }
`;

// Body of the delete-account pop-up: warning icon, title and message, centred.
const ConfirmBody = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 0.75rem;
  margin-bottom: 1.5rem;

  .icon-circle {
    width: 3.5rem;
    height: 3.5rem;
    border-radius: 50%;
    background: #fee2e2;
    color: #dc2626;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  h3 {
    margin: 0;
    font-size: ${typography.sizes.medium};
    color: ${props => props.theme.text};
  }

  p {
    margin: 0;
    line-height: 1.5;
    word-break: break-word;
  }
`;

export default function AdminDashboard() {
  const { t } = useTranslation();
  const { totalUsers, activeSessions, pendingCount, users } = usePage().props as any;
  const [search, setSearch] = useState('');
  const [reviewingId, setReviewingId] = useState<number | null>(null);

  // Pending self-registrations: approving emails a set-password link, declining deletes the request.
  const approveRequest = (id: number) => {
    setReviewingId(id);
    router.post(`/admin/users/${id}/approve`, {}, {
      preserveScroll: true,
      onFinish: () => setReviewingId(null),
    });
  };

  const declineRequest = (id: number, email: string) => {
    if (!confirm(t('admin.confirmDecline', { email }))) return;
    setReviewingId(id);
    router.delete(`/admin/users/${id}/decline`, {
      preserveScroll: true,
      onFinish: () => setReviewingId(null),
    });
  };

  const { auth } = usePage().props as any;
  // Delete goes through an in-app confirm pop-up (deleteTarget) instead of the browser's confirm().
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; email: string } | null>(null);
  const deleting = deleteTarget !== null && reviewingId === deleteTarget.id;

  const confirmDelete = () => {
    if (!deleteTarget) return;
    const { id } = deleteTarget;
    setReviewingId(id);
    router.delete(`/admin/users/${id}`, {
      preserveScroll: true,
      onFinish: () => {
        setReviewingId(null);
        setDeleteTarget(null);
      },
    });
  };

  // Esc closes the pop-up (unless a delete is already running).
  useEffect(() => {
    if (!deleteTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) setDeleteTarget(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteTarget, deleting]);

  const [selectedUser, setSelectedUser] = useState<{ id: number; name: string; email: string } | null>(null);
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);

  const filteredUsers = users.filter((user: { name: string; email: string }) =>
      user.name.toLowerCase().includes(search.toLowerCase()) ||
      user.email.toLowerCase().includes(search.toLowerCase())
  );

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser || !message.trim()) return;

    setIsSending(true);

    router.post('/admin/users/message', {
      user_id: selectedUser.id,
      message: message,
    }, {
      onSuccess: () => {
        setSelectedUser(null);
        setMessage('');
        alert(t('admin.messageSent', { name: selectedUser.name }));
      },
      onFinish: () => setIsSending(false),
    });
  };

  return (
    <PageContainer>
      <AppSidebar />
      
      <MainContent $gap="2rem" $overflowY="auto">
        <HeaderRow>
          <div>
            <PageTitle>{t('admin.title')}</PageTitle>
            <MutedText>{t('admin.subtitle')}</MutedText>
          </div>
          <HeaderActions>
            <LanguageSwitcher />
            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <Link href="/admin/users/create" style={{ textDecoration: 'none' }}>
                <PrimaryButton style={{ padding: '0.6rem 1.2rem', borderRadius: '0.75rem', display: 'flex',
                  alignItems: 'center', gap: '0.5rem', whiteSpace: 'nowrap' }}>
                  <UserPlus size={18} style={{ flexShrink: 0 }} /> {t('admin.addNewUser')}
                </PrimaryButton>
              </Link>
            </div>
          </HeaderActions>
        </HeaderRow>

        <StatsGrid>
          <StatCard>
            <span>{t('admin.totalUsers')}</span>
            <h4>{totalUsers}</h4>
          </StatCard>
          <StatCard>
            <span>{t('admin.activeSessions')}</span>
            <h4>{activeSessions}</h4>
          </StatCard>
          <StatCard>
            <span>{t('admin.pendingRequests')}</span>
            <h4>{pendingCount}</h4>
          </StatCard>
        </StatsGrid>

        <TableContainer>
          <Toolbar>
            <div className="search-box">
              <Search size={18} />
              <input
                type="text"
                placeholder={t('admin.searchPlaceholder')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <InlineClearButton
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label={t('admin.clearSearch')}
                >
                  <X size={14} />
                </InlineClearButton>
              )}
            </div>
            <div style={{ display: 'flex', gap: '1rem' }}>
              <ActionBtn><ShieldCheck size={20} /></ActionBtn>
            </div>
          </Toolbar>

          <UserTable>
            <thead>
              <tr>
                <th>{t('admin.table.userInfo')}</th>
                <th>{t('admin.table.role')}</th>
                <th>{t('admin.table.status')}</th>
                <th>{t('admin.table.accountCreated')}</th>
                <th>{t('admin.table.action')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: '2rem' }}>
                    {t('admin.noUsers')}
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user: { id: number; name: string; email: string; role: 'admin' | 'junior_botanist' | 'senior_botanist'; status: 'active' | 'inactive' | 'pending'; createdAt: string }) => (
                  <tr key={user.id}>
                    <td>
                      <UserName>{user.name}</UserName>
                      <UserEmail>{user.email}</UserEmail>
                    </td>
                    <td>{t(roleLabelKey(user.role))}</td>
                    <td>
                      <StatusBadge $inline $tone={user.status === 'pending' ? 'warning' : user.status}>
                        {t(`admin.status.${user.status}`)}
                      </StatusBadge>
                    </td>
                    <td>{user.createdAt}</td>
                    <td>
                      {user.status === 'pending' ? (
                        <div style={{ display: 'flex', gap: '0.8rem' }}>
                          <ActionBtn
                            title={t('admin.actions.approve')}
                            disabled={reviewingId === user.id}
                            onClick={() => approveRequest(user.id)}
                            style={{ color: '#16a34a' }}
                          >
                            <Check size={16} />
                          </ActionBtn>
                          <ActionBtn
                            title={t('admin.actions.decline')}
                            disabled={reviewingId === user.id}
                            onClick={() => declineRequest(user.id, user.email)}
                            style={{ color: '#dc2626' }}
                          >
                            <X size={16} />
                          </ActionBtn>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', gap: '0.8rem' }}>
                          {/*<ActionBtn title={t('admin.actions.message')} onClick={() => setSelectedUser(user)}>
                            <Mail size={16} />
                          </ActionBtn>*/}
                          <ActionLink title={t('admin.actions.edit')} href={`/admin/users/${user.id}/edit`}>
                            <UserCog size={16} />
                          </ActionLink>
                          {user.id !== auth?.user?.user_id && (
                            <ActionBtn
                              title={t('admin.actions.delete')}
                              disabled={reviewingId === user.id}
                              onClick={() => setDeleteTarget({ id: user.id, email: user.email })}
                              style={{ color: '#dc2626' }}
                            >
                              <Trash2 size={16} />
                            </ActionBtn>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </UserTable>
        </TableContainer>
        <AppFooter />
      </MainContent>

      {selectedUser && (
        <ModalOverlay onClick={() => setSelectedUser(null)}>
          <ModalContent onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{t('admin.sendMessage')}</h3>
              <ActionBtn onClick={() => setSelectedUser(null)}>
                <X size={18} />
              </ActionBtn>
            </div>
            
            <MutedText>{t('admin.recipient')} <strong>{selectedUser.name}</strong> ({selectedUser.email})</MutedText>

            <form onSubmit={handleSendMessage}>
              <textarea
                placeholder={t('admin.messagePlaceholder')}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                required
              />
              <ModalFooter>
                <SecondaryButton type="button" onClick={() => setSelectedUser(null)}>
                  {t('common.cancel')}
                </SecondaryButton>
                <PrimaryButton 
                  type="submit" 
                  disabled={isSending}
                  style={{ padding: '0.6rem 1.2rem', borderRadius: '0.75rem' }}
                >
                  {isSending ? t('admin.sending') : t('admin.sendMessage')}
                </PrimaryButton>
              </ModalFooter>
            </form>
          </ModalContent>
        </ModalOverlay>
      )}

      {deleteTarget && (
        <ModalOverlay onClick={() => !deleting && setDeleteTarget(null)}>
          <ModalContent
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-account-title"
            onClick={(e) => e.stopPropagation()}
          >
            <ConfirmBody>
              <div className="icon-circle">
                <Trash2 size={24} />
              </div>
              <h3 id="delete-account-title">{t('admin.deleteTitle')}</h3>
              <MutedText as="p">{t('admin.confirmDelete', { email: deleteTarget.email })}</MutedText>
            </ConfirmBody>
            <ModalFooter>
              <SecondaryButton type="button" disabled={deleting} onClick={() => setDeleteTarget(null)}>
                {t('common.cancel')}
              </SecondaryButton>
              <DangerButton type="button" disabled={deleting} onClick={confirmDelete} autoFocus>
                {deleting ? '…' : t('admin.actions.delete')}
              </DangerButton>
            </ModalFooter>
          </ModalContent>
        </ModalOverlay>
      )}
    </PageContainer>
  );
}
