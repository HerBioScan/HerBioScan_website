import React, { useEffect, useRef } from 'react';
import styled from 'styled-components';
import { CircleMarker, useMap } from 'react-leaflet';
import { typography } from '@/styles/shared';
import { useTranslation } from '@/lib/i18n';
import { attachLandMask } from '@/lib/leafletLandMask';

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

/** What a raster layer reports so the page can tell when the map is really ready. */
export type LayerStatus = 'loading' | 'ready' | 'error';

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
    // Leaflet pane to draw into (used by the swipe-compare view, which clips
    // one pane per side). Omit for the default tile pane.
    pane?: string;
    // Clips each rendered tile to the world-atlas land outline (see
    // lib/leafletLandMask.ts), so this raster's own coastline -- sourced
    // from the R pipeline's CHELSA/WorldClim landmask, not Natural Earth --
    // never extends past a vector basemap drawing that same Natural Earth
    // shape. Only meaningful paired with that vector basemap
    // (speciesdistribution.tsx); leave unset over a real tile basemap
    // (plantdetail.tsx), which has its own accurate coastline already.
    landMasked?: boolean;
    // Called with 'loading' when a raster starts loading, 'ready' once its first
    // view has been drawn (or there is nothing to draw), 'error' if it failed.
    // Stale loads (superseded by a newer url/opacity) never report.
    onStatus?: (status: LayerStatus) => void;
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

export function colorForContinuous(value: number): string | null {
    if (value === null || value === undefined || Number.isNaN(value))
        return null;
    return interpolateStops(VIRIDIS_STOPS, value);
}

// Change map (future - current suitability): diverging red (loss) / blue
// (gain), symmetric around zero. Differences below CHANGE_THRESHOLD are left
// transparent so only real change stands out; CHANGE_CLAMP is where the
// colour saturates (>99% of observed differences fall within it).
export const CHANGE_THRESHOLD = 0.02;
export const CHANGE_CLAMP = 0.3;
export const CHANGE_LOSS_COLOR = '#b2182b';
export const CHANGE_GAIN_COLOR = '#2166ac';
const CHANGE_NEUTRAL_COLOR = '#f7f7f7';

export function colorForChange(diff: number): string | null {
    if (!Number.isFinite(diff) || Math.abs(diff) < CHANGE_THRESHOLD)
        return null;
    const t = Math.min(1, Math.abs(diff) / CHANGE_CLAMP);
    return interpolateStops(
        [
            CHANGE_NEUTRAL_COLOR,
            diff < 0 ? CHANGE_LOSS_COLOR : CHANGE_GAIN_COLOR,
        ],
        t,
    );
}

// Small cache so the compare/change views (which need both the current and a
// scenario raster) don't refetch and re-decode ~40 MB GeoTIFFs that are
// already loaded. Kept to 2 entries: the current raster + the latest scenario.
const GEORASTER_CACHE_MAX = 2;
const georasterCache = new Map<string, Promise<any>>();

