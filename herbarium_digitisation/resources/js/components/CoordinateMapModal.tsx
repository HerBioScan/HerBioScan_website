import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import type { Layer } from 'leaflet';
import { X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
    GeoJSON,
    MapContainer,
    Marker,
    Pane,
    ZoomControl,
    useMap,
    useMapEvents,
} from 'react-leaflet';
import styled from 'styled-components';
import { feature } from 'topojson-client';
import worldCountries from 'world-atlas/countries-50m.json';
import worldLand from 'world-atlas/land-50m.json';
import { useTranslation } from '@/lib/i18n';
import { PrimaryButton, typography } from '@/styles/shared';

// Same bundled offline basemap data as map.tsx's LocalBasemap (no tile
// server, no external API, works with zero internet) - computed once at
// module load. This file only loads once CoordinatePicker's popup is
// actually opened (see that component's React.lazy() of this one), so the
// cost of these two GeoJSON conversions never hits a page that never opens it.
const landGeoJSON = feature(
    worldLand as any,
    (worldLand as any).objects.land,
) as any;
const countriesGeoJSON = feature(
    worldCountries as any,
    (worldCountries as any).objects.countries,
) as any;

const WORLD_BOUNDS: L.LatLngBoundsExpression = [
    [-85, -180],
    [85, 180],
];

// Default view when there's no existing point yet: Peninsular Malaysia and
// the surrounding region, matching this app's primary collection area (same
// rough framing as map.tsx's SEA_BOUNDS default).
const DEFAULT_CENTER: L.LatLngExpression = [4.2, 108.5];
const DEFAULT_ZOOM = 5;
const PINNED_ZOOM = 9;

// Plain divIcon (CSS/SVG, no image file) rather than Leaflet's default
// marker - same reasoning as SpecimenMarker.tsx's createLeafIcon: no bundled
// asset path to get wrong, and it keeps this fully self-contained offline.
const pinIcon = L.divIcon({
    html: `
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter: drop-shadow(0px 2px 3px rgba(0,0,0,0.35));">
      <path d="M12 2C7.58 2 4 5.58 4 10C4 15.25 12 22 12 22C12 22 20 15.25 20 10C20 5.58 16.42 2 12 2Z" fill="#c08a2e"/>
      <circle cx="12" cy="10" r="3.4" fill="#ffffff"/>
    </svg>
  `,
    className: 'coordinate-picker-pin',
    iconSize: [28, 28],
    iconAnchor: [14, 28],
});

const ModalOverlay = styled.div`
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.4);
    backdrop-filter: blur(2px);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
    padding: 1rem;
`;

const ModalContent = styled.div`
    background: ${(p) => p.theme.cardBg || '#ffffff'};
    padding: 1.5rem;
    border-radius: 1.25rem;
    width: 100%;
    max-width: 720px;
    display: flex;
    flex-direction: column;
    box-shadow:
        0 20px 25px -5px rgba(0, 0, 0, 0.1),
        0 10px 10px -5px rgba(0, 0, 0, 0.04);
`;

const ModalHeader = styled.div`
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 1rem;

    h3 {
        margin: 0;
        font-size: ${typography.sizes.medium};
        color: ${(p) => p.theme.text};
    }
`;

const CloseButton = styled.button`
    background: transparent;
    border: none;
    cursor: pointer;
    color: ${(p) => p.theme.mutedText};
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0.3rem;
    border-radius: 0.5rem;

    &:hover {
        color: ${(p) => p.theme.text};
        background: ${(p) => p.theme.mutedText}20;
    }
`;

const MapWrap = styled.div`
    position: relative;
    height: min(60vh, 480px);
    min-height: 320px;
    border-radius: 0.75rem;
    overflow: hidden;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;

    .leaflet-container {
        font-family: inherit;
        cursor: crosshair;
    }

    /* Plain floating text, not Leaflet's default speech-bubble tooltip box -
       see Basemap()'s per-country bindTooltip(). */
    .coordinate-picker-country-label {
        background: transparent;
        border: none;
        box-shadow: none;
        padding: 0;
        margin: 0;
        font-weight: 700;
        font-size: 0.68rem;
        letter-spacing: 0.02em;
        color: #4a4a4a;
        text-shadow:
            0 1px 0 rgba(255, 255, 255, 0.85),
            0 -1px 0 rgba(255, 255, 255, 0.85),
            1px 0 0 rgba(255, 255, 255, 0.85),
            -1px 0 0 rgba(255, 255, 255, 0.85);
        pointer-events: none;
    }

    .coordinate-picker-country-label::before {
        display: none;
    }
`;

