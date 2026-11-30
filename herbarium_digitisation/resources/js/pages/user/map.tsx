import React, { useState, useRef, useEffect, useMemo } from 'react';
import styled, { createGlobalStyle } from 'styled-components';
import {
    ImageOverlay,
    MapContainer,
    GeoJSON,
    Marker,
    Pane,
    Polyline,
    ZoomControl,
    useMap,
} from 'react-leaflet';
import { formatScientificName } from '@/lib/formatScientificName';
import { imageNotFoundPlaceholder } from '@/lib/utils';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import 'leaflet.heat';
import { feature } from 'topojson-client';
import worldLand from 'world-atlas/land-50m.json';
import worldCountries from 'world-atlas/countries-50m.json';
import placeLabelData from '@/data/place-labels.json';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { LoadingOverlay } from '@/components/loading-indicator';
import { Crosshair, RotateCcw, Search, X, Flame, MapPin, Mountain } from 'lucide-react';
import axios from 'axios';
import {
    PageContainer,
    typography,
    InlineClearButton,
    SearchSuggestionList,
    SearchSuggestionItem,
    SearchSuggestionName,
    SearchSuggestionMeta,
} from '@/styles/shared';
import {
    SmartMarker,
    SpecimenMarkerGlobalStyle,
} from '@/components/SpecimenMarker';
import { SpecimenDetailPanel } from '@/components/SpecimenDetailPanel';
import { useTranslation } from '@/lib/i18n';
import { queryNumber, readQuery, replaceQuery } from '@/lib/viewState';

declare module 'leaflet' {
    function heatLayer(
        latlngs: [number, number, number?][],
        options?: Record<string, unknown>,
    ): L.Layer;
}

const MainLayout = styled(PageContainer)`
    height: 100vh;
    min-height: 100vh;
    min-width: 0;
    overflow: hidden;
`;

const ContentArea = styled.div`
    display: flex;
    flex: 1;
    height: 100vh;
    overflow: hidden;
    min-width: 0;
`;

const MapSection = styled.div`
    flex: 3;
    position: relative;
    display: flex;
    flex-direction: column;
`;

const MapFooter = styled(AppFooter)`
    margin-top: auto;
    padding-top: 1rem;
    border-top: 1px solid ${(props) => props.theme.mutedText}20;
`;

const MapToolbar = styled.div<{ $align: 'left' | 'right' }>`
    position: absolute;
    bottom: 2rem;
    ${(props) => (props.$align === 'left' ? 'left: 2rem;' : 'right: 2rem;')}
    z-index: 1000;
    display: flex;
    align-items: stretch;
    background: ${(props) => props.theme.sidebar};
    border: 1px solid ${(props) => props.theme.background}80;
    border-radius: 10px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
    overflow: hidden;
`;

const ToolbarBtn = styled.button<{ $active?: boolean }>`
    display: flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.7rem 1.1rem;
    background: ${(props) =>
        props.$active ? props.theme.accent : 'transparent'};
    color: ${(props) => (props.$active ? 'white' : props.theme.text)};
    border: none;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    letter-spacing: 0.04em;
    cursor: pointer;
    transition:
        background 0.2s,
        color 0.2s;
    &:hover {
        background: ${(props) =>
            props.$active ? props.theme.accent : props.theme.background};
    }
`;

const ControlPanel = styled.aside`
    flex: 1;
    background: ${(props) => props.theme.sidebar};
    border-left: 1px solid ${(props) => props.theme.background}80;
    display: flex;
    flex-direction: column;
    padding: 1.5rem;
    gap: 1.5rem;
    overflow-y: auto;
`;

const PanelSection = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    position: relative;
`;

const SearchBox = styled.div`
    display: flex;
    align-items: center;
    background: ${(props) => props.theme.background};
    padding: 0.75rem;
    border-radius: 12px;
    gap: 0.5rem;
    border: 1px solid ${(props) => props.theme.background};
    &:focus-within {
        border-color: ${(props) => props.theme.accent};
    }
    input {
        background: transparent;
        border: none;
        color: ${(props) => props.theme.text};
        outline: none;
        width: 100%;
        font-size: ${typography.sizes.small};
    }
`;


const RegionSelect = styled.select`
    width: 100%;
    padding: 0.7rem 0.75rem;
    border-radius: 12px;
    border: 1px solid ${(props) => props.theme.background};
    background: ${(props) => props.theme.background};
    color: ${(props) => props.theme.text};
    font-size: ${typography.sizes.small};
    &:focus {
        outline: none;
        border-color: ${(props) => props.theme.accent};
    }
`;

const PanelHint = styled.p`
    margin: 0;
    font-size: ${typography.sizes.small};
    color: ${(props) => props.theme.mutedText};
`;

const SliderWrapper = styled.div`
    padding: 1rem 0;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    label {
        font-size: ${typography.sizes.small};
        font-weight: 700;
        text-transform: uppercase;
        color: ${(props) => props.theme.text};
        display: flex;
        justify-content: space-between;
        align-items: center;
        span.year-badge {
            font-size: ${typography.sizes.small};
            color: ${(props) => props.theme.accent};
            background: ${(props) => props.theme.background};
            padding: 4px 10px;
            border-radius: 8px;
        }
    }
`;

const DualSliderContainer = styled.div`
    position: relative;
    width: 100%;
    height: 32px;
    display: flex;
    align-items: center;