export function loadGeoRaster(url: string): Promise<any> {
    const cached = georasterCache.get(url);
    if (cached) {
        georasterCache.delete(url);
        georasterCache.set(url, cached);
        return cached;
    }
    const promise = (async () => {
        const { default: parseGeoraster } = await import('georaster');
        const response = await fetch(url);
        if (!response.ok)
            throw new Error(`Failed to load raster (${response.status})`);
        return parseGeoraster(await response.arrayBuffer());
    })();
    georasterCache.set(url, promise);
    promise.catch(() => georasterCache.delete(url));
    while (georasterCache.size > GEORASTER_CACHE_MAX) {
        const oldest = georasterCache.keys().next().value;
        if (oldest === undefined) break;
        georasterCache.delete(oldest);
    }
    return promise;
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
    pane,
    landMasked,
    onStatus,
}: SuitabilityMapLayerProps) {
    const map = useMap();
    const layerRef = useRef<any>(null);
    const requestIdRef = useRef(0);
    const url = scenarioName
        ? (distribution.futureScenarios?.find((s) => s.name === scenarioName)
              ?.url ?? null)
        : distribution.urls.tif.continuous;

    const statusRef = useRef(onStatus);
    useEffect(() => {
        statusRef.current = onStatus;
    });

    useEffect(() => {
        const requestId = ++requestIdRef.current;
        if (!url) {
            statusRef.current?.('ready'); // nothing to draw is a finished state
            return;
        }
        statusRef.current?.('loading');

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
            const [georaster, { default: GeoRasterLayer }] = await Promise.all([
                loadGeoRaster(url),
                import('georaster-layer-for-leaflet'),
            ]);
            // A newer opacity/url change started while this fetch was in
            // flight -- discard this result rather than adding a stale layer.
            if (requestId !== requestIdRef.current) return;

            const georasterLayer = new GeoRasterLayer({
                georaster,
                ...(pane ? { pane } : {}),
                opacity,
                resolution: 256,
                caching: false,
                resampleMethod: 'bilinear',
                pixelValuesToColorFn: (values: number[]) =>
                    colorForContinuous(values[0]),
            });
            if (landMasked) attachLandMask(georasterLayer, map);
            // 'load' fires once the tiles in view have been drawn: only then is the map ready.
            georasterLayer.once('load', () => {
                if (requestId === requestIdRef.current) statusRef.current?.('ready');
            });
            georasterLayer.addTo(map);
            layerRef.current = georasterLayer;
        })().catch(() => {
            if (requestId === requestIdRef.current) statusRef.current?.('error');
        });
    }, [url, opacity, pane, map, landMasked]);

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

const LegendNote = styled.span`
    font-size: 0.75em;
    line-height: 1.35;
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
    title,
    accent,
}: {
    title?: string;
    accent?: string;
}) {
    const { t } = useTranslation();
    return (
        <LegendWrap>
            <LegendTitle style={accent ? { color: accent } : undefined}>
                {title ?? t('distribution.legend.continuousSuitability')}
            </LegendTitle>
            <GradientBar $background={gradientCss(VIRIDIS_STOPS)} />
            <TickRow>
                <TickItem $align="start">
                    <TickValue>0</TickValue>
                    <TickLabel>{t('distribution.legend.low')}</TickLabel>
                </TickItem>
                <TickItem $align="center">
                    <TickValue>0.5</TickValue>
                    <TickLabel>{t('distribution.legend.moderate')}</TickLabel>
                </TickItem>
                <TickItem $align="end">
                    <TickValue>1.0</TickValue>
                    <TickLabel>{t('distribution.legend.high')}</TickLabel>
                </TickItem>
            </TickRow>
            <LegendDivider />
            <PointLegendRow>
                <PointSwatch />
                <TickLabel>
                    {t('distribution.legend.occurrenceRecords')}
                </TickLabel>
            </PointLegendRow>
        </LegendWrap>
    );
}

export function ChangeLegend({
    title,
    accent,
}: {
    title?: string;
    accent?: string;
}) {
    const { t } = useTranslation();
    return (
        <LegendWrap style={{ maxWidth: 240 }}>
            <LegendTitle style={accent ? { color: accent } : undefined}>
                {title ?? t('distribution.legendChange')}
            </LegendTitle>
            <GradientBar
                $background={gradientCss([
                    CHANGE_LOSS_COLOR,
                    CHANGE_NEUTRAL_COLOR,
                    CHANGE_GAIN_COLOR,
                ])}
            />
            <TickRow>
                <TickItem $align="start">
                    <TickValue>
                        {t('distribution.legend.lessSuitable')}
                    </TickValue>
                    <TickLabel>{t('distribution.legend.thanToday')}</TickLabel>
                </TickItem>
                <TickItem $align="end">
                    <TickValue>
                        {t('distribution.legend.moreSuitable')}
                    </TickValue>
                    <TickLabel>{t('distribution.legend.thanToday')}</TickLabel>
                </TickItem>
            </TickRow>
            <LegendDivider />
            <LegendNote>{t('distribution.legend.changeNote')}</LegendNote>
            <PointLegendRow>
                <PointSwatch />
                <TickLabel>
                    {t('distribution.legend.occurrenceRecords')}
                </TickLabel>
            </PointLegendRow>
        </LegendWrap>
    );
}
