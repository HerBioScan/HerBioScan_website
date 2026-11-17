import styled, { css } from 'styled-components';

export const typography = {
    fontFamily:
        "'Segoe UI', ui-sans-serif, system-ui, sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol', 'Noto Color Emoji'",
    sizes: {
        small: '0.875rem',
        medium: '1rem',
        large: '1.25rem',
        xlarge: '2rem',
        pageTitle: '2rem',
        formTitle: '2rem',
        sectionTitle: '1.25rem',
        cardTitle: '1rem',
        body: '1rem',
        bodyLarge: '1rem',
        label: '0.875rem',
        labelSmall: '0.875rem',
        labelTiny: '0.875rem',
        control: '1rem',
    },
    weights: {
        regular: 400,
        medium: 500,
        semibold: 600,
        bold: 700,
        extrabold: 800,
        black: 900,
    },
    letterSpacing: {
        label: '0.08em',
        heading: '0.15em',
    },
} as const;

export const uppercaseLabel = css`
    font-size: ${typography.sizes.label};
    font-weight: ${typography.weights.bold};
    letter-spacing: ${typography.letterSpacing.label};
    text-transform: uppercase;
`;

// Every native <select> in the app shares this: one chevron, inset from the
// right edge, and the pointer cursor. Put it LAST in the rule so it wins over
// any `background` shorthand or padding set above it.
export const selectChevron = css`
    appearance: none;
    padding-right: 2.25rem;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 0.85rem center;
    background-size: 12px 12px;
    cursor: pointer;

    &:disabled {
        cursor: not-allowed;
    }
`;

export const tinyUppercaseLabel = css`
    font-size: ${typography.sizes.labelTiny};
    font-weight: ${typography.weights.extrabold};
    letter-spacing: ${typography.letterSpacing.label};
    text-transform: uppercase;
`;

export type StatusTone =
    | 'ready'
    | 'processing'
    | 'failed'
    | 'success'
    | 'warning'
    | 'danger'
    | 'info'
    | 'ok'
    | 'warn'
    | 'error'
    | 'active'
    | 'inactive'
    | 'neutral';

function resolveStatusTone(tone: StatusTone) {
    if (
        tone === 'ready' ||
        tone === 'success' ||
        tone === 'ok' ||
        tone === 'active'
    ) {
        return {
            background: '#dcfce7',
            color: '#166534',
            border: '#bbf7d0',
        };
    }

    if (
        tone === 'failed' ||
        tone === 'danger' ||
        tone === 'error' ||
        tone === 'inactive'
    ) {
        return {
            background: '#fee2e2',
            color: '#991b1b',
            border: '#fecaca',
        };
    }

    if (tone === 'info') {
        return {
            background: '#dbeafe',
            color: '#1d4ed8',
            border: '#bfdbfe',
        };
    }

    if (tone === 'neutral') {
        return {
            background: '#f1f5f9',
            color: '#475569',
            border: '#e2e8f0',
        };
    }

    return {
        background: '#fff7ed',
        color: '#9a3412',
        border: '#ffedd5',
    };
}

// Layout
export const PageContainer = styled.div`
    display: flex;
    background: ${(p) => p.theme.background};
    min-height: 100vh;
    width: 100%;
    font-family: ${typography.fontFamily};
`;

export const MainContent = styled.main<{
    $gap?: string;
    $maxWidth?: string;
    $overflowY?: 'auto' | 'visible' | 'hidden';
}>`
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
    padding: 2.5rem;
    gap: ${(p) => p.$gap ?? '0rem'};
    overflow-y: ${(p) => p.$overflowY ?? 'visible'};

    ${(p) =>
        p.$maxWidth &&
        css`
            max-width: ${p.$maxWidth};
        `}
`;

export const ContentWrapper = styled.div<{ $maxWidth?: string }>`
    max-width: ${(p) => p.$maxWidth ?? '80rem'};
    width: 100%;
    margin: 0;
    display: flex;
    flex-direction: column;
    flex: 1;
    padding: 0;
`;

