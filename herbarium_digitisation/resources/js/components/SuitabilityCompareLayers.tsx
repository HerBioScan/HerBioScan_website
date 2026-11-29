import { useCallback, useEffect, useRef, useState } from 'react';
import { useMap } from 'react-leaflet';
import SuitabilityMapLayer, {
    LayerStatus,
    SuitabilityDistribution,
    colorForChange,
    loadGeoRaster,
} from '@/components/SuitabilityMapLayer';
import { attachLandMask } from '@/lib/leafletLandMask';

// Suitability values are 0-1; anything outside this is NoData (e.g. a large
// negative float) and must not be turned into a colour.
const isValidSuitability = (v: unknown): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1.5;

// Future - current suitability, drawn as one layer. georaster-layer-for-leaflet
// hands pixelValuesToColorFn one value per raster and tracks each raster's own
// extent, so the current and scenario rasters (same grid, slightly different
// extents) need no resampling.
export function ChangeMapLayer({
    currentUrl,
    scenarioUrl,
    opacity = 0.85,
    landMasked,
    onStatus,
}: {
    currentUrl: string | null;
    scenarioUrl: string | null;
    opacity?: number;
    landMasked?: boolean;
    onStatus?: (status: LayerStatus) => void;
}) {
    const map = useMap();
    const layerRef = useRef<any>(null);
    const requestIdRef = useRef(0);
    const statusRef = useRef(onStatus);
    useEffect(() => {
        statusRef.current = onStatus;
    });

    useEffect(() => {
        const requestId = ++requestIdRef.current;
        if (!currentUrl || !scenarioUrl) {
            statusRef.current?.('ready');
            return;
        }
        statusRef.current?.('loading');

        if (layerRef.current) {
            map.removeLayer(layerRef.current);
            layerRef.current = null;
        }

        (async () => {
            const [current, scenario, { default: GeoRasterLayer }] =
                await Promise.all([
                    loadGeoRaster(currentUrl),
                    loadGeoRaster(scenarioUrl),
                    import('georaster-layer-for-leaflet'),
                ]);
            if (requestId !== requestIdRef.current) return;

            const layer = new GeoRasterLayer({
                georasters: [current, scenario],
                opacity,
                resolution: 256,
                caching: false,
                resampleMethod: 'nearest',
                pixelValuesToColorFn: (values: number[]) => {
                    const [cur, fut] = values;
                    if (!isValidSuitability(cur) || !isValidSuitability(fut))
                        return null;
                    return colorForChange(fut - cur);
                },
            });
            if (landMasked) attachLandMask(layer, map);
            layer.once('load', () => {
                if (requestId === requestIdRef.current) statusRef.current?.('ready');
            });
            layer.addTo(map);
            layerRef.current = layer;
        })().catch(() => {
            if (requestId === requestIdRef.current) statusRef.current?.('error');
        });
    }, [currentUrl, scenarioUrl, opacity, map, landMasked]);

    useEffect(() => {
        return () => {
            requestIdRef.current++;
            if (layerRef.current) {
                map.removeLayer(layerRef.current);
                layerRef.current = null;
            }
        };
    }, [map]);

    return null;
}

const LEFT_PANE = 'suitabilitySwipeLeft';
const RIGHT_PANE = 'suitabilitySwipeRight';

// Current climate on the left of a divider, the chosen scenario on the right.
// Each side is drawn into its own Leaflet pane and the panes are clipped at
// the divider (the leaflet-side-by-side technique). `position` is the divider
// as a fraction (0-1) of the map's width; the draggable handle itself lives in
// the page, outside the map, so dragging it never pans the map.
export function SwipeCompareLayer({
    distribution,
    scenarioName,
    position,
    landMasked,
    onStatus,
}: {
    distribution: SuitabilityDistribution;
    scenarioName: string;
    position: number;
    landMasked?: boolean;
    onStatus?: (status: LayerStatus) => void;
}) {
    const map = useMap();
    // Both sides must be drawn before the compare view is ready.
    const sides = useRef<Record<string, LayerStatus>>({ left: 'loading', right: 'loading' });
    const onStatusRef = useRef(onStatus);
    useEffect(() => {
        onStatusRef.current = onStatus;
    });
    const reportSide = useCallback(
        (side: 'left' | 'right') => (status: LayerStatus) => {
            sides.current[side] = status;
            const all = Object.values(sides.current);
            onStatusRef.current?.(all.includes('error') ? 'error' : all.includes('loading') ? 'loading' : 'ready');
        },
        [],
    );
    const left = useCallback((s: LayerStatus) => reportSide('left')(s), [reportSide]);
    const right = useCallback((s: LayerStatus) => reportSide('right')(s), [reportSide]);
    const [ready, setReady] = useState(false);
    const positionRef = useRef(position);
    positionRef.current = position;

    const updateClip = useCallback(() => {
        const left = map.getPane(LEFT_PANE);
        const right = map.getPane(RIGHT_PANE);
        if (!left || !right) return;
        const size = map.getSize();
        const nw = map.containerPointToLayerPoint([0, 0]);
        const se = map.containerPointToLayerPoint(size);
        const splitX = map.containerPointToLayerPoint([
            size.x * positionRef.current,
            0,
        ]).x;
        left.style.clip = `rect(${nw.y}px, ${splitX}px, ${se.y}px, ${nw.x}px)`;
        right.style.clip = `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${splitX}px)`;
    }, [map]);

    useEffect(() => {
        const left = map.getPane(LEFT_PANE) ?? map.createPane(LEFT_PANE);
        const right = map.getPane(RIGHT_PANE) ?? map.createPane(RIGHT_PANE);
        left.style.zIndex = '250';
        right.style.zIndex = '251';
        setReady(true);
        return () => {
            left.style.clip = '';
            right.style.clip = '';
        };
    }, [map]);

    useEffect(() => {
        updateClip();
    }, [position, ready, updateClip]);

    useEffect(() => {
        map.on('move zoom resize viewreset', updateClip);
        return () => {
            map.off('move zoom resize viewreset', updateClip);
        };
    }, [map, updateClip]);

    if (!ready) return null;

    return (
        <>
            <SuitabilityMapLayer
                distribution={distribution}
                pane={LEFT_PANE}
                landMasked={landMasked}
                onStatus={left}
            />
            <SuitabilityMapLayer
                distribution={distribution}
                scenarioName={scenarioName}
                pane={RIGHT_PANE}
                landMasked={landMasked}
                onStatus={right}
            />
        </>
    );
}
