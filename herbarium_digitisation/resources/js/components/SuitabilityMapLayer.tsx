import React, { useEffect, useRef } from 'react';
import styled from 'styled-components';
import { useMap } from 'react-leaflet';
import { typography } from '@/styles/shared';

export type SuitabilityLayerKey = 'continuous' | 'binaryTss' | 'binaryRoc' | 'uncertainty';

export interface SuitabilityBounds {
    west: number;
    south: number;
    east: number;
    north: number;
}

interface UrlSet {
    continuous: string | null;
    binaryTss: string | null;
    binaryRoc: string | null;
    uncertainty: string | null;
}

export interface SuitabilityDistribution {
    bounds: SuitabilityBounds;
    metrics: Record<string, any> | null;
    ensembleAuc: number | null;
    ensembleTss: number | null;
    urls: { tif: UrlSet };
}

interface SuitabilityMapLayerProps {
    distribution: SuitabilityDistribution;
    layer: SuitabilityLayerKey;
    opacity?: number;
}

export const LAYER_LABELS: Record<SuitabilityLayerKey, string> = {
    continuous: 'Continuous Suitability',
    binaryTss: 'Binary (TSS threshold)',
    binaryRoc: 'Binary (ROC threshold)',
    uncertainty: 'Uncertainty (CV)',
};

// Compact approximations of R's hcl.colors("Viridis") / hcl.colors("Inferno")
// palettes, so the raw single-band .tif rendered here is colorized instead of
// georaster-layer-for-leaflet's grayscale default for un-colored single-band
// rasters.
const VIRIDIS_STOPS = ['#440154', '#482878', '#3e4a89', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725'];
const INFERNO_STOPS = ['#000004', '#1b0c41', '#4a0c6b', '#781c6d', '#a52c60', '#cf4446', '#ed6925', '#fb9a06', '#f7d03c', '#fcffa4'];
// Low uncertainty -> bright, high uncertainty -> dark (matches the pipeline's
// original hcl.colors(n, "Inferno", rev = TRUE) choice for this layer).
const INFERNO_STOPS_REV = [...INFERNO_STOPS].reverse();
// Uncertainty (CV) has no fixed 0-1 range (data-driven min/max per raster) --
// approximated here with a fixed display ceiling rather than plumbing each
// raster's actual max through the API.
const UNCERTAINTY_DISPLAY_MAX = 1.5;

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

function colorForLayer(layer: SuitabilityLayerKey, value: number): string | null {
    if (value === null || value === undefined || Number.isNaN(value)) return null;
    if (layer === 'continuous') return interpolateStops(VIRIDIS_STOPS, value);
    if (layer === 'uncertainty') return interpolateStops(INFERNO_STOPS_REV, value / UNCERTAINTY_DISPLAY_MAX);
    return value >= 0.5 ? 'rgb(34,139,34)' : 'rgb(217,217,217)'; // binaryTss / binaryRoc: forestgreen / grey85
}

// Categorical binary rasters resample nearest-neighbour (keeps exact 0/1
// values); continuous/uncertainty use bilinear for a smoother surface.
function resampleMethodForLayer(layer: SuitabilityLayerKey): 'bilinear' | 'nearest' {
    return layer === 'binaryTss' || layer === 'binaryRoc' ? 'nearest' : 'bilinear';
}

// Renders one suitability layer as a client-side GeoTIFF overlay (the winner
// of the PNG-overlay / client-GeoTIFF / tile-pyramid rendering comparison --
// PNG misaligned with the basemap due to ImageOverlay's lack of
// reprojection, tiles were slower due to per-tile Laravel proxy overhead).
// Takes bounds/URLs as props only and never constructs its own MapContainer,
// so it can be nested inside an existing Leaflet map (map.tsx,
// plantdetail.tsx) or wrapped in a dedicated one (speciesdistribution.tsx).
export default function SuitabilityMapLayer({ distribution, layer, opacity = 0.75 }: SuitabilityMapLayerProps) {
    const map = useMap();
    const layerRef = useRef<any>(null);
    const requestIdRef = useRef(0);
    const url = distribution.urls.tif[layer];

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
            const [{ default: parseGeoraster }, { default: GeoRasterLayer }] = await Promise.all([
                import('georaster'),
                import('georaster-layer-for-leaflet'),
            ]);
            const response = await fetch(url);
            const arrayBuffer = await response.arrayBuffer();
            const georaster = await parseGeoraster(arrayBuffer);
            // A newer layer/opacity/url change started while this fetch was in
            // flight -- discard this result rather than adding a stale layer.
            if (requestId !== requestIdRef.current) return;

            const georasterLayer = new GeoRasterLayer({
                georaster,
                opacity,
                resolution: 256,
                caching: false,
                resampleMethod: resampleMethodForLayer(layer),
                pixelValuesToColorFn: (values: number[]) => colorForLayer(layer, values[0]),
            });
            georasterLayer.addTo(map);
            layerRef.current = georasterLayer;
        })();
    }, [url, opacity, layer, map]);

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

// Mirrors the R pipeline's legend conventions (terra::plot's auto colorbar
// for continuous/uncertainty rasters -- 08_generate_color_previews.R --
// and the grey85/forestgreen categorical legend for binary rasters), so the
// web legend reads as the same colorbar/range the QA plots show, built from
// the exact stops colorForLayer() uses to render the raster.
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
    opacity: 0.75;
    font-variant-numeric: tabular-nums;
`;

const CategoryRow = styled.div`
    display: flex;
    align-items: center;
    gap: 1rem;
`;

const CategoryItem = styled.span<{ $background: string }>`
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;

    &::before {
        content: '';
        display: inline-block;
        width: 12px;
        height: 12px;
        border-radius: 3px;
        background: ${(props) => props.$background};
        flex-shrink: 0;
    }
`;

function gradientCss(stops: string[]): string {
    return `linear-gradient(to right, ${stops.join(', ')})`;
}

export function SuitabilityLegend({
    layer,
    metrics,
}: {
    layer: SuitabilityLayerKey;
    metrics?: Record<string, any> | null;
}) {
    const title = LAYER_LABELS[layer];

    if (layer === 'binaryTss' || layer === 'binaryRoc') {
        return (
            <LegendWrap>
                <LegendTitle>{title}</LegendTitle>
                <CategoryRow>
                    <CategoryItem $background="rgb(217,217,217)">Unsuitable</CategoryItem>
                    <CategoryItem $background="rgb(34,139,34)">Suitable</CategoryItem>
                </CategoryRow>
            </LegendWrap>
        );
    }

    const isUncertainty = layer === 'uncertainty';
    const stops = isUncertainty ? INFERNO_STOPS_REV : VIRIDIS_STOPS;
    // Uncertainty has no fixed range -- use this species' actual max CV from
    // the pipeline's summary metrics, same as terra::plot's auto-scaled axis.
    const max = isUncertainty ? metrics?.ensemble?.max_cv ?? UNCERTAINTY_DISPLAY_MAX : 1;

    return (
        <LegendWrap>
            <LegendTitle>{title}</LegendTitle>
            <GradientBar $background={gradientCss(stops)} />
            <TickRow>
                <span>0</span>
                <span>{(max / 2).toFixed(isUncertainty ? 2 : 1)}</span>
                <span>{max.toFixed(isUncertainty ? 2 : 1)}</span>
            </TickRow>
        </LegendWrap>
    );
}
