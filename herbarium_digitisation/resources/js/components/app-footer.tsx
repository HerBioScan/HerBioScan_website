import styled from 'styled-components';
import { typography } from '@/styles/shared';

const FooterBar = styled.footer`
    width: 100%;
    margin-top: auto;
    padding: 1rem 0 0;
    border-top: 1px solid ${(props) => props.theme.mutedText}20;
    background: transparent;
    text-align: center;
    font-size: ${typography.sizes.small};
    font-weight: 600;
    color: ${(props) => props.theme.mutedText};
    letter-spacing: 0.04em;
    flex-shrink: 0;
    box-sizing: border-box;
`;

type AppFooterProps = {
    className?: string;
};

export function AppFooter({ className }: AppFooterProps) {
    return (
        <FooterBar className={className}>
            &copy; {new Date().getFullYear()} HerbaScan. All rights reserved.
        </FooterBar>
    );
}
