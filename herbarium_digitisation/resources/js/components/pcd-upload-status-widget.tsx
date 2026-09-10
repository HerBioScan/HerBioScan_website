import { Link } from '@inertiajs/react';
import { X } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import styled from 'styled-components';
import { getPcdUploadSnapshot, subscribePcdUpload } from '@/lib/pcdUploadManager';

// Rendered once at the app root (see app.tsx), which Inertia never unmounts
// across page navigations — so this stays visible (and the upload it's
// reporting on keeps running) no matter which page the user browses to.

const Wrapper = styled.div`
    position: fixed;
    bottom: 1.25rem;
    right: 1.25rem;
    z-index: 1000;
    display: flex;
    align-items: center;
    gap: 0.4rem;
`;

const Bar = styled(Link)`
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

const CloseBtn = styled.button`
    display: flex;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    height: 1.75rem;
    padding: 0;
    border-radius: 0.6rem;
    background: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.mutedText};
    border: 1px solid ${(p) => p.theme.mutedText}30;
    box-shadow: 0 10px 25px -8px rgba(0, 0, 0, 0.3);
    cursor: pointer;

    &:hover {
        border-color: ${(p) => p.theme.accent};
        color: ${(p) => p.theme.text};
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
    const [dismissed, setDismissed] = useState(false);
    const wasUploadingRef = useRef(snapshot.isUploading);

    // Dismissing only hides this widget — the upload itself runs independently
    // in pcdUploadManager and keeps going regardless. Reset the dismissal when
    // a new batch starts (subscribing directly to the upload manager, rather
    // than deriving from a store value in a useEffect) so it isn't dismissed
    // forever for future uploads.
    useEffect(() => {
        return subscribePcdUpload(() => {
            const latest = getPcdUploadSnapshot();
            if (latest.isUploading && !wasUploadingRef.current) {
                setDismissed(false);
            }
            wasUploadingRef.current = latest.isUploading;
        });
    }, []);

    if (!snapshot.isUploading || dismissed) return null;

    return (
        <Wrapper>
            <Bar href="/manual-annotation">
                Uploading images: {snapshot.completed}/{snapshot.total}
                <Track>
                    <Fill $percent={(snapshot.completed / snapshot.total) * 100} />
                </Track>
            </Bar>
            <CloseBtn
                type="button"
                onClick={() => setDismissed(true)}
                aria-label="Dismiss upload progress"
            >
                <X size={14} />
            </CloseBtn>
        </Wrapper>
    );
}