`;

const SliderTrack = styled.div`
    position: absolute;
    width: 100%;
    height: 6px;
    background: ${(props) => props.theme.background};
    border-radius: 10px;
    z-index: 1;
`;

const MultiRangeInput = styled.input<{ isLeft?: boolean }>`
    position: absolute;
    width: 100%;
    pointer-events: none;
    appearance: none;
    background: none;
    outline: none;
    margin: 0;
    z-index: ${(props) => (props.isLeft ? 3 : 2)};

    &::-webkit-slider-thumb {
        appearance: none;
        pointer-events: auto;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        border: 2px solid white;
        background: ${(props) =>
            props.isLeft ? props.theme.accent : '#c48b32'};
        cursor: pointer;
        box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
    }

    &::-moz-range-thumb {
        pointer-events: auto;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        border: 2px solid white;
        background: ${(props) =>
            props.isLeft ? props.theme.accent : '#c48b32'};
        cursor: pointer;
    }
`;

const SEA_BOUNDS: L.LatLngBoundsExpression = [
    [-10.0, 92.0],
    [28.0, 141.0],
];

const MALAYSIA_BOUNDS: L.LatLngBoundsExpression = [
    [1.3, 100.0],
    [7.2, 119.0],
];

const WORLD_BOUNDS: L.LatLngBoundsExpression = [
    [-85, -180],
    [85, 180],
];

const landGeoJSON = feature(
    worldLand as any,
    (worldLand as any).objects.land,
) as any;
const countriesGeoJSON = feature(
    worldCountries as any,
    (worldCountries as any).objects.countries,
) as any;

// Latitude/longitude reference grid, drawn every 20 degrees.
const GRATICULE_LINES: [number, number][][] = (() => {
    const lines: [number, number][][] = [];
    for (let lat = -80; lat <= 80; lat += 20) {
        lines.push([
            [lat, -180],
            [lat, 180],
        ]);
    }
    for (let lng = -180; lng <= 180; lng += 20) {
        lines.push([
            [-85, lng],
            [85, lng],
        ]);
    }
    return lines;
})();

// Stable hash so each country always gets the same shade across re-renders.
function hashString(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return hash;
}

// Per-country fill in a narrow green/olive hue range, so bordering countries
// read as distinct regions (like a political atlas) without looking gaudy
// next to the specimen pins.
function countryFillColor(f: any, dark: boolean): string {
    const key = String(f?.id ?? f?.properties?.name ?? '');
    const hash = hashString(key);
    const hue = 68 + (hash % 55);
    const sat = 26 + (hash % 14);
    const light = dark ? 15 + (hash % 7) : 76 + (hash % 12);
    return `hsl(${hue}, ${sat}%, ${light}%)`;
}

// Matching-resolution (10m) Asia-region country fill, fetched at runtime and
// layered on top of the coarse 50m world-atlas countries below -- fixes a
// coastline mismatch where the 10m state-border lines (PoliticalBorders)
// didn't line up with the 50m coastline underneath them (two different
// Natural Earth vintages/resolutions never perfectly agree on a coastline).
// Filtered to Asia only (same scope as the state-border data) rather than
// upgrading the whole world to 10m, since the app doesn't need that detail
// outside the region it's actually used in.
const COUNTRIES_ASIA_URL = '/data/countries-asia-10m.json';
let countriesAsiaPromise: Promise<any> | null = null;
function loadCountriesAsia(): Promise<any> {
    if (!countriesAsiaPromise) {
        countriesAsiaPromise = fetch(COUNTRIES_ASIA_URL).then((res) =>
            res.json(),
        );
    }
    return countriesAsiaPromise;
}

function AsiaDetailBasemap({ dark }: { dark: boolean }) {
    const [countriesAsia, setCountriesAsia] = useState<any>(null);

    useEffect(() => {
        let cancelled = false;
        loadCountriesAsia().then((data) => {
            if (!cancelled) setCountriesAsia(data);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    if (!countriesAsia) return null;

    return (
        <GeoJSON
            key={`asia-detail-${dark}`}
            data={countriesAsia}
            style={(f) => ({
                fillColor: countryFillColor(f, dark),
                fillOpacity: 0.9,
                color: dark ? '#4a6a4a' : '#8fa87f',
                weight: 0.5,
            })}
            interactive={false}
        />
    );
}

function LocalBasemap({ dark }: { dark: boolean }) {
    const map = useMap();

    useEffect(() => {
        map.getContainer().style.background = dark ? '#141a26' : '#9fcbe0';
    }, [dark, map]);

    return (
        // Own pane, z-index below the default overlayPane (400), so the
        // heat layer (hardcoded to overlayPane by leaflet.heat) and markers
        // always render above the basemap regardless of mount order.
        <Pane name="basemapPane" style={{ zIndex: 350 }}>
            <GeoJSON
                key={`land-${dark}`}
                data={landGeoJSON}
                style={{
                    fillColor: dark ? '#26301f' : '#d4e6c3',
                    fillOpacity: 1,
                    color: dark ? '#3d5e3d' : '#8fb08f',
                    weight: 0.6,
                }}
                interactive={false}
            />
            <GeoJSON
                key={`countries-${dark}`}
                data={countriesGeoJSON}
                style={(f) => ({
                    fillColor: countryFillColor(f, dark),
                    fillOpacity: 0.9,
                    color: dark ? '#4a6a4a' : '#8fa87f',
                    weight: 0.5,
                })}
                interactive={false}
            />
            <AsiaDetailBasemap dark={dark} />
            {GRATICULE_LINES.map((positions, i) => (
                <Polyline
                    key={`grid-${dark}-${i}`}
                    positions={positions}
                    pathOptions={{
                        color: dark ? '#5a7a8a' : '#ffffff',
                        weight: 0.5,
                        opacity: dark ? 0.2 : 0.5,
                        dashArray: '1 5',
                    }}
                    interactive={false}
                />
            ))}
        </Pane>
    );
}

// Bundled Natural Earth "Cross-blended Hypsometric Tints with Shaded Relief
// and Water" raster (public domain, naturalearthdata.com). The source is
// Plate Carree (linear degrees/pixel) but Leaflet renders in Web Mercator
// (increasingly stretched toward the poles) -- placing the raw image via
// ImageOverlay's plain linear stretch made everything look squashed
// horizontally. Pre-warped it row-by-row into Web Mercator offline (Python:
// for each output row, invert the Mercator y formula to find the source
// latitude, bilinear-blend the two nearest source rows) so it now lines up
// pixel-for-pixel with WORLD_BOUNDS on this map. 10800-wide (full native
// horizontal res) x ~10765 tall, JPEG q92, ~12MB. Stored at
// public/images/basemap as a single static file (no tile server, no
// internet). Alternative to LocalBasemap; user picks between the two with
// the toolbar toggle.
const RASTER_BASEMAP_URL = '/images/basemap/hypsometric-relief.jpg';

function RasterBasemap({ dark }: { dark: boolean }) {
    const map = useMap();

    useEffect(() => {
        map.getContainer().style.background = dark ? '#0d1420' : '#9fcbe0';
    }, [dark, map]);

    return (
        <Pane name="basemapPane" style={{ zIndex: 350 }}>
            <ImageOverlay
                url={RASTER_BASEMAP_URL}
                bounds={WORLD_BOUNDS}
                className={dark ? 'raster-basemap-dark' : undefined}
                interactive={false}
            />
        </Pane>
    );
}

// State/province borders (Natural Earth admin-1, 10m resolution) for the
// SEA region + immediate neighbors -- filtered from the worldwide dataset
// (which only has full country coverage at 10m; the smaller 50m admin-1
// file only covers a handful of large countries and is missing Malaysia
// entirely) down to a lat/lng box around SEA_BOUNDS. At 3MB this is too big
// to statically import (it got inlined straight into the JS bundle, ~3MB
// raw / ~900KB gzip added to map.js) -- served instead as a public static
// file and fetched once at runtime, same treatment as the raster basemap
// image, cached at module scope so toggling doesn't refetch.
//
// TODO: this only goes down to admin-1 (state/province) -- there is no
// admin-2 (district/division) level here, e.g. Sarawak's own divisions
// (Kuching, Sibu, Miri, Bintulu, ...) aren't in this data at any resolution,
// because Natural Earth doesn't go that deep. The standard source for
// country-specific admin-2 detail is GADM (gadm.org), but unlike everything
// else bundled in this app (Natural Earth = public domain), GADM's license
// is non-commercial/academic-use-only with no redistribution rights --
// explicitly deferred pending a decision on whether that license is
// acceptable for this project.
const STATE_BOUNDARIES_URL = '/data/state-boundaries.json';
let stateBoundariesPromise: Promise<any> | null = null;
function loadStateBoundaries(): Promise<any> {
    if (!stateBoundariesPromise) {
        stateBoundariesPromise = fetch(STATE_BOUNDARIES_URL).then((res) =>
            res.json(),
        );
    }
    return stateBoundariesPromise;
}

// Always shown in both basemap modes; country-level lines are added on top
// only in terrain mode, since LocalBasemap's own countriesGeoJSON already
// draws those for vector mode.
function PoliticalBorders({
    dark,
    showCountryLines,
}: {
    dark: boolean;
    showCountryLines: boolean;
}) {
    const [stateBoundaries, setStateBoundaries] = useState<any>(null);

    useEffect(() => {
        let cancelled = false;
        loadStateBoundaries().then((data) => {
            if (!cancelled) setStateBoundaries(data);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    const lineColor = dark ? 'rgba(255,255,255,0.55)' : 'rgba(59,46,36,0.55)';
    const stateColor = dark ? 'rgba(255,255,255,0.32)' : 'rgba(59,46,36,0.4)';

    return (
        <Pane name="bordersPane" style={{ zIndex: 365 }}>
            {showCountryLines && (
                <GeoJSON
                    key={`country-lines-${dark}`}
                    data={countriesGeoJSON}
                    style={{
                        fillOpacity: 0,
                        color: lineColor,
                        weight: 0.9,
                    }}
                    interactive={false}
                />
            )}
            {stateBoundaries && (
                <GeoJSON
                    key={`state-lines-${dark}`}
                    data={stateBoundaries as any}
                    style={{
                        fillOpacity: 0,
                        color: stateColor,
                        weight: 0.5,
                        dashArray: '2 3',
                    }}
                    interactive={false}
                />
            )}
        </Pane>
    );
}

type PlaceRow = [name: string, lat: number, lng: number, population: number];
const placeLabels = placeLabelData as {
    tier1: PlaceRow[];
    tier2: PlaceRow[];
    tier3: PlaceRow[];
};

const MapGlobalStyle = createGlobalStyle`
    .raster-basemap-dark {
        filter: brightness(0.55) saturate(0.8) hue-rotate(-6deg);
    }
    .place-label-marker {
        background: transparent;
        border: none;
    }
    .place-label-text {
        position: absolute;
        transform: translate(-50%, -50%);
        white-space: nowrap;
        pointer-events: none;
        font-family: system-ui, sans-serif;
        font-weight: 600;
        font-size: 11px;
        letter-spacing: 0.02em;
    }
    .place-label-text.tier1 {
        font-size: 13px;
        font-weight: 700;
    }
    .place-label-text.light {
        color: #33402c;
        text-shadow:
            0 1px 2px rgba(255, 255, 255, 0.85),
            0 0 4px rgba(255, 255, 255, 0.6);
    }
    .place-label-text.dark {
        color: #dbe6d3;
        text-shadow:
            0 1px 2px rgba(0, 0, 0, 0.85),
            0 0 4px rgba(0, 0, 0, 0.6);
    }
