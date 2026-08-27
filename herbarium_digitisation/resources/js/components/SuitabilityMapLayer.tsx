import React, { useEffect, useRef } from 'react';
import styled from 'styled-components';
import { useMap } from 'react-leaflet';
import { typography } from '@/styles/shared';

export interface SuitabilityBounds {
    west: number;
    south: number;
    east: number;
    north: number;
}

export interface SuitabilityDistribution {
    bounds: SuitabilityBounds;
    urls: { tif: { continuous: string | null } };
}

interface SuitabilityMapLayerProps {
    distribution: SuitabilityDistribution;
    opacity?: number;
}

// Compact approximation of R's hcl.colors("Viridis") palette, so the raw
// single-band .tif rendered here is colorized instead of
// georaster-layer-for-leaflet's grayscale default for un-colored single-band
// rasters.
const VIRIDIS_STOPS = [
    '#440154',
    '#482878',
    '#3e4a89',
    '#31688e',
    '#26828e',
    '#1f9e89',
    '#35b779',
    '#6ece58',
    '#b5de2b',
    '#fde725',
];

function hexToRgb(hex: string): [number, number, number] {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function interpolateStops(stops: string[], t: number): string {
    const clamped = Math.min(1, Math.max(0, t));
    const scaled = clamped * (stops.length - 1);
    const i = Math.floor(scaled);
    const frac = scaled - i;
    const [r1, g1, b1] = hexToRgb(stops[i]);
    const [r2, g2, b2] = hexToRgb(stops[Math.min(i + 1, stops.length - 1)]);
    const r = Math.round(r1 + (r2 - r1) * frac);
    const g = Math.round(g1 + (g2 - g1) * frac);
    const b = Math.round(b1 + (b2 - b1) * frac);
    return `rgb(${r},${g},${b})`;
}

function colorForContinuous(value: number): string | null {
    if (value === null || value === undefined || Number.isNaN(value))
        return null;
    return interpolateStops(VIRIDIS_STOPS, value);
}

// Renders the continuous suitability layer as a client-side GeoTIFF overlay
// (the winner of the PNG-overlay / client-GeoTIFF / tile-pyramid rendering
// comparison -- PNG misaligned with the basemap due to ImageOverlay's lack of
// reprojection, tiles were slower due to per-tile Laravel proxy overhead).
// Takes bounds/URLs as props only and never constructs its own MapContainer,
// so it can be nested inside an existing Leaflet map (plantdetail.tsx) or
// wrapped in a dedicated one (speciesdistribution.tsx).
export default function SuitabilityMapLayer({
    distribution,
    opacity = 0.75,
}: SuitabilityMapLayerProps) {
    const map = useMap();
    const layerRef = useRef<any>(null);
    const requestIdRef = useRef(0);
    const url = distribution.urls.tif.continuous;

    useEffect(() => {
        if (!url) return;
        const requestId = ++requestIdRef.current;

        // Remove the previous layer synchronously, immediately -- don't wait for
        // the new one to finish loading (~seconds, since it decodes a full
        // GeoTIFF client-side). Waiting for unmount-driven cleanup left a window
        // where the old layer's tiles were still visible underneath the newly
        // selected one, showing up as colors flickering between layers.
        if (layerRef.current) {
            map.removeLayer(layerRef.current);
            layerRef.current = null;
        }

        (async () => {
            const [{ default: parseGeoraster }, { default: GeoRasterLayer }] =
                await Promise.all([
                    import('georaster'),
                    import('georaster-layer-for-leaflet'),
                ]);
            const response = await fetch(url);
            const arrayBuffer = await response.arrayBuffer();
            const georaster = await parseGeoraster(arrayBuffer);
            // A newer opacity/url change started while this fetch was in
            // flight -- discard this result rather than adding a stale layer.
            if (requestId !== requestIdRef.current) return;

            const georasterLayer = new GeoRasterLayer({
                georaster,
                opacity,
                resolution: 256,
                caching: false,
                resampleMethod: 'bilinear',
                pixelValuesToColorFn: (values: number[]) =>
                    colorForContinuous(values[0]),
            });
            georasterLayer.addTo(map);
            layerRef.current = georasterLayer;
        })();
    }, [url, opacity, map]);

    // Final cleanup only on actual unmount.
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

// Mirrors the R pipeline's legend conventions (terra::plot's auto colorbar --
// 08_generate_color_previews.R), so the web legend reads as the same
// colorbar/range the QA plots show, built from the exact stops
// colorForContinuous() uses to render the raster.
const LegendWrap = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    font-size: ${typography.sizes.small};
    min-width: 170px;
`;

const LegendTitle = styled.span`
    font-weight: 700;
`;

const GradientBar = styled.div<{ $background: string }>`
    height: 10px;
    border-radius: 4px;
    background: ${(props) => props.$background};
`;

const TickRow = styled.div`
    display: flex;
    justify-content: space-between;
    font-variant-numeric: tabular-nums;
`;

const TickItem = styled.div<{ $align: 'start' | 'center' | 'end' }>`
    display: flex;
    flex-direction: column;
    align-items: ${(props) =>
        props.$align === 'start'
            ? 'flex-start'
            : props.$align === 'end'
              ? 'flex-end'
              : 'center'};
    gap: 0.15rem;
    opacity: 0.75;
`;

const TickValue = styled.span`
    line-height: 1;
`;

const TickLabel = styled.span`
    font-size: 0.75em;
    line-height: 1;
    text-transform: uppercase;
    letter-spacing: 0.03em;
`;

function gradientCss(stops: string[]): string {
    return `linear-gradient(to right, ${stops.join(', ')})`;
}

export function SuitabilityLegend() {
    return (
        <LegendWrap>
            <LegendTitle>Continuous Suitability</LegendTitle>
            <GradientBar $background={gradientCss(VIRIDIS_STOPS)} />
            <TickRow>
                <TickItem $align="start">
                    <TickValue>0</TickValue>
                    <TickLabel>Low</TickLabel>
                </TickItem>
                <TickItem $align="center">
                    <TickValue>0.5</TickValue>
                    <TickLabel>Moderate</TickLabel>
                </TickItem>
                <TickItem $align="end">
                    <TickValue>1.0</TickValue>
                    <TickLabel>High</TickLabel>
                </TickItem>
            </TickRow>
        </LegendWrap>
    );
}
