import { UploadCloud } from 'lucide-react';
import styled from 'styled-components';

const Badge = styled.div<{ $small?: boolean }>`
    width: ${(props) => (props.$small ? '3rem' : '4.5rem')};
    height: ${(props) => (props.$small ? '3rem' : '4.5rem')};
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: ${(props) => props.theme.accent}1a;
    color: ${(props) => props.theme.accent};
`;

type UploadIconBadgeProps = {
    size?: 'default' | 'small';
};

export function UploadIconBadge({ size = 'default' }: UploadIconBadgeProps) {
    const small = size === 'small';
    return (
        <Badge $small={small}>
            <UploadCloud size={small ? 22 : 32} />
        </Badge>
    );
}
