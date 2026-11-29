import { Link } from '@inertiajs/react';
import { Images } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import styled from 'styled-components';
import { LoadingIndicator } from '@/components/loading-indicator';
import { SpecimenPreview } from '@/components/specimen-preview';
import { withFrom } from '@/lib/backNavigation';
import { formatScientificName } from '@/lib/formatScientificName';
import { useTranslation } from '@/lib/i18n';

export interface SpeciesSpecimen {
    sheet_id: number;
    plant_id: number;
    scientific_name: string | null;
    collector_name: string | null;
    locality: string | null;
    country: string | null;
    collection_date: string | null;
    thumbnail_url: string | null;
}

interface SpecimenList {
    data: SpeciesSpecimen[];
    total: number;
}

// One request per species per page visit: reopening a card, or hovering across cards back and forth,
// reuses the result. A failed request is dropped so "Try again" really tries again.
const cache = new Map<number, Promise<SpecimenList>>();

function loadSpecimens(plantId: number): Promise<SpecimenList> {
    let request = cache.get(plantId);
    if (!request) {
        request = fetch(`/api/species/${plantId}/specimens`, {
            headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
            credentials: 'same-origin',
        }).then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.json() as Promise<SpecimenList>;
        });
        cache.set(plantId, request);
        request.catch(() => cache.delete(plantId));
    }
    return request;
}

/** Test hook: forget cached results. */
export function clearSpecimenCache() {
    cache.clear();
}

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; list: SpecimenList };

function useSpecimens(plantId: number, enabled: boolean, attempt: number) {
    const [state, setState] = useState<State>({ status: 'loading' });
    useEffect(() => {
        if (!enabled) return;
        let stale = false;
        loadSpecimens(plantId).then(
            (list) => !stale && setState({ status: 'ready', list }),
            () => !stale && setState({ status: 'error' }),
        );
        return () => {
            stale = true;
        };
    }, [plantId, enabled, attempt]);
    return state;
}

const PANEL_WIDTH = 340;
const GAP = 10;
const EDGE = 8;

const Trigger = styled.button`
    position: absolute;
    top: 0.6rem;
    right: 0.6rem;
    z-index: 2;
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.3rem 0.55rem;
    border-radius: 999px;
    border: 1px solid ${(p) => p.theme.mutedText}40;
    background: ${(p) => p.theme.cardBg}ee;
    color: ${(p) => p.theme.accent};
    font: inherit;
    font-size: 0.75rem;
    font-weight: 700;
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s;

    /* A mouse opens the preview by hovering the card itself; the button is for touch screens. */
    @media (hover: hover) and (pointer: fine) {
        display: none;
    }

    &:hover,
    &[aria-expanded='true'] {
        background: ${(p) => p.theme.cardBg};
        border-color: ${(p) => p.theme.accent};
    }
`;

const Panel = styled.div`
    position: fixed;
    z-index: 3000;
    width: ${PANEL_WIDTH}px;
    max-width: calc(100vw - ${EDGE * 2}px);
    max-height: min(420px, calc(100vh - ${EDGE * 2}px));
    display: flex;
    flex-direction: column;
    background: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    border: 1px solid ${(p) => p.theme.mutedText}30;
    border-radius: 1rem;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.18);
    overflow: hidden;
`;

const PanelHeader = styled.div`
    padding: 0.7rem 0.9rem;
    border-bottom: 1px solid ${(p) => p.theme.mutedText}20;
    font-size: 0.8rem;
    font-weight: 800;
    color: ${(p) => p.theme.brandText};
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;

    span:last-child {
        color: ${(p) => p.theme.mutedText};
        font-weight: 600;
        white-space: nowrap;
    }
`;

const PanelBody = styled.div`
    overflow-y: auto;
    padding: 0.4rem;
    min-height: 4rem;
`;

const Item = styled(Link)`
    display: flex;
    gap: 0.7rem;
    padding: 0.45rem;
    border-radius: 0.7rem;
    text-decoration: none;
    color: inherit;

    &:hover,
    &:focus-visible {
        background: ${(p) => p.theme.background};
    }
`;

