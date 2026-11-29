import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { describe, expect, it } from 'vitest';
import { SpecimenPreview } from '@/components/specimen-preview';
import { I18nProvider } from '@/lib/i18n';
import { lightTheme } from '@/themes/theme';

const wrap = (ui: React.ReactNode) =>
    render(
        <ThemeProvider theme={lightTheme}>
            <I18nProvider>{ui}</I18nProvider>
        </ThemeProvider>,
    );

const PLACEHOLDER = 'data:image/svg+xml';

describe('SpecimenPreview', () => {
    it('shows the first source with alt text naming the species, lazy-loaded', () => {
        wrap(<SpecimenPreview sources={['https://img.test/a.jpg']} name="Dipterocarpus alatus" />);
        const img = screen.getByRole('img', { name: 'Herbarium specimen of Dipterocarpus alatus' });
        expect(img).toHaveAttribute('src', 'https://img.test/a.jpg');
        expect(img).toHaveAttribute('loading', 'lazy');
    });

    it('skips empty and null sources', () => {
        wrap(<SpecimenPreview sources={[null, '', '  ', 'https://img.test/b.jpg']} name="X y" />);
        expect(screen.getByRole('img')).toHaveAttribute('src', 'https://img.test/b.jpg');
    });

    it('moves to the next source when one fails to load', () => {
        wrap(<SpecimenPreview sources={['https://img.test/broken.jpg', 'https://img.test/sample.jpg']} name="X y" />);
        fireEvent.error(screen.getByRole('img'));
        expect(screen.getByRole('img')).toHaveAttribute('src', 'https://img.test/sample.jpg');
    });

    it('falls back to the placeholder, with matching alt text, when every source fails', () => {
        wrap(<SpecimenPreview sources={['https://img.test/1.jpg', 'https://img.test/2.jpg']} name="Dipterocarpus alatus" />);
        fireEvent.error(screen.getByRole('img'));
        fireEvent.error(screen.getByRole('img'));
        const img = screen.getByRole('img', { name: 'No specimen image available for Dipterocarpus alatus' });
        expect(img.getAttribute('src')).toContain(PLACEHOLDER);
    });

    it.each([[[]], [[null]], [['']], [[undefined, null]]])('uses the placeholder when there is nothing to load (%j)', (sources) => {
        wrap(<SpecimenPreview sources={sources} name="X y" />);
        expect(screen.getByRole('img').getAttribute('src')).toContain(PLACEHOLDER);
    });

    it('does not loop if the placeholder itself errors', () => {
        wrap(<SpecimenPreview sources={[]} name="X y" />);
        fireEvent.error(screen.getByRole('img'));
        expect(screen.getByRole('img').getAttribute('src')).toContain(PLACEHOLDER);
    });

    it('shows a loading shimmer until the image has loaded', () => {
        const { container } = wrap(<SpecimenPreview sources={['https://img.test/a.jpg']} name="X y" />);
        expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
        fireEvent.load(screen.getByRole('img'));
        expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
    });

    it('starts again from the first source when it is given a different species', () => {
        const { rerender } = wrap(<SpecimenPreview sources={['https://img.test/a.jpg']} name="A a" />);
        fireEvent.error(screen.getByRole('img'));
        rerender(
            <ThemeProvider theme={lightTheme}>
                <I18nProvider>
                    <SpecimenPreview sources={['https://img.test/b.jpg']} name="B b" />
                </I18nProvider>
            </ThemeProvider>,
        );
        expect(screen.getByRole('img', { name: 'Herbarium specimen of B b' })).toHaveAttribute('src', 'https://img.test/b.jpg');
    });
});