// Page and section typography
export const PageHeader = styled.header<{
    $compact?: boolean;
    $maxWidth?: string;
}>`
    max-width: ${(p) => p.$maxWidth ?? 'none'};
    width: 100%;
    margin: 0;
    padding: ${(p) => (p.$compact ? '0.5rem 0' : '1.5rem 0 2.5rem 0')};

    h1 {
        font-size: ${typography.sizes.pageTitle};
        font-weight: ${typography.weights.bold};
        line-height: 1.08;
        color: ${(p) => p.theme.brandText};
        margin: 0;

        span {
            color: ${(p) => p.theme.accent};
        }
    }

    p {
        color: ${(p) => p.theme.mutedText};
        font-size: ${typography.sizes.label};
        letter-spacing: ${typography.letterSpacing.heading};
        text-transform: uppercase;
        font-weight: ${typography.weights.bold};
        margin: 0.25rem 0 0;
    }
`;

export const PageTitle = styled.h1`
    font-size: ${typography.sizes.pageTitle};
    font-weight: ${typography.weights.black};
    line-height: 1.08;
    color: ${(p) => p.theme.brandText};
    margin: 0;

    span {
        color: ${(p) => p.theme.accent};
    }
`;

export const PageSubtitle = styled.p`
    color: ${(p) => p.theme.mutedText};
    font-size: ${typography.sizes.label};
    letter-spacing: ${typography.letterSpacing.heading};
    text-transform: uppercase;
    font-weight: ${typography.weights.bold};
    margin: 0.25rem 0 0;
`;

export const SectionHeading = styled.div`
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 1.25rem;

    span {
        font-size: ${typography.sizes.labelTiny};
        font-weight: ${typography.weights.black};
        text-transform: uppercase;
        letter-spacing: 0.12em;
        color: ${(p) => p.theme.mutedText};
    }

    &::after {
        content: '';
        flex: 1;
        height: 1px;
        background: ${(p) => p.theme.background};
    }
`;

export const SectionTitle = styled.h3`
    color: ${(p) => p.theme.text};
    text-transform: uppercase;
    font-size: ${typography.sizes.sectionTitle};
    letter-spacing: ${typography.letterSpacing.heading};
    font-weight: ${typography.weights.extrabold};
    margin: 0 0 1.5rem;
`;

export const CardTitle = styled.h3<{ $tone?: 'default' | 'muted' | 'accent' }>`
    font-size: ${typography.sizes.cardTitle};
    font-weight: ${typography.weights.extrabold};
    text-transform: uppercase;
    letter-spacing: 0.6px;
    color: ${(p) =>
        p.$tone === 'accent'
            ? p.theme.accent
            : p.$tone === 'default'
              ? p.theme.text
              : `${p.theme.text}99`};
    margin: 0;
`;

export const MutedText = styled.p`
    color: ${(p) => p.theme.mutedText};
    margin: 0;
`;

export const LabelText = styled.span`
    ${uppercaseLabel};
    color: ${(p) => p.theme.mutedText};
`;

export const LoadingText = styled.div`
    padding: 20px;
    color: ${(p) => p.theme.mutedText};
`;

export const EmptyStateText = styled.p`
    color: ${(p) => p.theme.mutedText};
    font-size: ${typography.sizes.bodyLarge};
    font-weight: ${typography.weights.medium};
    text-align: center;
    margin: 0;
`;

// Cards and surfaces
export const GlassCard = styled.div`
    background: ${(p) => p.theme.cardBg};
    border-radius: 1.5rem;
    border: 1px solid ${(p) => p.theme.background};
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
`;

