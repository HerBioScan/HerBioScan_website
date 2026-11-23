import { router } from '@inertiajs/react';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { useTranslation } from '@/lib/i18n';

const Overlay = styled.div`
    position: fixed;
    inset: 0;
    z-index: 3000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
    background: rgba(0, 0, 0, 0.55);
`;

const Card = styled.div`
    width: min(26rem, 100%);
    padding: 1.4rem 1.5rem 1.2rem;
    border-radius: 1rem;
    color: ${(p) => p.theme.text};
    background: ${(p) => p.theme.cardBg};
    border: 1px solid ${(p) => p.theme.mutedText}30;
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.45);

    h2 {
        margin: 0 0 0.5rem;
        font-size: 1.1rem;
    }

    p {
        margin: 0 0 1.2rem;
        font-size: 0.92rem;
        line-height: 1.45;
        color: ${(p) => p.theme.mutedText};
    }
`;

const Actions = styled.div`
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.6rem;
`;

const Button = styled.button<{ $primary?: boolean }>`
    padding: 0.55rem 1rem;
    border-radius: 0.6rem;
    font: inherit;
    font-size: 0.9rem;
    font-weight: 600;
    cursor: pointer;
    color: ${(p) => (p.$primary ? '#14210f' : '#f87171')};
    background: ${(p) => (p.$primary ? p.theme.accent : 'transparent')};
    border: 1px solid ${(p) => (p.$primary ? p.theme.accent : '#f8717180')};

    &:focus-visible {
        outline: 2px solid ${(p) => p.theme.accent};
        outline-offset: 2px;
    }
`;

type Visit = Parameters<
    Parameters<typeof router.on<'before'>>[1]
>[0]['detail']['visit'];

// Asks before the user leaves (closing the tab, reloading, or following any Inertia link) while
// `isDirty()` says there are changes that were not saved. `isDirty` is read when the user leaves, not
// when it is passed, so it can be a closure over the latest state or a ref comparison.
// Returns the in-app confirmation dialog: render it anywhere in the page. (Closing the tab or
// reloading can only use the browser's own prompt.)
export function useUnsavedWarning(
    isDirty: () => boolean,
    message: string,
): ReactNode {
    const { t } = useTranslation();
    const dirtyRef = useRef(isDirty);
    dirtyRef.current = isDirty;
    const [pending, setPending] = useState<Visit | null>(null);
    const allowRef = useRef(false);
    const stayRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        const onBeforeUnload = (e: BeforeUnloadEvent) => {
            if (!dirtyRef.current()) return;
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        const removeGuard = router.on('before', (event) => {
            if (allowRef.current || !dirtyRef.current()) return;
            setPending(event.detail.visit);
            return false;
        });
        return () => {
            window.removeEventListener('beforeunload', onBeforeUnload);
            removeGuard();
        };
    }, []);

    useEffect(() => {
        if (!pending) return;
        stayRef.current?.focus();
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setPending(null);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [pending]);

    if (!pending) return null;

    const leave = () => {
        const visit = pending;
        setPending(null);
        allowRef.current = true;
        router.visit(visit.url.href, {
            method: visit.method,
            data: visit.data,
            replace: visit.replace,
            preserveScroll: visit.preserveScroll,
            preserveState: visit.preserveState,
            headers: visit.headers,
        });
    };

    return (
        <Overlay
            onMouseDown={(e) =>
                e.target === e.currentTarget && setPending(null)
            }
        >
            <Card
                role="alertdialog"
                aria-modal="true"
                aria-label={t('common.unsavedTitle')}
            >
                <h2>{t('common.unsavedTitle')}</h2>
                <p>{message}</p>
                <Actions>
                    <Button type="button" onClick={leave}>
                        {t('common.leaveWithoutSaving')}
                    </Button>
                    <Button
                        type="button"
                        $primary
                        ref={stayRef}
                        onClick={() => setPending(null)}
                    >
                        {t('common.stayOnPage')}
                    </Button>
                </Actions>
            </Card>
        </Overlay>
    );
}
