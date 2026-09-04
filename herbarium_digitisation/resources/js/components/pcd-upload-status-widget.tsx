import { Link } from '@inertiajs/react';
import { useSyncExternalStore } from 'react';
import styled from 'styled-components';
import { getPcdUploadSnapshot, subscribePcdUpload } from '@/lib/pcdUploadManager';

// Rendered once at the app root (see app.tsx), which Inertia never unmounts
// across page navigations — so this stays visible (and the upload it's
// reporting on keeps running) no matter which page the user browses to.

const Bar = styled(Link)`
    position: fixed;
    bottom: 1.25rem;
    right: 1.25rem;
    z-index: 1000;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem 1.1rem;
    border-radius: 0.9rem;
    background: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    border: 1px solid ${(p) => p.theme.mutedText}30;
    box-shadow: 0 10px 25px -8px rgba(0, 0, 0, 0.3);
    text-decoration: none;
    font-size: 0.85rem;
    font-weight: 700;

    &:hover {
        border-color: ${(p) => p.theme.accent};
    }
`;

const Track = styled.div`
    width: 6rem;
    height: 0.4rem;
    border-radius: 999px;
    background: ${(p) => p.theme.mutedText}30;
    overflow: hidden;
`;

const Fill = styled.div<{ $percent: number }>`
    height: 100%;
    width: ${(p) => p.$percent}%;
    background: ${(p) => p.theme.accent};
    transition: width 0.2s ease-out;
`;

export function PcdUploadStatusWidget() {
    const snapshot = useSyncExternalStore(subscribePcdUpload, getPcdUploadSnapshot);

    if (!snapshot.isUploading) return null;

    return (
        <Bar href="/manual-annotation">
            Uploading images: {snapshot.completed}/{snapshot.total}
            <Track>
                <Fill $percent={(snapshot.completed / snapshot.total) * 100} />
            </Track>
        </Bar>
    );
}
