import { MapPin } from 'lucide-react';
import React, { useState } from 'react';
import styled from 'styled-components';
import { useTranslation } from '@/lib/i18n';
import { PrimaryButton, typography } from '@/styles/shared';

// The actual Leaflet map (+ bundled world-atlas basemap data, ~450KB gzip,
// see CoordinateMapModal.tsx) only loads once the popup below is actually
// opened - this shell (field display + button) is all that's eagerly
// bundled into a page that just renders the coordinates field. Mirrors why
// annotate.tsx itself loads this whole component via React.lazy().
const CoordinateMapModal = React.lazy(() => import('./CoordinateMapModal'));

const Row = styled.div`
    display: flex;
    align-items: center;
    gap: 0.6rem;
`;

const CoordsDisplay = styled.div<{ $empty?: boolean }>`
    flex: 1;
    min-width: 0;
    padding: 0.6rem 0.8rem;
    border-radius: 0.6rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    background: ${(p) => p.theme.cardBg};
    font-family: ${(p) => (p.$empty ? 'inherit' : 'monospace')};
    font-size: ${typography.sizes.small};
    color: ${(p) => (p.$empty ? p.theme.mutedText : p.theme.text)};
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
`;

const PickButton = styled(PrimaryButton)`
    padding: 0.6rem 1rem;
    font-size: ${typography.sizes.small};
    display: flex;
    align-items: center;
    gap: 0.4rem;
    white-space: nowrap;
    flex-shrink: 0;
`;

const LoadingOverlay = styled.div`
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.25);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;

    span {
        background: ${(p) => p.theme.cardBg};
        color: ${(p) => p.theme.mutedText};
        padding: 0.75rem 1.25rem;
        border-radius: 0.75rem;
        font-size: ${typography.sizes.small};
    }
`;

export type CoordinatePickerProps = {
    lat: number | null;
    lng: number | null;
    onPick: (lat: number, lng: number) => void;
};

// A field that shows the currently-picked coordinates (if any) and a button
// that pops out a full offline map (CoordinateMapModal) to drop a pin on,
// instead of either typing lat/lng by hand or baking a map directly into
// the form's line. See that file for the map itself - this component just
// owns the open/closed state and the compact "collapsed" display.
export function CoordinatePicker({ lat, lng, onPick }: CoordinatePickerProps) {
    const { t } = useTranslation();
    const [isOpen, setIsOpen] = useState(false);
    const hasPoint = lat !== null && lng !== null;

    return (
        <>
            <Row>
                <CoordsDisplay $empty={!hasPoint}>
                    {hasPoint
                        ? `${(lat as number).toFixed(5)}, ${(lng as number).toFixed(5)}`
                        : t('annotate.fields.coordinatesEmpty')}
                </CoordsDisplay>
                <PickButton type="button" onClick={() => setIsOpen(true)}>
                    <MapPin size={15} />
                    {t('annotate.fields.coordinatesPick')}
                </PickButton>
            </Row>

            {isOpen && (
                <React.Suspense
                    fallback={
                        <LoadingOverlay>
                            <span>{t('annotate.editor.coordinateMap.title')}…</span>
                        </LoadingOverlay>
                    }
                >
                    <CoordinateMapModal
                        lat={lat}
                        lng={lng}
                        onPick={onPick}
                        onClose={() => setIsOpen(false)}
                    />
                </React.Suspense>
            )}
        </>
    );
}

export default CoordinatePicker;