const InfoBoxRow = styled.div`
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin-top: 0.75rem;
`;

const InfoBox = styled.div`
    background: ${(p) => p.theme.cardBg};
    border: 1px solid ${(p) => p.theme.mutedText}40;
    border-radius: 0.5rem;
    padding: 0.35rem 0.6rem;
    font-family: monospace;
    font-size: ${typography.sizes.small};
    color: ${(p) => p.theme.text};
    white-space: nowrap;
`;

const InstructionsText = styled.p`
    margin: 0.5rem 0 0;
    font-size: ${typography.sizes.small};
    color: ${(p) => p.theme.mutedText};
`;

const ModalFooter = styled.div`
    display: flex;
    justify-content: flex-end;
    margin-top: 1.25rem;
`;

const DoneButton = styled(PrimaryButton)`
    padding: 0.6rem 1.4rem;
    font-size: ${typography.sizes.small};
`;

function ClickToPlacePin({
    onPick,
}: {
    onPick: (lat: number, lng: number) => void;
}) {
    useMapEvents({
        click(e) {
            onPick(e.latlng.lat, e.latlng.lng);
        },
    });
    return null;
}

// Reports the lat/lng under the cursor up to the parent (which renders the
// floating HoverBox outside the map, since Leaflet panes clip to the map's
// own bounds and a hook like useMapEvents only works inside MapContainer).
function HoverTracker({
    onHover,
}: {
    onHover: (point: { lat: number; lng: number } | null) => void;
}) {
    useMapEvents({
        mousemove(e) {
            onHover({ lat: e.latlng.lat, lng: e.latlng.lng });
        },
        mouseout() {
            onHover(null);
        },
    });
    return null;
}

// Leaflet's own dragging handler is left-button-only, but this picker needs
// the left click free for "drop a pin" - so dragging starts disabled (see
// MapContainer's `dragging={false}` below) and this re-implements panning
// on the right mouse button instead, working directly on the map's DOM
// container rather than through Leaflet's handler classes.
function RightDragPan() {
    const map = useMap();

    useEffect(() => {
        const container = map.getContainer();
        let panning = false;
        let lastPoint: L.Point | null = null;

        const onContextMenu = (e: MouseEvent) => {
            e.preventDefault();
        };
        const onMouseDown = (e: MouseEvent) => {
            if (e.button !== 2) return;
            panning = true;
            lastPoint = new L.Point(e.clientX, e.clientY);
            container.style.cursor = 'grabbing';
        };
        const onMouseMove = (e: MouseEvent) => {
            if (!panning || !lastPoint) return;
            const point = new L.Point(e.clientX, e.clientY);
            map.panBy(lastPoint.subtract(point), { animate: false });
            lastPoint = point;
        };
        const stopPanning = () => {
            panning = false;
            lastPoint = null;
            container.style.cursor = '';
        };

        container.addEventListener('contextmenu', onContextMenu);
        container.addEventListener('mousedown', onMouseDown);
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', stopPanning);

        return () => {
            container.removeEventListener('contextmenu', onContextMenu);
            container.removeEventListener('mousedown', onMouseDown);
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', stopPanning);
        };
    }, [map]);

    return null;
}

// A country's lat/lng bounding-box area (very roughly - good enough for "is
// this country big enough on screen to be worth labelling", not an actual
// projected area) - skips tiny nations/city-states so the label layer
// doesn't turn into unreadable overlapping text at a wide zoom.
const MIN_LABEL_BBOX_DEGREES_SQUARED = 2;