const Thumb = styled.div`
    position: relative;
    flex: 0 0 56px;
    height: 72px;
    border-radius: 0.5rem;
    overflow: hidden;
    background: ${(p) => p.theme.background};
`;

const ItemText = styled.div`
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    font-size: 0.78rem;
    color: ${(p) => p.theme.mutedText};

    strong {
        color: ${(p) => p.theme.text};
        font-size: 0.85rem;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
`;

const Message = styled.div`
    padding: 1.2rem 0.9rem;
    text-align: center;
    font-size: 0.85rem;
    color: ${(p) => p.theme.mutedText};
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    align-items: center;

    button {
        font: inherit;
        font-weight: 700;
        color: ${(p) => p.theme.accent};
        background: none;
        border: 0;
        text-decoration: underline;
        cursor: pointer;
    }
`;

const Footer = styled.div`
    padding: 0.6rem 0.9rem;
    border-top: 1px solid ${(p) => p.theme.mutedText}20;
    text-align: center;

    a {
        font-size: 0.8rem;
        font-weight: 800;
        color: ${(p) => p.theme.accent};
        text-decoration: none;
    }

    a:hover {
        text-decoration: underline;
    }
`;

/**
 * Hovering a species card (or, on a touch screen, tapping its small button) opens a panel beside the card
 * listing that species' specimens, each linking to its specimen page, with a "view all" link into the
 * By Specimen view. The panel is portalled to <body> and positioned with `fixed`, so no parent can clip
 * it, and it flips/clamps to stay inside the viewport. Moving the pointer from the button into the panel
 * keeps it open (shared close delay); a click pins it until you click elsewhere or press Escape.
 */