export const Card = styled.div<{
    $height?: string;
    $isColumn?: boolean;
    $center?: boolean;
    $padding?: string;
    $radius?: string;
    $surface?: 'card' | 'sidebar' | 'background';
    $gap?: string;
}>`
    background: ${(p) => {
        if (p.$surface === 'sidebar') return p.theme.sidebar;
        if (p.$surface === 'background') return p.theme.background;
        return p.theme.cardBg;
    }};
    border-radius: ${(p) => p.$radius ?? '1.5rem'};
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    border: 1px solid ${(p) => p.theme.mutedText}20;
    padding: ${(p) => p.$padding ?? '1.5rem'};
    display: flex;
    position: relative;
    flex-direction: ${(p) => (p.$isColumn ? 'column' : 'row')};
    align-items: ${(p) => (p.$center ? 'center' : 'stretch')};
    gap: ${(p) => p.$gap ?? (p.$center ? '2.5rem' : '0')};
    min-height: 0;
    overflow: visible;
    height: ${(p) => p.$height ?? 'auto'};
    flex-shrink: ${(p) => (p.$height ? '0' : '1')};
    box-sizing: border-box;
`;

export const ChartCard = styled(Card).attrs({
    $isColumn: true,
    $surface: 'sidebar',
    $radius: '1rem',
    $padding: '1.75rem',
    $gap: '1.25rem',
})``;

// Auth pages
export const FormLabel = styled.label`
    font-size: ${typography.sizes.control};
    color: ${(p) => p.theme.mutedText};
    font-weight: ${typography.weights.semibold};
`;

export const FormTitle = styled.h2`
    font-size: ${typography.sizes.formTitle};
    margin: 0 0 0.5rem;
    color: ${(p) => p.theme.text};
`;

export const FormSubtitle = styled.p`
    color: ${(p) => p.theme.mutedText};
    margin: 0 0 2rem;
`;

// Controls
// Compact segmented toggle (e.g. Start annotation / Generate Label views).
export const SegmentedControl = styled.div<{ $inset?: boolean }>`
    display: inline-flex;
    align-self: flex-start;
    width: fit-content;
    gap: 0.25rem;
    padding: 0.3rem;
    margin-bottom: 0.5rem;
    border-radius: 1rem;
    border: 1px solid ${(p) => p.theme.mutedText}20;
    background: ${(p) => p.theme.cardBg};
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);

    @media (max-width: 600px) {
        display: flex;
        flex-direction: column;
        align-self: stretch;
        width: auto;
    }

    /* Lighter variant for use inside a card: full-width tinted track whose
       options split the width evenly. */
    ${(p) =>
        p.$inset &&
        css`
            display: flex;
            flex-direction: row;
            align-self: stretch;
            width: 100%;
            margin-bottom: 0;
            border: none;
            box-shadow: none;
            background: ${p.theme.background};
            box-sizing: border-box;

            & > button {
                flex: 1;
            }
        `}
`;

export const SegmentButton = styled.button<{ $active: boolean }>`
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    padding: 0.65rem 1.25rem;
    border: none;
    border-radius: 0.75rem;
    background: ${(p) => (p.$active ? p.theme.accent : 'transparent')};
    color: ${(p) => (p.$active ? '#fff' : p.theme.mutedText)};
    box-shadow: ${(p) =>
        p.$active ? '0 4px 10px -4px rgba(0, 0, 0, 0.3)' : 'none'};
    font-weight: 700;
    font-size: ${typography.sizes.small};
    cursor: pointer;
    transition: all 0.2s ease;

    &:hover {
        color: ${(p) => (p.$active ? '#fff' : p.theme.accent)};
    }
`;

export const PrimaryButton = styled.button`
    padding: 1rem;
    border: none;
    border-radius: 10px;
    background: ${(p) => p.theme.secondaryGreen};
    color: white;
    font-weight: ${typography.weights.bold};
    font-size: ${typography.sizes.medium};
    cursor: pointer;
    transition: background 0.2s;

    &:hover:not(:disabled) {
        background: ${(p) => p.theme.accent};
    }

    &:disabled {
        opacity: 0.6;
        cursor: not-allowed;
    }
`;

