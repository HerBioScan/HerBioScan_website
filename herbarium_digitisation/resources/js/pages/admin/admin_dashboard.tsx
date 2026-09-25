import React, { useState } from "react";
import styled from "styled-components";
import { Link, usePage, router } from '@inertiajs/react';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import {
  UserPlus,
  Search,
  ShieldCheck,
  UserCog,
  Trash2,
  Mail ,
  X,
  FolderInput,
  ToggleLeft,
  Cpu
} from 'lucide-react';
import {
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
  align-items: flex-end;
  gap: 1.5rem;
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
    input { border: none; background: transparent; outline: none; width: 250px; }
  }
`;

const UserTable = styled.table`
  width: 100%;
  border-collapse: collapse;
  text-align: left;

  th {
    padding: 1rem 1.5rem;
    background: #f9fafb;
    font-size: ${typography.sizes.small};
    text-transform: uppercase;
    color: #64748b;
    letter-spacing: 0.05em;
  }

  td {
    padding: 1rem 1.5rem;
    border-bottom: 1px solid #f3f4f6;
    font-size: ${typography.sizes.small};
  }

  tr:hover { background-color: #fcfcfc; }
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

export default function AdminDashboard() {
  const { totalUsers, activeSessions, users } = usePage().props as any;
  const [search, setSearch] = useState('');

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
        alert(`Message successfully sent to ${selectedUser.name}!`);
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
            <PageTitle>Account Management</PageTitle>
            <MutedText>Manage system users and their access levels.</MutedText>
          </div>
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <Link href="/admin/pipeline-settings" style={{ textDecoration: 'none' }}>
              <PrimaryButton style={{ padding: '0.6rem 1.2rem', borderRadius: '0.75rem', display: 'flex',
                alignItems: 'center', gap: '0.5rem', whiteSpace: 'nowrap', background: 'transparent',
                border: '1px solid rgba(0,0,0,0.15)', color: '#64748b' }}>
                <ToggleLeft size={18} style={{ flexShrink: 0 }} /> Pipeline Settings
              </PrimaryButton>
            </Link>
            <Link href="/admin/wfo-import" style={{ textDecoration: 'none' }}>
              <PrimaryButton style={{ padding: '0.6rem 1.2rem', borderRadius: '0.75rem', display: 'flex',
                alignItems: 'center', gap: '0.5rem', whiteSpace: 'nowrap', background: 'transparent',
                border: '1px solid rgba(0,0,0,0.15)', color: '#64748b' }}>
                <FolderInput size={18} style={{ flexShrink: 0 }} /> WFO Species Data
              </PrimaryButton>
            </Link>
            <Link href="/admin/pcd-retrain" style={{ textDecoration: 'none' }}>
              <PrimaryButton style={{ padding: '0.6rem 1.2rem', borderRadius: '0.75rem', display: 'flex',
                alignItems: 'center', gap: '0.5rem', whiteSpace: 'nowrap', background: 'transparent',
                border: '1px solid rgba(0,0,0,0.15)', color: '#64748b' }}>
                <Cpu size={18} style={{ flexShrink: 0 }} /> PCD Retraining
              </PrimaryButton>
            </Link>
            <Link href="/admin/users/create" style={{ textDecoration: 'none' }}>
              <PrimaryButton style={{ padding: '0.6rem 1.2rem', borderRadius: '0.75rem', display: 'flex',
                alignItems: 'center', gap: '0.5rem', whiteSpace: 'nowrap' }}>
                <UserPlus size={18} style={{ flexShrink: 0 }} /> Add New User
              </PrimaryButton>
            </Link>
          </div>
        </HeaderRow>

        <StatsGrid>
          <StatCard>
            <span>Total Users</span>
            <h4>{totalUsers}</h4>
          </StatCard>
          <StatCard>
            <span>Active Sessions</span>
            <h4>{activeSessions}</h4>
          </StatCard>
        </StatsGrid>

        <TableContainer>
          <Toolbar>
            <div className="search-box">
              <Search size={18} color="#64748b" />
              <input
                type="text"
                placeholder="Search by name or email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', gap: '1rem' }}>
              <ActionBtn><ShieldCheck size={20} /></ActionBtn>
            </div>
          </Toolbar>

          <UserTable>
            <thead>
              <tr>
                <th>User Info</th>
                <th>Role</th>
                <th>Status</th>
                <th>Account Created</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: '2rem' }}>
                    No users found.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user: { id: number; name: string; email: string; role: 'admin' | 'fds_staff'; status: 'active' | 'inactive'; createdAt: string }) => (
                  <tr key={user.id}>
                    <td>
                      <UserName>{user.name}</UserName>
                      <UserEmail>{user.email}</UserEmail>
                    </td>
                    <td>{user.role === 'admin' ? 'Admin' : 'FDS Staff'}</td>
                    <td>
                      <StatusBadge $inline $tone={user.status}>
                        {user.status === 'active' ? 'Active' : 'Inactive'}
                      </StatusBadge>
                    </td>
                    <td>{user.createdAt}</td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.8rem' }}>
                        <ActionBtn title="Message" onClick={() => setSelectedUser(user)}>
                          <Mail size={16} />
                        </ActionBtn>
                        <ActionLink title="Edit" href={`/admin/users/${user.id}/edit`}>
                          <UserCog size={16} />
                        </ActionLink>
                        <ActionBtn title="Delete"><Trash2 size={16} /></ActionBtn>
                      </div>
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
              <h3>Send Message</h3>
              <ActionBtn onClick={() => setSelectedUser(null)}>
                <X size={18} />
              </ActionBtn>
            </div>
            
            <MutedText>Recipient: <strong>{selectedUser.name}</strong> ({selectedUser.email})</MutedText>

            <form onSubmit={handleSendMessage}>
              <textarea
                placeholder="Write your message here..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                required
              />
              <ModalFooter>
                <SecondaryButton type="button" onClick={() => setSelectedUser(null)}>
                  Cancel
                </SecondaryButton>
                <PrimaryButton 
                  type="submit" 
                  disabled={isSending}
                  style={{ padding: '0.6rem 1.2rem', borderRadius: '0.75rem' }}
                >
                  {isSending ? 'Sending...' : 'Send Message'}
                </PrimaryButton>
              </ModalFooter>
            </form>
          </ModalContent>
        </ModalOverlay>
      )}
    </PageContainer>
  );
}
