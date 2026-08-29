import 'styled-components';

declare module 'styled-components' {
  export interface DefaultTheme {
    background: string;
    sidebar: string;
    sidebarAdmin: string;
    cardBg: string;
    text: string;
    mutedText: string;  
    accent: string;
    secondaryGreen: string; 
    brandText: string;
    navHover: string;
  }
}