export const IconButton = styled.button<{
    $shape?: 'circle' | 'rounded';
    $size?: string;
}>`
    background: ${(p) => p.theme.cardBg};
    border: none;
    width: ${(p) => p.$size ?? '45px'};
    height: ${(p) => p.$size ?? '45px'};
    border-radius: ${(p) => (p.$shape === 'rounded' ? '0.75rem' : '50%')};
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: 0 4px 6px rgba(0, 0, 0, 0.05);
    color: ${(p) => p.theme.secondaryGreen};
    transition: background 0.2s, color 0.2s;
    z-index: 2;
    flex-shrink: 0;

    &:hover {
        background: ${(p) => p.theme.secondaryGreen};
        color: white;
    }
`;

export const ZoomButton = styled.button`
    width: 2.2rem;
    height: 2.2rem;
    background: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    border: 1px solid ${(p) => p.theme.mutedText}40;
    border-radius: 0.5rem;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: ${typography.sizes.large};
    cursor: pointer;
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
    transition: background 0.2s, border-color 0.2s;

    &:hover {
        background: ${(p) => p.theme.background};
        border-color: ${(p) => p.theme.accent};
    }

    &:disabled {
        opacity: 0.35;
        cursor: not-allowed;
        pointer-events: none;
    }
`;

export const ResetZoomButton = styled(ZoomButton)`
    padding: 0;
    font-size: calc(${typography.sizes.small} - 0.25rem);
    font-weight: ${typography.weights.extrabold};
    letter-spacing: 0;
    line-height: 1;
    text-transform: uppercase;
    white-space: nowrap;
    overflow: hidden;
`;

// Filters and badges
export const FilterBar = styled.div`
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 2rem;
`;

export const FilterPanel = styled.div`
    display: flex;
    align-items: center;
    gap: 1.5rem;
    background: ${(p) => p.theme.sidebar};
    border-radius: 1rem;
    padding: 1rem 1.5rem;
    border: 1px solid ${(p) => p.theme.background};
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.05);
    flex-wrap: wrap;
`;

export const FilterLabel = styled.span`
    ${uppercaseLabel};
    color: ${(p) => p.theme.text}88;
    white-space: nowrap;
`;

export const FilterPill = styled.button<{ $active: boolean; $unavailable?: boolean }>`
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.35rem 0.85rem;
    border-radius: 2rem;
    border: 1px solid
        ${(p) => (p.$active ? p.theme.accent : p.theme.background)};
    background: ${(p) => (p.$active ? p.theme.accent : p.theme.cardBg)};
    color: ${(p) => (p.$active ? '#fff' : p.theme.mutedText)};
    font-size: ${typography.sizes.labelTiny};
    font-weight: ${typography.weights.extrabold};
    text-transform: uppercase;
    letter-spacing: ${typography.letterSpacing.label};
    cursor: pointer;
    transition: all 0.18s ease;

    &:hover {
        border-color: ${(p) => p.theme.accent};
        color: ${(p) => (p.$active ? '#fff' : p.theme.accent)};
    }

    ${(p) =>
        p.$unavailable &&
        `
        opacity: 0.4;
        cursor: not-allowed;
        border-style: dashed;

        &:hover {
            border-color: ${p.theme.background};
            color: ${p.theme.mutedText};
        }
    `}
`;

export const PillCount = styled.span<{ $active: boolean }>`
    background: ${(p) =>
        p.$active ? 'rgba(255,255,255,0.25)' : p.theme.background};
    color: inherit;
    border-radius: 1rem;
    padding: 0.05rem 0.4rem;
    font-size: ${typography.sizes.labelTiny};
    font-weight: ${typography.weights.black};
`;

// Search bars: the round "x" clear button shared by every search box in the
// app. `SearchClearButton` is for boxes laid out as `position: relative`
// (the icon sits absolute on the left, the clear button absolute on the
// right); `InlineClearButton` is the same look for a plain flex row where
// the icon/input/button are just siblings in order.
const clearButtonLook = css`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.25rem;
    border: none;
    border-radius: 50%;
    background: none;
    color: ${(p) => p.theme.mutedText};
    cursor: pointer;
    flex-shrink: 0;

    &:hover {
        color: ${(p) => p.theme.accent};
        background: ${(p) => p.theme.navHover};
    }
`;

