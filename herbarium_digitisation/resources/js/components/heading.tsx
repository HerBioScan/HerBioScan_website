import styled from 'styled-components';
import { typography } from '@/styles/shared';

const Header = styled.header<{ $variant: 'default' | 'small' }>`
    margin-bottom: ${(p) => (p.$variant === 'small' ? '0' : '2rem')};
`;

const Title = styled.h2<{ $variant: 'default' | 'small' }>`
    color: ${(p) => p.theme.text};
    font-size: ${(p) =>
        p.$variant === 'small'
            ? typography.sizes.medium
            : typography.sizes.sectionTitle};
    font-weight: ${(p) =>
        p.$variant === 'small'
            ? typography.weights.medium
            : typography.weights.semibold};
    margin: 0 0 ${(p) => (p.$variant === 'small' ? '0.125rem' : '0')};
`;

const Description = styled.p`
    color: ${(p) => p.theme.mutedText};
    font-size: ${typography.sizes.small};
    margin: 0.125rem 0 0;
`;

export default function Heading({
    title,
    description,
    variant = 'default',
}: {
    title: string;
    description?: string;
    variant?: 'default' | 'small';
}) {
    return (
        <Header $variant={variant}>
            <Title $variant={variant}>{title}</Title>
            {description && <Description>{description}</Description>}
        </Header>
    );
}
