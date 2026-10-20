import { UploadCloud } from 'lucide-react';
import styled from 'styled-components';

const Badge = styled.div`
    width: 4.5rem;
    height: 4.5rem;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: ${(props) => props.theme.accent}1a;
    color: ${(props) => props.theme.accent};
`;

export function UploadIconBadge() {
    return (
        <Badge>
            <UploadCloud size={32} />
        </Badge>
    );
}