export const SearchClearButton = styled.button`
    ${clearButtonLook}
    position: absolute;
    top: 50%;
    right: 0.5rem;
    transform: translateY(-50%);
`;

export const InlineClearButton = styled.button`
    ${clearButtonLook}
`;

// Autocomplete dropdown shared by every search box that offers a
// jump-to-this-result list (map, species). Anchor it to a `position:
// relative` container and render it only while open.
export const SearchSuggestionList = styled.ul`
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    background: ${(p) => p.theme.sidebar};
    border: 1px solid ${(p) => p.theme.background}80;
    border-radius: 12px;
    margin-top: 0.5rem;
    max-height: 250px;
    overflow-y: auto;
    z-index: 2000;
    list-style: none;
    padding: 0.5rem;
    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.2);
`;

export const SearchSuggestionItem = styled.li`
    padding: 0.6rem 1rem;
    cursor: pointer;
    border-radius: 8px;
    color: ${(p) => p.theme.text};

    &:hover {
        background: ${(p) => p.theme.accent};
        color: white;
    }
    &:hover .suggestion-meta {
        color: rgba(255, 255, 255, 0.75);
    }
`;

export const SearchSuggestionName = styled.div`
    font-size: ${typography.sizes.small};
    font-weight: 600;
`;

export const SearchSuggestionMeta = styled.div`
    font-size: ${typography.sizes.small};
    color: ${(p) => p.theme.mutedText};
    margin-top: 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
`;

export const StatusBadge = styled.span<{
    $tone: StatusTone;
    $inline?: boolean;
}>`
    position: ${(p) => (p.$inline ? 'static' : 'absolute')};
    top: 1rem;
    right: 1rem;
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    background: ${(p) => resolveStatusTone(p.$tone).background};
    color: ${(p) => resolveStatusTone(p.$tone).color};
    border: 1px solid ${(p) => resolveStatusTone(p.$tone).border};
    padding: 0.25rem 0.6rem;
    border-radius: 1rem;
    font-size: ${typography.sizes.labelTiny};
    font-weight: ${typography.weights.extrabold};
    text-transform: uppercase;
    z-index: 5;
`;

// Job/History card components
export const HistoryCard = styled.div`
    background: ${(p) => p.theme.cardBg};
    border-radius: 1.5rem;
    border: 1px solid #cbd5e1;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
    position: relative;

    &:hover {
        box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
        border: 2px solid ${(p) => p.theme.accent};
    }
`;

export const CardTitleArea = styled.div`
    padding: 1.25rem;
    border-bottom: 1px solid ${(p) => p.theme.background};
    text-align: center;

    .species-label {
        ${tinyUppercaseLabel};
        color: ${(p) => p.theme.mutedText};
        margin-bottom: 4px;
    }

    h3 {
        padding-top: 0.5rem;
        font-size: ${typography.sizes.medium};
        font-weight: ${typography.weights.bold};
        color: ${(p) => p.theme.text};
        margin: 0;
        line-height: 1.3;
    }
`;

export const CardImageStage = styled.div<{ $height?: string }>`
    height: ${(p) => p.$height ?? '260px'};
    background: ${(p) => p.theme.background};
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    position: relative;
    container-type: size;
`;

export const BarBg = styled.div`
    height: 6px;
    background: ${(p) => p.theme.background};
    border-radius: 10px;
    overflow: hidden;
`;

export const BarFill = styled.div<{ $width: number; $color?: string }>`
    height: 100%;
    width: ${(p) => p.$width}%;
    background: ${(p) => p.$color ?? '#5d7356'};
    transition: width 0.8s ease-in-out;
`;

export const ProgressFooter = styled.div<{
    $gap?: string;
    $pushDown?: boolean;
}>`
    padding: 1.25rem;
    background: ${(p) => p.theme.cardBg};
    display: flex;
    flex-direction: column;
    gap: ${(p) => p.$gap ?? '1rem'};
    ${(p) => p.$pushDown && 'margin-top: auto;'}
`;