export function SpeciesSpecimenPreview({ plantId, name }: { plantId: number; name: string }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [pinned, setPinned] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const timer = useRef<number | undefined>(undefined);
    const pinnedRef = useRef(false);

    const state = useSpecimens(plantId, open, attempt);

    const cancelTimer = useCallback(() => window.clearTimeout(timer.current), []);
    const openSoon = useCallback(() => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setOpen(true), 200);
    }, []);
    const closeSoon = useCallback(() => {
        window.clearTimeout(timer.current);
        if (pinnedRef.current) return;
        timer.current = window.setTimeout(() => setOpen(false), 250);
    }, []);
    const pin = useCallback((value: boolean) => {
        pinnedRef.current = value;
        setPinned(value);
    }, []);
    const close = useCallback(() => {
        window.clearTimeout(timer.current);
        setOpen(false);
        pin(false);
    }, [pin]);

    // Hovering the card (not just the button) opens the preview.
    useEffect(() => {
        const card = triggerRef.current?.closest('[data-species-card]');
        if (!card) return;
        card.addEventListener('mouseenter', openSoon);
        card.addEventListener('mouseleave', closeSoon);
        return () => {
            card.removeEventListener('mouseenter', openSoon);
            card.removeEventListener('mouseleave', closeSoon);
        };
    }, [openSoon, closeSoon]);

    useEffect(() => () => window.clearTimeout(timer.current), []);

    const place = useCallback(() => {
        const trigger = triggerRef.current;
        if (!trigger) return;
        const card = (trigger.closest('[data-species-card]') as HTMLElement | null) ?? trigger;
        const rect = card.getBoundingClientRect();
        const width = Math.min(PANEL_WIDTH, window.innerWidth - EDGE * 2);
        const height = panelRef.current?.offsetHeight ?? 420;

        let left = rect.right + GAP; // beside the card, to its right...
        if (left + width > window.innerWidth - EDGE) left = rect.left - GAP - width; // ...or its left
        if (left < EDGE) left = Math.min(Math.max(EDGE, rect.left), window.innerWidth - width - EDGE); // narrow screens: over the card
        const top = Math.min(Math.max(EDGE, rect.top), Math.max(EDGE, window.innerHeight - height - EDGE));
        setPosition({ left, top });
    }, []);

    // Place after the panel has rendered (its height depends on the content), and keep it beside the card.
    useLayoutEffect(() => {
        if (!open) return;
        place();
    }, [open, place, state]);

    useEffect(() => {
        if (!open) return;
        window.addEventListener('resize', place);
        window.addEventListener('scroll', place, true);
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
        const onDown = (e: MouseEvent | TouchEvent) => {
            const target = e.target as Node;
            if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
            close();
        };
        document.addEventListener('keydown', onKey);
        document.addEventListener('mousedown', onDown);
        document.addEventListener('touchstart', onDown);
        return () => {
            window.removeEventListener('resize', place);
            window.removeEventListener('scroll', place, true);
            document.removeEventListener('keydown', onKey);
            document.removeEventListener('mousedown', onDown);
            document.removeEventListener('touchstart', onDown);
        };
    }, [open, place, close]);

    return (
        <>
            <Trigger
                ref={triggerRef}
                type="button"
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-label={t('species.previewTrigger', { name })}
                title={t('species.previewTrigger', { name })}
                onClick={(e) => {
                    // The card is a link: this button must not navigate.
                    e.preventDefault();
                    e.stopPropagation();
                    cancelTimer();
                    if (open && pinned) close();
                    else {
                        setOpen(true);
                        pin(true);
                    }
                }}
            >
                <Images size={14} />
                {t('species.previewButton')}
            </Trigger>

            {open &&
                createPortal(
                    <Panel
                        ref={panelRef}
                        role="dialog"
                        aria-label={t('species.previewTitle', { name })}
                        style={{ left: position?.left ?? -9999, top: position?.top ?? -9999, visibility: position ? 'visible' : 'hidden' }}
                        onMouseEnter={cancelTimer}
                        onMouseLeave={closeSoon}
                        onClick={(e) => e.stopPropagation()} // portalled: would otherwise reach the card's link
                    >
                        <PanelHeader>
                            <span>{formatScientificName(name)}</span>
                            {state.status === 'ready' && <span>{state.list.total}</span>}
                        </PanelHeader>

                        <PanelBody>
                            {state.status === 'loading' && <LoadingIndicator variant="section" />}
                            {state.status === 'error' && (
                                <Message role="alert">
                                    {t('species.previewError')}
                                    <button type="button" onClick={() => setAttempt((n) => n + 1)}>
                                        {t('history.tryAgain')}
                                    </button>
                                </Message>
                            )}
                            {state.status === 'ready' && state.list.data.length === 0 && <Message>{t('species.previewEmpty')}</Message>}
                            {state.status === 'ready' &&
                                state.list.data.map((s) => (
                                    <Item key={s.sheet_id} href={withFrom(`/plant-details?sheet_id=${s.sheet_id}`)} data-testid="specimen-preview-item">
                                        <Thumb>
                                            <SpecimenPreview sources={[s.thumbnail_url]} name={s.scientific_name ?? name} width={56} height={72} />
                                        </Thumb>
                                        <ItemText>
                                            <strong>{formatScientificName(s.scientific_name ?? name)}</strong>
                                            {s.collector_name && <span>{s.collector_name}</span>}
                                            {(s.locality || s.country) && <span>{[s.locality, s.country].filter(Boolean).join(', ')}</span>}
                                            {s.collection_date && <span>{s.collection_date.slice(0, 10)}</span>}
                                        </ItemText>
                                    </Item>
                                ))}
                        </PanelBody>

                        {state.status === 'ready' && state.list.total > 0 && (
                            <Footer>
                                <Link href={withFrom(`/species?tab=specimens&q=${encodeURIComponent(name)}`)}>
                                    {t('species.previewViewAll', { count: state.list.total })}
                                </Link>
                            </Footer>
                        )}
                    </Panel>,
                    document.body,
                )}
        </>
    );
}
