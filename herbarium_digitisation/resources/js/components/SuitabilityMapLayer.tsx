import React, { useEffect, useRef } from 'react';
import styled from 'styled-components';
import { CircleMarker, useMap } from 'react-leaflet';
import { typography } from '@/styles/shared';

export interface SuitabilityBounds {
    west: number;
    south: number;
    east: number;
    north: number;
}

export interface FutureScenario {
    name: string;
    gcm: string;
    ssp: string;
    period: string;
    url: string | null;
}

export interface SuitabilityDistribution {
    bounds: SuitabilityBounds;
    urls: { tif: { continuous: string | null } };
    occurrencePoints?: [number, number][] | null;
    futureScenarios?: FutureScenario[];
}

// Matches the red used for occurrence points in the R pipeline's own QA plot
// (08_project_current.R's occurrence_over_suitability.png, geom_point(color = "red")).
const OCCURRENCE_POINT_COLOR = '#ff3b30';

interface SuitabilityMapLayerProps {
    distribution: SuitabilityDistribution;
    opacity?: number;
    // When set, renders that future scenario's raster instead of the
    // current-climate layer -- must match a `name` in
    // distribution.futureScenarios. Omit (or leave undefined) for current
    // climate, the default every existing caller (plantdetail.tsx) relies on.
    scenarioName?: string;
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
    scenarioName,
}: SuitabilityMapLayerProps) {
    const map = useMap();
    const layerRef = useRef<any>(null);
    const requestIdRef = useRef(0);
    const url = scenarioName
        ? (distribution.futureScenarios?.find((s) => s.name === scenarioName)
              ?.url ?? null)
        : distribution.urls.tif.continuous;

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

// Small, non-interactive dots marking where the SDM was actually trained on
// real occurrence records -- gives the suitability raster visible evidential
// backing (see the R pipeline's own QA plot, 08_project_current.R). Distinct
// from the clickable herbarium-specimen pins used elsewhere (map.tsx):
// these carry no popup/click handler, just the raw training coordinates.
export function OccurrencePointsLayer({
    points,
}: {
    points: [number, number][];
}) {
    return (
        <>
            {points.map(([lat, lng], i) => (
                <CircleMarker
                    key={`${lat},${lng},${i}`}
                    center={[lat, lng]}
                    radius={3}
                    pathOptions={{
                        color: '#ffffff',
                        weight: 1,
                        fillColor: OCCURRENCE_POINT_COLOR,
                        fillOpacity: 0.8,
                    }}
                    interactive={false}
                />
            ))}
        </>
    );
}

// Mirrors the R pipeline's legend conventions (terra::plot's auto colorbar --
// 08_generate_color_previews.R), so the web legend reads as the same
// colorbar/range the QA plots show, built from the exact stops
// colorForContinuous() uses to render the raster.
const LegendWrap = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    font-size: ${typography.sizes.small};
    min-width: 180px;
`;

const LegendTitle = styled.span`
    font-weight: 700;
    font-size: 0.8em;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: ${(props) => props.theme.mutedText};
`;

const GradientBar = styled.div<{ $background: string }>`
    height: 8px;
    border-radius: 999px;
    background: ${(props) => props.$background};
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.08);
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
    gap: 0.3rem;

    &::before {
        content: '';
        width: 1px;
        height: 4px;
        background: currentColor;
        opacity: 0.35;
    }
`;

const TickValue = styled.span`
    line-height: 1;
    font-weight: 600;
`;

const TickLabel = styled.span`
    font-size: 0.75em;
    line-height: 1;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    opacity: 0.7;
`;

const LegendDivider = styled.div`
    height: 1px;
    background: ${(props) => props.theme.mutedText}30;
`;

const PointLegendRow = styled.div`
    display: flex;
    align-items: center;
    gap: 0.5rem;
`;

const PointSwatch = styled.span`
    width: 9px;
    height: 9px;
    flex: none;
    border-radius: 50%;
    background: ${OCCURRENCE_POINT_COLOR};
    border: 1.5px solid #ffffff;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.15);
`;

function gradientCss(stops: string[]): string {
    return `linear-gradient(to right, ${stops.join(', ')})`;
}

export function SuitabilityLegend({
    title = 'Continuous Suitability',
}: {
    title?: string;
}) {
    return (
        <LegendWrap>
            <LegendTitle>{title}</LegendTitle>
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
            <LegendDivider />
            <PointLegendRow>
                <PointSwatch />
                <TickLabel>Occurrence records</TickLabel>
            </PointLegendRow>
        </LegendWrap>
    );
}