function labelEachCountry(feature: any, layer: Layer) {
    const name = feature?.properties?.name;
    if (!name || !('getBounds' in layer)) return;

    const bounds = (layer as L.Polygon).getBounds();
    const area =
        (bounds.getNorth() - bounds.getSouth()) * (bounds.getEast() - bounds.getWest());
    if (area < MIN_LABEL_BBOX_DEGREES_SQUARED) return;

    layer.bindTooltip(name, {
        permanent: true,
        direction: 'center',
        className: 'coordinate-picker-country-label',
        interactive: false,
    });
}

function Basemap() {
    return (
        <Pane name="coordinatePickerBasemap" style={{ zIndex: 350 }}>
            <GeoJSON
                data={landGeoJSON}
                style={{
                    fillColor: '#d4e6c3',
                    fillOpacity: 1,
                    color: '#8fb08f',
                    weight: 0.5,
                }}
                interactive={false}
            />
            <GeoJSON
                data={countriesGeoJSON}
                style={{
                    fillColor: 'transparent',
                    fillOpacity: 0,
                    color: '#5a7a5a',
                    weight: 1,
                }}
                interactive={false}
                onEachFeature={labelEachCountry}
            />
        </Pane>
    );
}

export type CoordinateMapModalProps = {
    lat: number | null;
    lng: number | null;
    onPick: (lat: number, lng: number) => void;
    onClose: () => void;
};

// The actual offline map, shown as a pop-out dialog from CoordinatePicker
// rather than baked inline into the form - lets it be much bigger (easier
// to place a precise pin) without pushing the rest of the structured-fields
// form down every time it's rendered.
export function CoordinateMapModal({
    lat,
    lng,
    onPick,
    onClose,
}: CoordinateMapModalProps) {
    const { t } = useTranslation();
    const hasPoint = lat !== null && lng !== null;
    const center = useMemo<L.LatLngExpression>(
        () => (hasPoint ? [lat as number, lng as number] : DEFAULT_CENTER),
        [hasPoint, lat, lng],
    );
    const [hover, setHover] = useState<{ lat: number; lng: number } | null>(
        null,
    );

    return (
        <ModalOverlay onClick={onClose}>
            <ModalContent onClick={(e) => e.stopPropagation()}>
                <ModalHeader>
                    <h3>{t('annotate.editor.coordinateMap.title')}</h3>
                    <CloseButton
                        type="button"
                        onClick={onClose}
                        aria-label={t('annotate.editor.coordinateMap.done')}
                    >
                        <X size={18} />
                    </CloseButton>
                </ModalHeader>

                <MapWrap>
                    <MapContainer
                        center={center}
                        zoom={hasPoint ? PINNED_ZOOM : DEFAULT_ZOOM}
                        zoomControl={false}
                        scrollWheelZoom
                        dragging={false}
                        maxBounds={WORLD_BOUNDS}
                        maxBoundsViscosity={1.0}
                        minZoom={2}
                        style={{ height: '100%', width: '100%' }}
                    >
                        <ZoomControl position="topright" />
                        <Basemap />
                        <RightDragPan />
                        <HoverTracker onHover={setHover} />
                        <ClickToPlacePin onPick={onPick} />
                        {hasPoint && (
                            <Marker
                                position={[lat as number, lng as number]}
                                icon={pinIcon}
                            />
                        )}
                    </MapContainer>
                </MapWrap>

                <InfoBoxRow>
                    <InfoBox>
                        {hover
                            ? `${t('annotate.editor.coordinateMap.hoverLabel')} ${hover.lat.toFixed(5)}, ${hover.lng.toFixed(5)}`
                            : t('annotate.editor.coordinateMap.hoverPlaceholder')}
                    </InfoBox>
                    <InfoBox>
                        {hasPoint
                            ? `${t('annotate.editor.coordinateMap.pickedLabel')} ${(lat as number).toFixed(5)}, ${(lng as number).toFixed(5)}`
                            : t('annotate.editor.coordinateMap.pickedPlaceholder')}
                    </InfoBox>
                </InfoBoxRow>

                <InstructionsText>
                    {t('annotate.editor.coordinateMap.instructions')}
                </InstructionsText>

                <ModalFooter>
                    <DoneButton type="button" onClick={onClose}>
                        {t('annotate.editor.coordinateMap.done')}
                    </DoneButton>
                </ModalFooter>
            </ModalContent>
        </ModalOverlay>
    );
}

export default CoordinateMapModal;
