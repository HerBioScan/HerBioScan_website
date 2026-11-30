import { render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { describe, expect, it } from 'vitest';
import { LoadingIndicator, LoadingOverlay, LoadingSkeleton, LoadingSpinner } from '@/components/loading-indicator';
import { I18nProvider } from '@/lib/i18n';
import { lightTheme } from '@/themes/theme';

const wrap = (ui: React.ReactNode) =>
    render(
        <ThemeProvider theme={lightTheme}>
            <I18nProvider>{ui}</I18nProvider>
        </ThemeProvider>,
    );

describe('LoadingIndicator', () => {
    it.each(['page', 'section', 'inline'] as const)('announces itself as a status (%s)', (variant) => {
        wrap(<LoadingIndicator variant={variant} />);
        const status = screen.getByRole('status');
        expect(status).toHaveAttribute('aria-live', 'polite');
        expect(status).toHaveTextContent('Loading…');
    });

    it('shows a specific label when given one', () => {
        wrap(<LoadingIndicator label="Loading jobs..." />);
        expect(screen.getByRole('status')).toHaveTextContent('Loading jobs...');
    });

    it('hides the decorative ring from assistive tech', () => {
        const { container } = wrap(<LoadingIndicator />);
        expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
    });

    it('is a labelled status when only the ring is used', () => {
        wrap(<LoadingSpinner />);
        expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument();
    });

    it('overlay does not intercept clicks meant for what is underneath', () => {
        const { container } = wrap(<LoadingOverlay />);
        expect(screen.getByRole('status')).toBeInTheDocument();
        const overlay = container.firstElementChild as HTMLElement;
        expect(getComputedStyle(overlay).pointerEvents).toBe('none');
    });

    it('skeleton is hidden from assistive tech', () => {
        const { container } = wrap(<LoadingSkeleton $height="2rem" />);
        expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    });
});
