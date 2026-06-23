import { AppContent } from '@/components/app-content';
import { AppFooter } from '@/components/app-footer';
import { AppShell } from '@/components/app-shell';
import { AppSidebar } from '@/components/app-sidebar';
import { AppSidebarHeader } from '@/components/app-sidebar-header';
import type { AppLayoutProps } from '@/types';
import styled from 'styled-components';

// 1. Let the shell fill the natural screen space
const StyledAppShell = styled(AppShell)`
  display: flex !important;
  flex-direction: row !important;
  min-height: 100vh;
  width: 100%; /* Change 100vw to 100% */
  position: relative;
`;

// 2. This wrapper isolates the content space perfectly
const ContentGridContainer = styled.div`
  /* Take up EXACTLY the remaining percentage space of the window */
  flex: 1; 
  display: flex;
  flex-direction: column;
  
  /* CRITICAL: Force flex-item calculation logic */
  min-width: 0; 
  width: 100%;
  
  min-height: 100vh;
  height: auto !important;
  background: ${props => props.theme.background};
`;

const StyledAppContent = styled(AppContent)`
  margin-left: 0 !important; 
  padding-left: 0 !important;
  width: 100% !important;
  flex: 1;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  padding-bottom: 4rem !important;
`;

export default function AppSidebarLayout({
    children,
    breadcrumbs = [],
}: AppLayoutProps) {
    return (
        <StyledAppShell variant="sidebar">
            <AppSidebar />
            
            <ContentGridContainer>
                {/* Removed overflow-x-hidden utility class to let child components behave natively */}
                <StyledAppContent variant="sidebar">
                    <AppSidebarHeader breadcrumbs={breadcrumbs} />
                    {children}
                    <AppFooter />
                </StyledAppContent>
            </ContentGridContainer>
        </StyledAppShell>
    );
}
// import { AppContent } from '@/components/app-content';
// import { AppShell } from '@/components/app-shell';
// import { AppSidebar } from '@/components/app-sidebar';
// import { AppSidebarHeader } from '@/components/app-sidebar-header';
// import type { AppLayoutProps } from '@/types';

// export default function AppSidebarLayout({
//     children,
//     breadcrumbs = [],
// }: AppLayoutProps) {
//     return (
//         <AppShell variant="sidebar">
//             <AppSidebar />
//             <AppContent variant="sidebar" className="overflow-x-hidden">
//                 <AppSidebarHeader breadcrumbs={breadcrumbs} />
//                 {children}
//             </AppContent>
//         </AppShell>
//     );
// }
