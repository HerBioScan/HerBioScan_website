import React, { useState, useRef } from "react";
import styled, { useTheme } from "styled-components";
import { AppSidebar } from '@/components/app-sidebar';
import { 
  UserPlus, 
  Search, 
  MoreVertical, 
  ShieldCheck, 
  UserCog, 
  Trash2, 
  Mail 
} from 'lucide-react';

const PageContainer = styled.div`
  display: flex;
  background: ${props => props.theme.background};
  min-height: 100vh;
  width: 100%;
`;

const MainContent = styled.main`
  margin-left: 16rem; 
  flex: 1;
  padding: 2.5rem;
  display: flex;
  flex-direction: column;
  gap: 2rem;
  height: 100vh;
  overflow-y: auto;
  box-sizing: border-box;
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
  
  span { font-size: 0.85rem; color: #6b7280; font-weight: 600; }
  h4 { font-size: 1.5rem; margin: 0.5rem 0 0 0; color: ${props => props.theme.accent}; }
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
    font-size: 0.75rem;
    text-transform: uppercase;
    color: #6b7280;
    letter-spacing: 0.05em;
  }

  td {
    padding: 1rem 1.5rem;
    border-bottom: 1px solid #f3f4f6;
    font-size: 0.9rem;
  }

  tr:hover { background-color: #fcfcfc; }
`;

const StatusBadge = styled.span<{ active: boolean }>`
  padding: 0.25rem 0.75rem;
  border-radius: 1rem;
  font-size: 0.75rem;
  font-weight: 600;
  background: ${props => props.active ? '#dcfce7' : '#fee2e2'};
  color: ${props => props.active ? '#15803d' : '#991b1b'};
`;

const ActionBtn = styled.button`
  background: transparent;
  border: none;
  cursor: pointer;
  color: #9ca3af;
  &:hover { color: ${props => props.theme.accent}; }
`;

const PrimaryButton = styled.button`
  background: ${props => props.theme.secondaryGreen || '#10b981'};
  color: white;
  padding: 0.6rem 1.2rem;
  border-radius: 0.75rem;
  border: none;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-weight: 600;
  cursor: pointer;
  &:hover { opacity: 0.9; }
`;

export default function AdminDashboard() {
  const theme = useTheme() as any;

  // Mock Data for User Management
  const [users] = useState([
    { id: 1, name: "Dr. Ahmad Salim", email: "ahmad@fds.gov.my", role: "Admin", status: "Active" },
    { id: 2, name: "Sarah Connor", email: "sarah@swinburne.edu", role: "Researcher", status: "Active" },
    { id: 3, name: "John Doe", email: "john@neuon.ai", role: "Editor", status: "Inactive" },
  ]);

  return (
    <PageContainer>
      <AppSidebar />
      
      <MainContent>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.8rem', fontWeight: 800 }}>Account Management</h2>
            <p style={{ color: '#6b7280', margin: '0.5rem 0 0 0' }}>Manage system users and their access levels.</p>
          </div>
          <PrimaryButton>
            <UserPlus size={18} /> Add New User
          </PrimaryButton>
        </header>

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
              <Search size={18} color="#9ca3af" />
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
                    <div style={{ fontWeight: 600 }}>{user.name}</div>
                    <div style={{ fontSize: '0.8rem', color: '#6b7280' }}>{user.email}</div>
                  </td>
                  <td>{user.role}</td>
                  <td>
                    <StatusBadge active={user.status === "Active"}>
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
      </MainContent>
    </PageContainer>
  );
}