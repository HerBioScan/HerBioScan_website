import { DefaultTheme } from 'styled-components';

export const lightTheme: DefaultTheme = {
  background: '#f3f4f6',
  sidebar: '#f2ede4',
  sidebarAdmin: '#e5e7eb',
  cardBg: '#ffffff',
  text: '#1f2937',        
  mutedText: '#64748b',
  accent: '#365533',      
  secondaryGreen: '#4f6847', 
  brandText: '#365533',
  navHover: '#ffffff90',
};

// Previous dark theme: Tailwind slate, blue-tinted. Replaced with a matte
// black + green palette below — kept here in case we need to roll back.
// export const darkTheme: DefaultTheme = {
//   background: '#111827',
//   sidebar: '#1f2937',
//   sidebarAdmin: '#374151',
//   cardBg: '#1f2937',
//   text: '#f8fafc',
//   mutedText: '#cbd5e1',
//   accent: '#a7c797',
//   secondaryGreen: '#b7d1a9',
//   brandText: '#a7c797',
//   navHover: '#ffffff10',
// };

export const darkTheme: DefaultTheme = {
  background: '#0b0d0a',
  sidebar: '#14160f',
  sidebarAdmin: '#1b1e16',
  cardBg: '#14160f',
  text: '#eef1ea',
  mutedText: '#9aa394',
  accent: '#a7c797',
  secondaryGreen: '#b7d1a9',
  brandText: '#a7c797',
  navHover: '#ffffff10',
};
