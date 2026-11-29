import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from 'styled-components';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearSpecimenCache, SpeciesSpecimenPreview } from '@/components/species-specimen-preview';
import { I18nProvider } from '@/lib/i18n';
import { lightTheme } from '@/themes/theme';

const sheet = (id: number, name = 'Dipterocarpus alatus') => ({
    sheet_id: id,
    plant_id: 2,
    scientific_name: name,
    collector_name: `Collector ${id}`,
    locality: 'Sabah',
    country: 'Malaysia',
    collection_date: '2020-01-0' + id,
    thumbnail_url: null,
});

const renderPreview = () =>
    render(
        <ThemeProvider theme={lightTheme}>
            <I18nProvider>
                <a href="/species/2" data-species-card onClick={() => (window as unknown as { cardClicked: boolean }).cardClicked = true}>
                    <SpeciesSpecimenPreview plantId={2} name="Dipterocarpus alatus" />
                </a>
            </I18nProvider>
        </ThemeProvider>,
    );

const json = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) } as Response);

describe('SpeciesSpecimenPreview', () => {
    beforeEach(() => {
        clearSpecimenCache();
        (window as unknown as { cardClicked: boolean }).cardClicked = false;
    });
    afterEach(() => vi.restoreAllMocks());

    it('click opens the panel, lists that species\' specimens and does not follow the card link', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() => json({ data: [sheet(1), sheet(2)], total: 2 }));
        renderPreview();
        fireEvent.click(screen.getByRole('button', { name: /Preview specimens of Dipterocarpus alatus/ }));

        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(screen.getByRole('status')).toBeInTheDocument(); // loading indicator while the request is out
        await waitFor(() => expect(screen.getAllByTestId('specimen-preview-item')).toHaveLength(2));

        expect(fetchMock).toHaveBeenCalledWith('/api/species/2/specimens', expect.anything());
        expect(screen.queryByRole('status')).toBeNull();
        expect(screen.getByText('Collector 1')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /View all 2 specimens/ })).toHaveAttribute('href', expect.stringContaining('/species?tab=specimens&q=Dipterocarpus%20alatus'));
        expect((window as unknown as { cardClicked: boolean }).cardClicked).toBe(false);
    });

    it('clicks inside the panel do not reach the card', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation(() => json({ data: [sheet(1)], total: 1 }));
        renderPreview();
        fireEvent.click(screen.getByRole('button', { name: /Preview specimens/ }));
        await screen.findByTestId('specimen-preview-item');
        fireEvent.click(screen.getByRole('dialog'));
        expect((window as unknown as { cardClicked: boolean }).cardClicked).toBe(false);
    });

    it('shows an empty state', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation(() => json({ data: [], total: 0 }));
        renderPreview();
        fireEvent.click(screen.getByRole('button', { name: /Preview specimens/ }));
        expect(await screen.findByText('No specimens recorded for this species.')).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /View all/ })).toBeNull();
    });

    it('shows an error and recovers on "Try again"', async () => {
        const fetchMock = vi
            .spyOn(globalThis, 'fetch')
            .mockImplementationOnce(() => json({}, false))
            .mockImplementation(() => json({ data: [sheet(1)], total: 1 }));
        renderPreview();
        fireEvent.click(screen.getByRole('button', { name: /Preview specimens/ }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the specimens.');
        expect(screen.queryByRole('status')).toBeNull(); // no stuck spinner

        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(await screen.findByTestId('specimen-preview-item')).toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('reuses the result: closing and reopening does not fetch again', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() => json({ data: [sheet(1)], total: 1 }));
        renderPreview();
        const button = screen.getByRole('button', { name: /Preview specimens/ });
        fireEvent.click(button);
        await screen.findByTestId('specimen-preview-item');
        fireEvent.click(button); // pinned: click closes
        expect(screen.queryByRole('dialog')).toBeNull();
        fireEvent.click(button);
        await screen.findByTestId('specimen-preview-item');
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('Escape and an outside click close it', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation(() => json({ data: [sheet(1)], total: 1 }));
        renderPreview();
        const button = screen.getByRole('button', { name: /Preview specimens/ });
        fireEvent.click(button);
        await screen.findByTestId('specimen-preview-item');
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.queryByRole('dialog')).toBeNull();

        fireEvent.click(button);
        await screen.findByRole('dialog');
        fireEvent.mouseDown(document.body);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('hovering the card opens it after a short delay and moving into the panel keeps it open', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        vi.spyOn(globalThis, 'fetch').mockImplementation(() => json({ data: [sheet(1)], total: 1 }));
        const { container } = renderPreview();
        const card = container.querySelector('[data-species-card]') as HTMLElement;
        // (React's onMouseEnter is not involved: the card listens natively)
        card.dispatchEvent(new MouseEvent('mouseenter'));
        expect(screen.queryByRole('dialog')).toBeNull();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(250);
        });
        const panel = await screen.findByRole('dialog');

        card.dispatchEvent(new MouseEvent('mouseleave')); // pointer leaves the card...
        fireEvent.mouseEnter(panel); // ...and enters the panel before the close delay ends
        await act(async () => {
            await vi.advanceTimersByTimeAsync(600);
        });
        expect(screen.getByRole('dialog')).toBeInTheDocument();

        fireEvent.mouseLeave(panel); // leaving the panel closes it
        await act(async () => {
            await vi.advanceTimersByTimeAsync(400);
        });
        expect(screen.queryByRole('dialog')).toBeNull();
        vi.useRealTimers();
    });
});
