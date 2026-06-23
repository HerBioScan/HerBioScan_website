import React, { useState } from "react";
import styled from "styled-components";
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { 
  UserPlus, 
  Search, 
  ShieldCheck, 
  UserCog, 
  Trash2, 
  Mail 
} from 'lucide-react';
import {
  MainContent as SharedMainContent,
  MutedText,
  PageContainer,
  PageTitle,
  PrimaryButton,
  StatusBadge,
    typography,
} from '@/styles/shared';

const MainContent = styled(SharedMainContent)`
  margin-left: 16rem; 
  height: 100vh;
`;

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

const UserName = styled.div`
  font-weight: 600;
`;

const UserEmail = styled.div`
  font-size: ${typography.sizes.small};
  color: ${props => props.theme.mutedText};
`;

export default function AdminDashboard() {
  // Mock Data for User Management
  const [users] = useState([
    { id: 1, name: "Dr. Ahmad Salim", email: "ahmad@fds.gov.my", role: "Admin", status: "Active" },
    { id: 2, name: "Sarah Connor", email: "sarah@swinburne.edu", role: "Researcher", status: "Active" },
    { id: 3, name: "John Doe", email: "john@neuon.ai", role: "Editor", status: "Inactive" },
  ]);

  return (
    <PageContainer>
      <AppSidebar />
      
      <MainContent $gap="2rem" $overflowY="auto">
        <HeaderRow>
          <div>
            <PageTitle>Account Management</PageTitle>
            <MutedText>Manage system users and their access levels.</MutedText>
          </div>
          <PrimaryButton style={{ padding: '0.6rem 1.2rem', borderRadius: '0.75rem' }}>
            <UserPlus size={18} /> Add New User
          </PrimaryButton>
        </HeaderRow>

        <StatsGrid>
          <StatCard>
            <span>Total Users</span>
            <h4>1,284</h4>
          </StatCard>
          <StatCard>
            <span>Active Sessions</span>
            <h4>42</h4>
          </StatCard>
          <StatCard>
            <span>Pending Requests</span>
            <h4>7</h4>
          </StatCard>
        </StatsGrid>

        <TableContainer>
          <Toolbar>
            <div className="search-box">
              <Search size={18} color="#64748b" />
              <input type="text" placeholder="Search by name or email..." />
            </div>
            <div style={{ display: 'flex', gap: '1rem' }}>
              <ActionBtn><ShieldCheck size={20} /></ActionBtn>
              <ActionBtn><UserCog size={20} /></ActionBtn>
            </div>
          </Toolbar>

          <UserTable>
            <thead>
              <tr>
                <th>User Info</th>
                <th>Role</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id}>
                  <td>
                    <UserName>{user.name}</UserName>
                    <UserEmail>{user.email}</UserEmail>
                  </td>
                  <td>{user.role}</td>
                  <td>
                    <StatusBadge
                      $inline
                      $tone={user.status === "Active" ? 'active' : 'inactive'}
                    >
                      {user.status}
                    </StatusBadge>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '0.8rem' }}>
                      <ActionBtn title="Message"><Mail size={16} /></ActionBtn>
                      <ActionBtn title="Edit"><UserCog size={16} /></ActionBtn>
                      <ActionBtn title="Delete"><Trash2 size={16} /></ActionBtn>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </UserTable>
        </TableContainer>
        <AppFooter />
      </MainContent>
    </PageContainer>
  );
}