`;

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function placeLabelIcon(name: string, dark: boolean, tier: number): L.DivIcon {
    return L.divIcon({
        className: 'place-label-marker',
        html: `<span class="place-label-text ${dark ? 'dark' : 'light'} tier${tier}">${escapeHtml(name)}</span>`,
        iconSize: [0, 0],
    });
}

// All bundled places, sorted once by population descending so bigger cities
// always win a spot over smaller towns when screen space is tight.
const ALL_PLACES: PlaceRow[] = [
    ...placeLabels.tier1,
    ...placeLabels.tier2,
    ...placeLabels.tier3,
].sort((a, b) => b[3] - a[3]);

function tierFor(population: number): number {
    if (population >= 3_000_000) return 1;
    if (population >= 500_000) return 2;
    return 3;
}

// Minimum on-screen gap (px) between two accepted labels' anchor points.
const LABEL_MIN_SPACING_PX = 90;
// Safety cap so an extreme zoom-out over a dense region can't mount
// thousands of markers at once.
const LABEL_MAX_VISIBLE = 250;

// City/town name labels, filtered to a small bundled subset (world's major
// cities + minor SEA-region towns). Instead of fixed zoom-based tiers, this
// greedily fits labels on screen: big cities always show, smaller towns only
// appear once there's actual room for them -- so more reveal naturally as
// you zoom in and things spread apart, without hardcoded zoom thresholds.
function PlaceLabels({ dark }: { dark: boolean }) {
    const map = useMap();
    const [visible, setVisible] = useState<[PlaceRow, number][]>([]);

    useEffect(() => {
        const recompute = () => {
            const bounds = map.getBounds().pad(0.15);
            const accepted: [PlaceRow, number][] = [];
            const points: L.Point[] = [];

            for (const row of ALL_PLACES) {
                const [, lat, lng, population] = row;
                if (!bounds.contains([lat, lng])) continue;

                const pt = map.latLngToContainerPoint([lat, lng]);
                const tooClose = points.some(
                    (p) => pt.distanceTo(p) < LABEL_MIN_SPACING_PX,
                );
                if (tooClose) continue;

                points.push(pt);
                accepted.push([row, tierFor(population)]);
                if (accepted.length >= LABEL_MAX_VISIBLE) break;
            }

            setVisible(accepted);
        };

        recompute();
        map.on('zoomend moveend', recompute);
        return () => {
            map.off('zoomend moveend', recompute);
        };
    }, [map]);

    return (
        <Pane name="placeLabelPane" style={{ zIndex: 380 }}>
            {visible.map(([[name, lat, lng], tier]) => (
                <Marker
                    key={`${name}-${lat}-${lng}`}
                    position={[lat, lng]}
                    interactive={false}
                    icon={placeLabelIcon(name, dark, tier)}
                />
            ))}
        </Pane>
    );
}

function HeatmapLayer({ markers }: { markers: any[] }) {
    const map = useMap();

    useEffect(() => {
        const points: [number, number, number][] = markers.map((m) => [
            m.coords[0],
            m.coords[1],
            1,
        ]);
        // Warm gold-to-crimson scale (ties into the app's gold accent at the
        // low end) instead of the old blue-yellow-red scale, which read as
        // muddy against the new dark per-country basemap.
        const heat = L.heatLayer(points, {
            radius: 32,
            blur: 28,
            minOpacity: 0.5,
            gradient: {
                0.2: '#f4d35e',
                0.45: '#f0a202',
                0.65: '#e85d04',
                0.85: '#d00000',
                1.0: '#9d0208',
            },
        }).addTo(map);

        return () => {
            map.removeLayer(heat);
        };
    }, [markers, map]);

    return null;
}

// Pixel radius (at the map's current zoom) within which nearby pins merge
// into one cluster. Zoomed all the way out, two specimens on opposite sides
// of a country can land within this many screen pixels of each other and
// fully aggregate into a single pin; zooming in grows the pixel distance
// between their (fixed) geographic coordinates until they pass this radius
// and the cluster splits back apart.
const CLUSTER_PIXEL_RADIUS = 20;

// Greedily merges location-groups (specimens already deduped to distinct
// coordinates) into clusters by projected pixel distance at the given zoom.
// `map.project` maps a lat/lng to a pixel coordinate on the zoom's own
// infinite plane -- unlike `latLngToContainerPoint` it doesn't depend on the
// current pan/viewport, so clusters only need recomputing when zoom changes.
// Greedy nearest-cluster assignment (rather than a fixed pixel grid) avoids
// grid-boundary artifacts where two nearby points land in adjacent cells and
// fail to merge.
function clusterGroups(
    groups: any[][],
    map: L.Map,
    zoom: number,
): { position: [number, number]; specimens: any[] }[] {
    type Cluster = {
        point: L.Point;
        sumLat: number;
        sumLng: number;
        count: number;
        specimens: any[];
    };
    const clusters: Cluster[] = [];

    for (const group of groups) {
        const [lat, lng] = group[0].coords as [number, number];
        const pt = map.project([lat, lng], zoom);

        let best: Cluster | null = null;
        let bestDist = Infinity;
        for (const cluster of clusters) {
            const dist = pt.distanceTo(cluster.point);
            if (dist <= CLUSTER_PIXEL_RADIUS && dist < bestDist) {
                best = cluster;
                bestDist = dist;
            }
        }

        if (best) {
            best.specimens.push(...group);
            best.sumLat += lat * group.length;
            best.sumLng += lng * group.length;
            best.count += group.length;
            best.point = map.project(
                [best.sumLat / best.count, best.sumLng / best.count],
                zoom,
            );
        } else {
            clusters.push({
                point: pt,
                sumLat: lat * group.length,
                sumLng: lng * group.length,
                count: group.length,
                specimens: [...group],
            });
        }
    }

    return clusters.map((cluster) => ({
        position: [cluster.sumLat / cluster.count, cluster.sumLng / cluster.count],
        specimens: cluster.specimens,
    }));
}

function ClusteredMarkers({
    groups,
    onSingleClick,
    onGroupClick,
}: {
    groups: any[][];
    onSingleClick: (rep: any) => void;
    onGroupClick: (group: any[]) => void;
}) {
    const map = useMap();
    const [zoom, setZoom] = useState(map.getZoom());

    useEffect(() => {
        const update = () => setZoom(map.getZoom());
        map.on('zoomend', update);
        return () => {
            map.off('zoomend', update);
        };
    }, [map]);

    const clusters = useMemo(
        () => clusterGroups(groups, map, zoom),
        [groups, map, zoom],
    );

    return (
        <>
            {clusters.map((cluster, i) => (
                <SmartMarker
                    key={`cluster-${zoom}-${i}`}
                    group={cluster.specimens}
                    position={cluster.position}
                    onSingleClick={onSingleClick}
                    onGroupClick={onGroupClick}
                />
            ))}
        </>
    );
}

function MapRecenter({
    markers,
    reset,
    initialView,
    ready,
}: {
    markers: any[];
    reset?: boolean;
    initialView?: { center: [number, number]; zoom: number } | null;
    ready?: boolean;
}) {
    const map = useMap();
    const prevResetRef = useRef(false);
    const restoredRef = useRef(false);
    // Refit when the set of markers changes, not on every parent render.
    const markersKey = markers.map((m) => m.id).join(',');

    useEffect(() => {
        const handleZoom = () => {
            const currentZoom = map.getZoom();
            if (currentZoom <= 3) {
                map.dragging.disable();
            } else {
                map.dragging.enable();
            }
        };

        handleZoom();
        map.on('zoomend', handleZoom);

        return () => {
            map.off('zoomend', handleZoom);
        };
    }, [map]);

    useEffect(() => {
        const fitMarkerBounds = () => {
            if (markers.length === 0) {
                map.fitBounds(SEA_BOUNDS, {
                    padding: [50, 50],
                    duration: 1.5,
                });
                return;
            }

            if (markers.length === 1) {
                map.flyTo(markers[0].coords, 10, { duration: 1.5 });
                return;
            }

            const bounds = L.latLngBounds(
                markers.map((m) => m.coords as [number, number]),
            );
            map.fitBounds(bounds, { padding: [70, 70], duration: 1.5 });
        };

        // Coming back from a detail page: put the map where the user left it
        // instead of fitting to the markers, until the data has loaded.
        if (initialView && !restoredRef.current) {
            map.setView(initialView.center, initialView.zoom, { animate: false });
            if (ready) restoredRef.current = true;
            return;
        }

        const wasReset = prevResetRef.current;
        prevResetRef.current = !!reset;

        if (reset) {
            fitMarkerBounds();
        } else if (wasReset) {
            // transitioning out of reset - marker view is already set, don't override it
        } else {
            fitMarkerBounds();
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [markersKey, ready, map, reset]);

    return null;
}

// Keeps the map position in the URL so it survives a trip to a detail page.
function ViewSync() {
    const map = useMap();

    useEffect(() => {
        let timer: ReturnType<typeof setTimeout>;
        const save = () => {
            clearTimeout(timer);
            timer = setTimeout(() => {
                const c = map.getCenter();
                replaceQuery({
                    m_lat: c.lat.toFixed(5),
                    m_lng: c.lng.toFixed(5),
                    m_z: String(map.getZoom()),
                });
            }, 400);
        };
        map.on('moveend', save);
        return () => {
            clearTimeout(timer);
            map.off('moveend', save);
        };
    }, [map]);

    return null;
}

export default function PlantDetails() {
    const { t } = useTranslation();
    // State kept in the URL by this page (m_*), read once on arrival.
    const initialQuery = useMemo(() => readQuery(), []);
    const initialView = useMemo(() => {
        const lat = queryNumber(initialQuery, 'm_lat');
        const lng = queryNumber(initialQuery, 'm_lng');
        const zoom = queryNumber(initialQuery, 'm_z');
        return lat !== null && lng !== null && zoom !== null
            ? { center: [lat, lng] as [number, number], zoom }
            : null;
    }, [initialQuery]);
    // const theme = useTheme() as any;
    const [allSpecies, setAllSpecies] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);

    const [yearBounds, setYearBounds] = useState({
        min: 1950,
        max: new Date().getFullYear(),
    });

    useEffect(() => {
        const fetchData = async () => {
            try {
                const response = await axios.get('/herbarium-sheets');
                const data = response.data;
                setAllSpecies(data);

                const years = data
                    .map((s: any) => s.year)
                    .filter(
                        (y: any) => typeof y === 'number' && !isNaN(y),
                    ) as number[];
                if (years.length > 0) {
                    const minY = years.reduce((a: number, b: number) =>
                        Math.min(a, b),
                    );
                    const maxY = years.reduce((a: number, b: number) =>
                        Math.max(a, b),
                    );
                    setYearBounds({ min: minY, max: maxY });
                    setRange({
                        min: queryNumber(initialQuery, 'm_ymin') ?? minY,
                        max: queryNumber(initialQuery, 'm_ymax') ?? maxY,
                    });
                }

                // Restore the panel selection from before a trip to a detail page.
                const groupId = queryNumber(initialQuery, 'm_grp');
                const specimenId = queryNumber(initialQuery, 'm_sel');
                if (groupId !== null) {
                    const member = data.find((s: any) => s.id === groupId);
                    if (member) {
                        const key = `${member.coords[0]},${member.coords[1]}`;
                        setSelectedGroup(
                            data.filter((s: any) => `${s.coords[0]},${s.coords[1]}` === key),
                        );
                    }
                }
                if (specimenId !== null) {
                    const specimen = data.find((s: any) => s.id === specimenId);
                    if (specimen) setSelectedSpecimen(specimen);
                }

                setLoading(false);
            } catch (error) {
                console.error('Database connection failed:', error);
                setLoading(false);
            }
        };
        fetchData();
    }, []);

    const [filterMode, setFilterMode] = useState<'single' | 'range'>('single');
    const [year, setYear] = useState<number | 'all'>('all');
    const [range, setRange] = useState({
        min: 1950,
        max: new Date().getFullYear(),
    });

    const [showHeatmap, setShowHeatmap] = useState(
        initialQuery.get('m_heat') === '1',
    );
    const [basemapStyle, setBasemapStyle] = useState<'vector' | 'terrain'>(
        initialQuery.get('m_base') === 'terrain' ? 'terrain' : 'vector',
    );
    const [searchTerm, setSearchTerm] = useState(initialQuery.get('m_q') ?? '');
    const [filterTerm, setFilterTerm] = useState(initialQuery.get('m_q') ?? '');
    const [selectedId, setSelectedId] = useState<number | null>(
        queryNumber(initialQuery, 'm_sid'),
    );
    const [selectedSpecimen, setSelectedSpecimen] = useState<any>(null);
    const [selectedGroup, setSelectedGroup] = useState<any[] | null>(null);
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const [isResetting, setIsResetting] = useState(false);
    // Many sheets carry only the centroid of their country or state as coordinates (flagged
    // `approximate`): off the map by default, one switch away.
    const [hideApproximate, setHideApproximate] = useState(
        initialQuery.get('m_approx') !== '0',
    );
    const [regionFilter, setRegionFilter] = useState(
        initialQuery.get('m_reg') ?? '',
    );
    const dropdownRef = useRef<HTMLDivElement>(null);

    // Keep the filters and selection in the URL (after the data has loaded, so a
    // restore isn't overwritten first).
    useEffect(() => {
        if (loading) return;
        replaceQuery({
            m_q: filterTerm || null,
            m_sid: selectedId !== null ? String(selectedId) : null,
            m_sel: selectedSpecimen ? String(selectedSpecimen.id) : null,
            m_grp: selectedGroup?.length ? String(selectedGroup[0].id) : null,
            m_heat: showHeatmap ? '1' : null,
            m_base: basemapStyle === 'terrain' ? 'terrain' : null,
            m_ymin: range.min !== yearBounds.min ? String(range.min) : null,
            m_ymax: range.max !== yearBounds.max ? String(range.max) : null,
            m_approx: hideApproximate ? null : '0',
            m_reg: regionFilter || null,
        });
    }, [
        loading,
        filterTerm,
        selectedId,
        selectedSpecimen,
        selectedGroup,
        showHeatmap,
        basemapStyle,
        range,
        yearBounds,
        hideApproximate,
        regionFilter,
    ]);

    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (
                dropdownRef.current &&
                !dropdownRef.current.contains(event.target as Node)
            ) {
                setIsDropdownOpen(false);
            }
        }
        document.addEventListener('mousedown', handleClickOutside);
        return () =>
            document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const visibleMarkers = allSpecies.filter((s) => {
        if (selectedId !== null) return s.id === selectedId;

        const matchesSearch =
            filterTerm === '' ||
            s.name.toLowerCase().includes(filterTerm.toLowerCase());
        const specimenYear = s.year || 0;
        const matchesYear =
            specimenYear >= range.min && specimenYear <= range.max;

        const matchesRegion = regionFilter === '' || s.region === regionFilter;
        const matchesLocation = !hideApproximate || !s.approximate;

        return matchesSearch && matchesYear && matchesRegion && matchesLocation;
    });

    // Regions to pick from, with their pin counts, for what the search, year and location filters leave.
    const regionOptions = useMemo(() => {
        const counts = new Map<string, number>();
        for (const s of allSpecies) {
            const specimenYear = s.year || 0;
            if (
                s.region &&
                (filterTerm === '' ||
                    s.name.toLowerCase().includes(filterTerm.toLowerCase())) &&
                specimenYear >= range.min &&
                specimenYear <= range.max &&
                (!hideApproximate || !s.approximate)
            ) {
                counts.set(s.region, (counts.get(s.region) ?? 0) + 1);
            }
        }
        return Array.from(counts.entries()).sort(([a], [b]) => a.localeCompare(b));
    }, [allSpecies, filterTerm, range, hideApproximate]);

    // Pins the switch is keeping off the map right now.
    const hiddenApproximate = hideApproximate
        ? allSpecies.filter(
              (s) =>
                  s.approximate &&
                  (regionFilter === '' || s.region === regionFilter) &&
                  (filterTerm === '' ||
                      s.name.toLowerCase().includes(filterTerm.toLowerCase())),
          ).length
        : 0;

    const groupedMarkers = useMemo(() => {
        const groups = new Map<string, any[]>();
        for (const s of visibleMarkers) {
            const key = `${s.coords[0]},${s.coords[1]}`;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(s);
        }
        return Array.from(groups.values());
    }, [visibleMarkers]);

    const handleSelect = (specimen: any) => {
        setSearchTerm(specimen.name);
        setFilterTerm(specimen.name);
        setSelectedId(specimen.id);
        setSelectedSpecimen(specimen);
        setSelectedGroup(null);
        setIsDropdownOpen(false);
    };

    const handleReset = () => {
        setSearchTerm('');
        setFilterTerm('');
        setSelectedId(null);
        setSelectedSpecimen(null);
        setSelectedGroup(null);
        setRange(yearBounds);
        setRegionFilter('');
        setHideApproximate(true);
        setIsResetting(true);
        setTimeout(() => setIsResetting(false), 1500);
    };

    return (
        <>
            <SpecimenMarkerGlobalStyle />
            <MapGlobalStyle />
            <MainLayout>
                <AppSidebar />
                <ContentArea>
                    <MapSection>
                        <MapContainer
                            bounds={SEA_BOUNDS}
                            zoomControl={false}
                            preferCanvas
                            style={{ height: '100%', width: '100%' }}
                            minZoom={3}
                            maxBounds={WORLD_BOUNDS}
                            maxBoundsViscosity={1.0}
                        >
                            <ZoomControl position="topleft" />
                            {basemapStyle === 'terrain' ? (
                                <RasterBasemap dark={showHeatmap} />
                            ) : (
                                <LocalBasemap dark={showHeatmap} />
                            )}
                            <PoliticalBorders
                                dark={showHeatmap}
                                showCountryLines={basemapStyle === 'terrain'}
                            />
                            <PlaceLabels dark={showHeatmap} />
                            <MapRecenter
                                markers={visibleMarkers}
                                reset={isResetting}
                                initialView={initialView}
                                ready={!loading}
                            />
                            <ViewSync />
                            {showHeatmap ? (
                                <HeatmapLayer
                                    markers={allSpecies.filter(
                                        (s) => !hideApproximate || !s.approximate,
                                    )}
                                />
                            ) : (
                                <ClusteredMarkers
                                    groups={groupedMarkers}
                                    onSingleClick={(rep) => {
                                        setSelectedGroup(null);
                                        setSelectedSpecimen(null);
                                        setTimeout(
                                            () => setSelectedSpecimen(rep),
                                            10,
                                        );
                                    }}
                                    onGroupClick={(g) => {
                                        setSelectedSpecimen(null);
                                        setSelectedGroup(g);
                                    }}
                                />
                            )}
                        </MapContainer>
                        {loading && <LoadingOverlay page />}
                        <MapToolbar $align="left">
                            <ToolbarBtn onClick={handleReset}>
                                <RotateCcw size={14} /> {t('map.resetView')}
                            </ToolbarBtn>
                            <ToolbarBtn
                                $active={basemapStyle === 'terrain'}
                                onClick={() =>
                                    setBasemapStyle((s) =>
                                        s === 'terrain' ? 'vector' : 'terrain',
                                    )
                                }
                            >
                                <Mountain size={14} />
                                {basemapStyle === 'terrain'
                                    ? t('map.terrain')
                                    : t('map.vector')}
                            </ToolbarBtn>
                        </MapToolbar>

                        <MapToolbar $align="right">
                            <ToolbarBtn
                                $active={hideApproximate}
                                onClick={() => setHideApproximate((v) => !v)}
                            >
                                <Crosshair size={14} />
                                {t('map.hideApproximate')}
                            </ToolbarBtn>
                            <ToolbarBtn
                                $active={showHeatmap}
                                onClick={() => setShowHeatmap((v) => !v)}
                            >
                                {showHeatmap ? (
                                    <MapPin size={14} />
                                ) : (
                                    <Flame size={14} />
                                )}
                                {showHeatmap ? t('map.pins') : t('map.heatmap')}
                            </ToolbarBtn>
                        </MapToolbar>
                    </MapSection>

                    <ControlPanel>
                        <PanelSection ref={dropdownRef}>
                            <SearchBox>
                                <Search size={18} opacity={0.5} />
                                <input
                                    type="text"
                                    placeholder={t('map.searchPlaceholder')}
                                    value={searchTerm}
                                    onFocus={() => setIsDropdownOpen(true)}
                                    onChange={(e) => {
                                        setSearchTerm(e.target.value);
                                        setSelectedId(null);
                                        setIsDropdownOpen(true);
                                    }}
                                    onKeyDown={(e) =>
                                        e.key === 'Enter' &&
                                        setFilterTerm(searchTerm)
                                    }
                                />
                                {searchTerm && (
                                    <InlineClearButton
                                        type="button"
                                        aria-label={t('map.clearSearch')}
                                        onClick={() => {
                                            setSearchTerm('');
                                            setFilterTerm('');
                                            setSelectedId(null);
                                            setSelectedSpecimen(null);
                                        }}
                                    >
                                        <X size={16} />
                                    </InlineClearButton>
                                )}
                            </SearchBox>

                            {isDropdownOpen && (
                                <SearchSuggestionList>
                                    {allSpecies
                                        .filter((s) =>
                                            s.name
                                                .toLowerCase()
                                                .includes(
                                                    searchTerm.toLowerCase(),
                                                ),
                                        )
                                        .slice(0, 30)
                                        .map((s) => (
                                            <SearchSuggestionItem
                                                key={s.id}
                                                onClick={() => handleSelect(s)}
                                            >
                                                <SearchSuggestionName>
                                                    {formatScientificName(
                                                        s.name,
                                                    )}
                                                </SearchSuggestionName>
                                                <SearchSuggestionMeta className="suggestion-meta">
                                                    {[
                                                        s.family !== 'N/A'
                                                            ? s.family
                                                            : null,
                                                        s.country,
                                                        s.location,
                                                    ]
                                                        .filter(Boolean)
                                                        .join(' · ')}
                                                </SearchSuggestionMeta>
                                            </SearchSuggestionItem>
                                        ))}
                                </SearchSuggestionList>
                            )}
                        </PanelSection>

                        <PanelSection>
                            <RegionSelect
                                aria-label={t('map.regionLabel')}
                                value={regionFilter}
                                onChange={(e) => setRegionFilter(e.target.value)}
                            >
                                <option value="">{t('map.allRegions')}</option>
                                {regionFilter !== '' &&
                                    !regionOptions.some(([r]) => r === regionFilter) && (
                                        <option value={regionFilter}>{regionFilter}</option>
                                    )}
                                {regionOptions.map(([region, n]) => (
                                    <option key={region} value={region}>
                                        {region} ({n})
                                    </option>
                                ))}
                            </RegionSelect>
                            {hiddenApproximate > 0 && (
                                <PanelHint>
                                    {t('map.approximateHidden', { n: hiddenApproximate })}
                                </PanelHint>
                            )}
                        </PanelSection>

                        <SpecimenDetailPanel
                            selectedSpecimen={selectedSpecimen}
                            selectedGroup={selectedGroup}
                            onSelectFromGroup={setSelectedSpecimen}
                            onBackToGroup={() => setSelectedSpecimen(null)}
                        />

                        <SliderWrapper>
                            <label>
                                <span>{t('map.timelineRange')}</span>
                                <span className="year-badge">
                                    {range.min} – {range.max}
                                </span>
                            </label>

                            <div
                                style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '4px',
                                    marginTop: '8px',
                                }}
                            >
                                <DualSliderContainer>
                                    <SliderTrack />
                                    {/* START YEAR SLIDER (Sage Green) */}
                                    <MultiRangeInput
                                        isLeft={true}
                                        type="range"
                                        min={yearBounds.min}
                                        max={yearBounds.max}
                                        value={range.min}
                                        onChange={(e) => {
                                            const val = Math.min(
                                                parseInt(e.target.value),
                                                range.max - 1,
                                            );
                                            setRange({ ...range, min: val });
                                        }}
                                    />
                                    {/* END YEAR SLIDER (Deep Gold) */}
                                    <MultiRangeInput
                                        type="range"
                                        min={yearBounds.min}
                                        max={yearBounds.max}
                                        value={range.max}
                                        onChange={(e) => {
                                            const val = Math.max(
                                                parseInt(e.target.value),
                                                range.min + 1,
                                            );
                                            setRange({ ...range, max: val });
                                        }}
                                    />
                                </DualSliderContainer>

                                <div
                                    style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        marginTop: '4px',
                                    }}
                                >
                                    <div
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '4px',
                                        }}
                                    >
                                        <div
                                            style={{
                                                width: '8px',
                                                height: '8px',
                                                borderRadius: '50%',
                                                background: '#365533',
                                            }}
                                        />
                                        <span
                                            style={{
                                                fontSize:
                                                    typography.sizes.small,
                                                color: '#365533',
                                                fontWeight: 700,
                                            }}
                                        >
                                            {t('map.from', { year: range.min })}
                                        </span>
                                    </div>

                                    <div
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '4px',
                                        }}
                                    >
                                        <span
                                            style={{
                                                fontSize:
                                                    typography.sizes.small,
                                                color: '#c48b32',
                                                fontWeight: 700,
                                            }}
                                        >
                                            {t('map.to', { year: range.max })}
                                        </span>
                                        <div
                                            style={{
                                                width: '8px',
                                                height: '8px',
                                                borderRadius: '50%',
                                                background: '#c48b32',
                                            }}
                                        />
                                    </div>
                                </div>
                            </div>
                        </SliderWrapper>
                        <MapFooter />
                    </ControlPanel>
                </ContentArea>
            </MainLayout>
        </>
    );
}
