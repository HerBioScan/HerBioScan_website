import styled, { css, keyframes } from 'styled-components';
import { useTranslation } from '@/lib/i18n';

/**
 * The one loading indicator used across the site.
 *
 *  - `page`    a whole screen is waiting (centred, roomy).
 *  - `section` a card, table or panel is waiting (centred inside the box it replaces).
 *  - `inline`  sits in a line of text or inside a button, beside the label.
 *
 * It is announced to screen readers (`role="status"`), appears only after a short
 * delay so quick requests do not flash it, and stops spinning when the user asks for
 * reduced motion. For work that reports real progress (uploads, OCR, segmentation),
 * keep the determinate progress bar and use `LoadingSkeleton` / this only for the
 * waiting-for-data case.
 */
export type LoadingVariant = 'page' | 'section' | 'inline';

const spin = keyframes`
    to { transform: rotate(360deg); }
`;

const fadeIn = keyframes`
    from { opacity: 0; }
    to { opacity: 1; }
`;

const shimmer = keyframes`
    0% { background-position: 100% 0; }
    100% { background-position: -100% 0; }
`;

// Visible only after this long, so a request that answers at once never flashes a spinner.
const SHOW_DELAY = '0.2s';

const Ring = styled.span<{ $size: string }>`
    display: inline-block;
    flex-shrink: 0;
    width: ${(p) => p.$size};
    height: ${(p) => p.$size};
    box-sizing: border-box;
    border-radius: 50%;
    border: 0.18em solid ${(p) => p.theme.mutedText}33;
    border-top-color: ${(p) => p.theme.accent};
    animation: ${spin} 0.8s linear infinite;

    @media (prefers-reduced-motion: reduce) {
        animation: none;
        border-color: ${(p) => p.theme.accent};
        border-top-color: ${(p) => p.theme.mutedText}33;
    }
`;

const Wrap = styled.div<{ $variant: LoadingVariant }>`
    display: ${(p) => (p.$variant === 'inline' ? 'inline-flex' : 'flex')};
    align-items: center;
    justify-content: center;
    gap: ${(p) => (p.$variant === 'inline' ? '0.5rem' : '0.75rem')};
    color: ${(p) => p.theme.mutedText};
    font-weight: 600;
    opacity: 0;
    animation: ${fadeIn} 0.15s ease-out ${SHOW_DELAY} forwards;

    ${(p) =>
        p.$variant === 'page' &&
        css`
            flex-direction: column;
            min-height: 50vh;
            width: 100%;
            font-size: 1rem;
            border-radius: 1rem;
            background: ${p.theme.cardBg}b3;
        `}

    ${(p) =>
        p.$variant === 'section' &&
        css`
            flex-direction: column;
            min-height: 8rem;
            width: 100%;
            padding: 1.5rem;
            box-sizing: border-box;
            border-radius: 1rem;
            background: ${p.theme.cardBg}b3;
            font-size: 0.9rem;
        `}

    ${(p) =>
        p.$variant === 'inline' &&
        css`
            font-size: inherit;
            vertical-align: middle;
        `}

    @media (prefers-reduced-motion: reduce) {
        animation: none;
        opacity: 1;
    }
`;

const SIZES: Record<LoadingVariant, string> = {
    page: '2.5rem',
    section: '1.75rem',
    inline: '1em',
};

/** Just the ring, for places that supply their own text (buttons, table cells). */
export function LoadingSpinner({
    size,
    label,
    className,
}: {
    size?: string;
    label?: string;
    className?: string;
}) {
    const { t } = useTranslation();
    return (
        <Ring
            $size={size ?? SIZES.inline}
            role="status"
            aria-label={label ?? t('common.loading')}
            className={className}
        />
    );
}

export function LoadingIndicator({
    variant = 'section',
    label,
    className,
}: {
    variant?: LoadingVariant;
    /** Defaults to the translated "Loading…". Pass a more specific message when it helps. */
    label?: string;
    className?: string;
}) {
    const { t } = useTranslation();
    const text = label ?? t('common.loading');
    return (
        <Wrap
            $variant={variant}
            role="status"
            aria-live="polite"
            className={className}
        >
            <Ring $size={SIZES[variant]} aria-hidden="true" />
            <span>{text}</span>
        </Wrap>
    );
}

/**
 * Placeholder block for content whose shape is known (an image, a chart, a card).
 * Same shimmer everywhere; `aria-hidden` because the surrounding region announces loading.
 */
export const LoadingSkeleton = styled.div.attrs({ 'aria-hidden': true })<{
    $width?: string;
    $height?: string;
    $radius?: string;
}>`
    width: ${(p) => p.$width ?? '100%'};
    height: ${(p) => p.$height ?? '1rem'};
    border-radius: ${(p) => p.$radius ?? '0.5rem'};
    background: linear-gradient(
        90deg,
        ${(p) => p.theme.mutedText}18 25%,
        ${(p) => p.theme.mutedText}30 50%,
        ${(p) => p.theme.mutedText}18 75%
    );
    background-size: 400% 100%;
    animation: ${shimmer} 1.4s ease-in-out infinite;

    @media (prefers-reduced-motion: reduce) {
        animation: none;
    }
`;

const OverlayWrap = styled.div<{ $page: boolean }>`
    position: absolute;
    inset: 0;
    z-index: 1000; /* above Leaflet panes and controls */
    display: flex;
    align-items: center;
    justify-content: center;
    /* slightly transparent, so the page underneath stays visible */
    background: ${(p) => p.theme.cardBg}${(p) => (p.$page ? 'cc' : 'b3')};
    /* A section refresh must not stop the user using what is already on screen;
       the initial page load has nothing usable yet, so it does block. */
    pointer-events: ${(p) => (p.$page ? 'auto' : 'none')};

    /* The overlay is the one translucent layer: the indicator inside adds no box of its own. */
    & > [role='status'] {
        background: transparent;
        min-height: 0;
        width: auto;
        padding: 0;
    }
`;

/**
 * Covers the nearest `position: relative` box (a map, a chart, a whole page body)
 * while its data loads.
 *
 *  - default (section/map): translucent and click-through, for a refresh where
 *    the previous result is still underneath and the layout must not jump.
 *  - `page`: opaque and blocking, for the first load, until everything the page
 *    needs is ready (see `usePageReadiness`).
 */
export function LoadingOverlay({
    label,
    page = false,
    failed = false,
}: {
    label?: string;
    page?: boolean;
    /** Show `label` as an error message instead of a spinner (the load ended in failure). */
    failed?: boolean;
}) {
    if (failed) {
        return (
            <OverlayWrap $page={false} role="alert">
                <FailedText>{label}</FailedText>
            </OverlayWrap>
        );
    }
    return (
        <OverlayWrap $page={page}>
            <LoadingIndicator variant={page ? 'page' : 'inline'} label={label} />
        </OverlayWrap>
    );
}

const FailedText = styled.span`
    color: ${(p) => p.theme.mutedText};
    font-weight: 600;
`;
