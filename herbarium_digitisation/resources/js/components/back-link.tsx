import { Link } from '@inertiajs/react';
import { ArrowLeft } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import styled from 'styled-components';
import { markScrollRestore } from '@/lib/scrollRestore';
import { typography } from '@/styles/shared';

const StyledBackLink = styled(Link)`
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    color: ${(p) => p.theme.accent};
    text-decoration: none;
    font-weight: ${typography.weights.extrabold};
    font-size: ${typography.sizes.small};
    text-transform: uppercase;
    letter-spacing: ${typography.letterSpacing.label};
    transition: color 0.2s;

    &:hover {
        color: ${(p) => p.theme.text};
    }
`;

/**
 * The one back link used across the site. Always read "Back to {page}" (see
 * `common.backTo`), naming the page it goes to, using the same names as the
 * sidebar / page titles.
 */
export function BackLink({
    href,
    children,
    style,
}: {
    href: string;
    children: ReactNode;
    style?: CSSProperties;
}) {
    return (
        <StyledBackLink href={href} style={style} onClick={() => markScrollRestore(href)}>
            <ArrowLeft size={16} strokeWidth={3} />
            {children}
        </StyledBackLink>
    );
}
