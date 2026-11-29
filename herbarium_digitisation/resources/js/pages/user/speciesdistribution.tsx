import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import {
    CircleMarker,
    GeoJSON,
    MapContainer,
    Pane,
    Polyline,
    useMap,
    useMapEvents,
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { feature } from 'topojson-client';
import worldCountries from 'world-atlas/countries-50m.json';
import axios from 'axios';
import { landGeoJSON } from '@/lib/leafletLandMask';
import {
    Info,
    MapPin,
    MoveHorizontal,
    RotateCcw,
    X,
} from 'lucide-react';
import { AppSidebar } from '@/components/app-sidebar';
import { LoadingIndicator, LoadingOverlay } from '@/components/loading-indicator';
import { usePageReadiness } from '@/hooks/use-page-readiness';
import { AppFooter } from '@/components/app-footer';
import { PageContainer, selectChevron, typography } from '@/styles/shared';
import {
    ChangeMapLayer,
    SwipeCompareLayer,
} from '@/components/SuitabilityCompareLayers';
import SuitabilityMapLayer, {
    LayerStatus,
    ChangeLegend,
    FutureScenario,
    OccurrencePointsLayer,
    SuitabilityDistribution,
    SuitabilityLegend,
} from '@/components/SuitabilityMapLayer';
import { useTranslation } from '@/lib/i18n';

// The pipeline stores raw CMIP6/CHELSA codes (e.g. "ssp585", "2041-2070",
// "GFDL-ESM4"); everything below is display-only plain-language metadata,
// with a fallback to the raw code for anything not listed here.
const CURRENT_ACCENT = '#2563eb';
const FUTURE_ACCENT = '#d97706';

// Labels/descriptions live in the i18n dictionaries under `distribution.*`;
// these tables only map the raw codes to dictionary keys and fixed metadata.
const PERIOD_INFO: Record<
    string,
    { key: 'nearFuture' | 'midCentury' | 'endOfCentury'; years: string }
> = {
    '2011-2040': { key: 'nearFuture', years: '2011–2040' },
    '2041-2070': { key: 'midCentury', years: '2041–2070' },
    '2071-2100': { key: 'endOfCentury', years: '2071–2100' },
};

const SSP_INFO: Record<
    string,
    { key: 'ssp126' | 'ssp370' | 'ssp585'; code: string }
> = {
    ssp126: { key: 'ssp126', code: 'SSP1-2.6' },
    ssp370: { key: 'ssp370', code: 'SSP3-7.0' },
    ssp585: { key: 'ssp585', code: 'SSP5-8.5' },
};

const GCM_KEY: Record<string, 'gfdl' | 'ipsl' | 'mpi' | 'mri' | 'ukesm'> = {
    'GFDL-ESM4': 'gfdl',
    'IPSL-CM6A-LR': 'ipsl',
    'MPI-ESM1-2-HR': 'mpi',
    'MRI-ESM2-0': 'mri',
    'UKESM1-0-LL': 'ukesm',
};

const ENV_VAR_CODES = [
    'bio2',
    'bio4',
    'bio10',
    'bio16',
    'bio18',
    'bio19',
    'soc',
    'sand',
    'nitrogen',
] as const;
type EnvVarCode = (typeof ENV_VAR_CODES)[number];
const isEnvVarCode = (code: string): code is EnvVarCode =>
    (ENV_VAR_CODES as readonly string[]).includes(code);

const unique = (values: string[]) => Array.from(new Set(values)).sort();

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

const MapToolbar = styled.div`
    position: absolute;
    bottom: 2rem;
    left: 2rem;
    z-index: 1000;
    display: flex;
    align-items: stretch;
    background: ${(props) => props.theme.sidebar};
    border: 1px solid ${(props) => props.theme.background}80;
    border-radius: 10px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
    overflow: hidden;
`;

const ToolbarBtn = styled.button`
    display: flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.7rem 1.1rem;
    background: transparent;
    color: ${(props) => props.theme.text};
    border: none;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    letter-spacing: 0.04em;
    cursor: pointer;
    transition:
        background 0.2s,
        color 0.2s;

    &:hover {
        background: ${(props) => props.theme.background};
    }
`;

const MapLegend = styled.div`
    position: absolute;
    bottom: 2rem;
    right: 1.5rem;
    z-index: 1000;
    background: ${(props) => props.theme.sidebar};
    border: 1px solid ${(props) => props.theme.background}80;
    border-radius: 10px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
    padding: 0.65rem 0.9rem;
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
    gap: 0.6rem;
`;

const PanelLabel = styled.label`
    font-size: ${typography.sizes.small};
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: ${(props) => props.theme.mutedText};
`;

const SelectWrapper = styled.div`
    position: relative;
    display: flex;
`;

const Select = styled.select`
    appearance: none;
    width: 100%;
    background: ${(props) => props.theme.background};
    color: ${(props) => props.theme.text};
    border: 1px solid ${(props) => props.theme.background};
    border-radius: 10px;
    padding: 0.65rem 0.75rem;
    font-size: ${typography.sizes.small};
    ${selectChevron}
`;

const ScenarioBadge = styled.div<{ $accent: string }>`
    position: absolute;
    top: 1rem;
    left: 4rem;
    z-index: 1000;
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    padding: 0.55rem 0.9rem;
    background: ${(props) => props.theme.sidebar};
    border: 1px solid ${(props) => props.theme.background}80;
    border-left: 5px solid ${(props) => props.$accent};
    border-radius: 10px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
    white-space: nowrap;
`;

const BadgeTitle = styled.span<{ $accent: string }>`
    font-size: ${typography.sizes.small};
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: ${(props) => props.$accent};
`;

const BadgeDetail = styled.span`
    font-size: ${typography.sizes.small};
    color: ${(props) => props.theme.text};
`;

const SwipeDivider = styled.div`
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: 1000;
    width: 28px;
    transform: translateX(-50%);
    cursor: ew-resize;
    touch-action: none;
    display: flex;
    align-items: center;
    justify-content: center;

    &::before {
        content: '';
        position: absolute;
        top: 0;
        bottom: 0;
        left: 50%;
        width: 3px;
        transform: translateX(-50%);
        background: #ffffff;
        box-shadow: 0 0 6px rgba(0, 0, 0, 0.55);
    }
`;

const SwipeHandle = styled.div`
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: #ffffff;
    color: #1f2937;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
`;

const SwipeLabel = styled.span<{ $side: 'left' | 'right' }>`
    position: absolute;
    top: 5rem;
    ${(props) => (props.$side === 'left' ? 'right: 1.2rem;' : 'left: 1.2rem;')}
    padding: 0.3rem 0.65rem;
    border-radius: 8px;
    background: rgba(17, 24, 39, 0.82);
    color: #ffffff;
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    white-space: nowrap;
    pointer-events: none;
`;

const ModeToggle = styled.div`
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.25rem;
    padding: 0.25rem;
    background: ${(props) => props.theme.background};
    border-radius: 10px;
`;

const ModeButton = styled.button<{ $active: boolean; $accent: string }>`
    padding: 0.55rem 0.5rem;
    border: none;
    border-radius: 8px;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    cursor: pointer;
    background: ${(props) => (props.$active ? props.$accent : 'transparent')};
    color: ${(props) => (props.$active ? '#ffffff' : props.theme.text)};
    transition:
        background 0.2s,
        color 0.2s;
`;

const StepLabel = styled.span`
    font-size: ${typography.sizes.small};
    font-weight: 600;
    color: ${(props) => props.theme.text};
`;

const HelperText = styled.span`
    font-size: 0.8em;
    color: ${(props) => props.theme.mutedText};
`;

const OptionGrid = styled.div<{ $columns: number }>`
    display: grid;
    grid-template-columns: repeat(${(props) => props.$columns}, 1fr);
    gap: 0.4rem;
`;

const OptionButton = styled.button<{ $active: boolean; $accent: string }>`
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.15rem;
    padding: 0.55rem 0.65rem;
    text-align: left;
    cursor: pointer;
    color: ${(props) => props.theme.text};
    background: ${(props) =>
        props.$active ? `${props.$accent}18` : props.theme.background};
    border: 1.5px solid
        ${(props) => (props.$active ? props.$accent : 'transparent')};
    border-radius: 10px;
    transition:
        border-color 0.2s,
        background 0.2s;

    &:hover {
        border-color: ${(props) => props.$accent};
    }
`;

const OptionTitle = styled.span`
    font-size: ${typography.sizes.small};
    font-weight: 700;
`;

const OptionSub = styled.span`
    font-size: 0.75em;
    color: ${(props) => props.theme.mutedText};
`;


const InfoToggle = styled.button<{ $accent: string }>`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    width: 1.15rem;
    height: 1.15rem;
    border: 1px solid ${(props) => props.$accent}60;
    border-radius: 50%;
    background: ${(props) => props.$accent}18;
    color: ${(props) => props.$accent};
    cursor: pointer;
    flex-shrink: 0;

    &:hover,
    &[data-state='open'] {
        background: ${(props) => props.$accent};
        color: ${(props) => props.theme.cardBg};
    }
`;

const LabelWithInfo = styled.div`
    display: flex;
    align-items: center;
    gap: 0.35rem;
`;

const InfoBox = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.7rem 0.8rem;
    background: ${(props) => props.theme.background};
    border-radius: 10px;
    font-size: 0.8em;
    line-height: 1.45;
    color: ${(props) => props.theme.text};
`;

const EmptyState = styled.div`
    padding: 2rem;
    text-align: center;
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.small};
`;

const EnvVariableList = styled.dl`
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.4rem 0.75rem;
    margin: 0;
    font-size: ${typography.sizes.small};
`;

const EnvVariableTerm = styled.dt`
    color: ${(props) => props.theme.mutedText};
`;

const EnvVariableValue = styled.dd`
    margin: 0;
    font-weight: 600;
    text-align: right;
    white-space: nowrap;
`;

const EnvHeader = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
`;

const ClearButton = styled.button`
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.3rem 0.75rem;
    background: #ffffff;
    border: 1.5px solid #dc2626;
    border-radius: 999px;
    cursor: pointer;
    font-size: 0.8em;
    font-weight: 700;
    color: #dc2626;
    transition:
        background 0.2s,
        color 0.2s;

    &:hover {
        background: #dc2626;
        color: #ffffff;
    }
`;

const EnvCoords = styled.span`
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    align-self: flex-start;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.8em;
    font-variant-numeric: tabular-nums;
    color: ${(props) => props.theme.mutedText};
    background: ${(props) => props.theme.background};
    border-radius: 999px;
    padding: 0.25rem 0.7rem;

    svg {
        flex: none;
        color: #2563eb;
    }
`;

const WORLD_BOUNDS: L.LatLngBoundsExpression = [
    [-85, -180],
    [85, 180],
];

// Offline vector basemap (same source/approach as map.tsx's LocalBasemap) --
// bundled world-atlas land/country outlines, no tile server or internet
// required. landGeoJSON itself comes from lib/leafletLandMask.ts, shared
// with the raster land-mask so the drawn coastline and the mask are always
// the exact same shape.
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
// next to the suitability overlay.
function countryFillColor(f: any, dark: boolean): string {
    const key = String(f?.id ?? f?.properties?.name ?? '');
    const hash = hashString(key);
    const hue = 68 + (hash % 55);
    const sat = 26 + (hash % 14);
    const light = dark ? 15 + (hash % 7) : 76 + (hash % 12);
    return `hsl(${hue}, ${sat}%, ${light}%)`;
}

// Matching-resolution (10m) Asia-region country fill, layered on top of the
// coarse 50m world-atlas countries below.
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

function AsiaDetailBasemap({
    dark,
    onSettled,
}: {
    dark: boolean;
    onSettled?: (ok: boolean) => void;
}) {
    const [countriesAsia, setCountriesAsia] = useState<any>(null);
    const settledRef = useRef(onSettled);
    useEffect(() => {
        settledRef.current = onSettled;
    });

    useEffect(() => {
        let cancelled = false;
        loadCountriesAsia()
            .then((data) => {
                if (cancelled) return;
                setCountriesAsia(data);
                settledRef.current?.(true);
            })
            .catch(() => {
                // The coarse world outline is still drawn, so the map is usable without it.
                if (!cancelled) settledRef.current?.(false);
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

function LocalBasemap({ dark, onDetailSettled }: { dark: boolean; onDetailSettled?: (ok: boolean) => void }) {
    const map = useMap();

    useEffect(() => {
        map.getContainer().style.background = dark ? '#141a26' : '#9fcbe0';
    }, [dark, map]);

    return (
        // Own pane, z-index below Leaflet's default tilePane (200) -- unlike
        // map.tsx, SuitabilityMapLayer/ChangeMapLayer/SwipeCompareLayer draw
        // into tilePane (or a 250-indexed pane for the swipe compare) when no
        // explicit pane is given, so the basemap must sit below all of them
        // rather than just below overlayPane (400).
        <Pane name="basemapPane" style={{ zIndex: 150 }}>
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
            <AsiaDetailBasemap dark={dark} onSettled={onDetailSettled} />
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

// Reports once Leaflet has a size and view, i.e. layers can be drawn into it.
function MapReadySignal({ onReady }: { onReady: () => void }) {
    const map = useMap();
    useEffect(() => {
        map.whenReady(onReady);
    }, [map, onReady]);
    return null;
}

interface SpeciesOption {
    plant_id: number;
    species_binomial: string;
}

function FitDistributionBounds({
    distribution,
    resetSignal,
}: {
    distribution: SuitabilityDistribution | null;
    resetSignal: number;
}) {
    const map = useMap();

    useEffect(() => {
        if (!distribution) return;
        const { west, south, east, north } = distribution.bounds;
        map.fitBounds(
            [
                [south, west],
                [north, east],
            ],
            { padding: [40, 40] },
        );
        // resetSignal is intentionally in the deps so clicking "Reset View" re-fits
        // even when the distribution object itself hasn't changed.
    }, [distribution, resetSignal, map]);

    return null;
}

function EnvironmentalClickHandler({
    onMapClick,
}: {
    onMapClick: (lat: number, lng: number) => void;
}) {
    useMapEvents({
        click(e) {
            onMapClick(e.latlng.lat, e.latlng.lng);
        },
    });

    return null;
}

interface EnvVariable {
    code: string;
    label: string;
    unit: string;
    value: number | null;
}

interface EnvQuery {
    lat: number;
    lng: number;
    loading: boolean;
    variables?: EnvVariable[];
    error?: string;
}

export default function SpeciesDistribution() {
    const { t } = useTranslation();
    const periodLabel = (p: string) => {
        const info = PERIOD_INFO[p];
        return info ? t(`distribution.periods.${info.key}`) : p;
    };
    const sspLabel = (s: string) => {
        const info = SSP_INFO[s];
        return info ? t(`distribution.ssp.${info.key}`) : s;
    };
    const envVarLabel = (v: EnvVariable) =>
        isEnvVarCode(v.code) ? t(`distribution.env.vars.${v.code}`) : v.label;

    const [species, setSpecies] = useState<SpeciesOption[]>([]);
    const [selectedPlantId, setSelectedPlantId] = useState<number | null>(null);
    const [distribution, setDistribution] =
        useState<SuitabilityDistribution | null>(null);
    // Everything the first view needs: the model list, the selected model's data, the
    // basemap detail, the map itself and the suitability raster actually drawn.
    const readiness = usePageReadiness(['models', 'distribution', 'basemap', 'map', 'raster']);
    const { run, set } = readiness;
    const loading = !readiness.settled;
    const loadError = ['models', 'distribution', 'raster'].some((key) => readiness.failed.includes(key));
    const onLayerStatus = useCallback(
        (status: LayerStatus) =>
            set('raster', status === 'loading' ? 'pending' : status === 'ready' ? 'ready' : 'failed'),
        [set],
    );
    const onBasemapSettled = useCallback(() => set('basemap', 'ready'), [set]);
    const onMapReady = useCallback(() => set('map', 'ready'), [set]);
    const [resetSignal, setResetSignal] = useState(0);
    const [envQuery, setEnvQuery] = useState<EnvQuery | null>(null);
    const [mode, setMode] = useState<'current' | 'future'>('current');
    // Raw picks; the effective values below fall back to the first
    // available option so a stale pick never points at a missing scenario.
    const [period, setPeriod] = useState('');
    const [ssp, setSsp] = useState('');
    const [gcm, setGcm] = useState('');
    const [showGlossary, setShowGlossary] = useState(false);
    const [view, setView] = useState<'single' | 'swipe' | 'change'>('single');
    const [swipePos, setSwipePos] = useState(0.5);

    // Environmental conditions are read for one specific scenario/raster, so a
    // stale lat/lng query must be cleared whenever the scenario it was taken
    // against changes -- otherwise the panel keeps showing values for the
    // previous period/emissions/model/view until the user re-clicks the map.
    const updatePeriod = (p: string) => {
        setPeriod(p);
        setEnvQuery(null);
    };
    const updateSsp = (s: string) => {
        setSsp(s);
        setEnvQuery(null);
    };
    const updateGcm = (g: string) => {
        setGcm(g);
        setEnvQuery(null);
    };
    const updateView = (v: 'single' | 'swipe' | 'change') => {
        setView(v);
        setEnvQuery(null);
    };
    const mapSectionRef = useRef<HTMLDivElement>(null);
    const draggingRef = useRef(false);

    const handleDividerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!draggingRef.current || !mapSectionRef.current) return;
        const rect = mapSectionRef.current.getBoundingClientRect();
        const pos = (e.clientX - rect.left) / rect.width;
        setSwipePos(Math.min(0.98, Math.max(0.02, pos)));
    };

    const handleMapClick = (lat: number, lng: number) => {
        setEnvQuery({ lat, lng, loading: true });
        axios
            .get('/api/environmental-conditions', { params: { lat, lng } })
            .then((res) =>
                setEnvQuery({
                    lat,
                    lng,
                    loading: false,
                    variables: res.data.variables,
                }),
            )
            .catch((err) =>
                setEnvQuery({
                    lat,
                    lng,
                    loading: false,
                    error:
                        err.response?.data?.error ??
                        t('distribution.env.loadError'),
                }),
            );
    };

    useEffect(() => {
        // Nothing to draw if there is no model to show: those parts are finished, not pending.
        const nothingToShow = () => {
            set('distribution', 'ready');
            set('raster', 'ready');
        };
        run('models', async () => {
            const res = await axios.get('/api/species-distribution');
            setSpecies(res.data);
            if (res.data.length > 0) setSelectedPlantId(res.data[0].plant_id);
            else nothingToShow();
        }).catch(nothingToShow);
    }, [run, set]);

    useEffect(() => {
        if (selectedPlantId === null) return;
        let stale = false;
        setEnvQuery(null);
        setMode('current');
        setView('single');
        // The new model's raster is pending until its layer reports it has drawn.
        set('raster', 'pending');
        run('distribution', async () => {
            const res = await axios.get(`/api/species-distribution/${selectedPlantId}`);
            if (!stale) setDistribution(res.data);
        }).catch(() => {
            // No data means no raster to wait for.
            if (!stale) set('raster', 'ready');
        });
        return () => {
            stale = true;
        };
    }, [selectedPlantId, run, set]);

    const futureScenarios: FutureScenario[] =
        distribution?.futureScenarios ?? [];
    const periodOptions = unique(futureScenarios.map((s) => s.period));
    const effPeriod = periodOptions.includes(period)
        ? period
        : (periodOptions[0] ?? '');
    const sspOptions = unique(
        futureScenarios.filter((s) => s.period === effPeriod).map((s) => s.ssp),
    );
    const effSsp = sspOptions.includes(ssp) ? ssp : (sspOptions[0] ?? '');
    const gcmOptions = unique(
        futureScenarios
            .filter((s) => s.period === effPeriod && s.ssp === effSsp)
            .map((s) => s.gcm),
    );
    const effGcm = gcmOptions.includes(gcm) ? gcm : (gcmOptions[0] ?? '');

    const selectedScenarioObj =
        mode === 'future'
            ? futureScenarios.find(
                  (s) =>
                      s.period === effPeriod &&
                      s.ssp === effSsp &&
                      s.gcm === effGcm,
              )
            : undefined;
    const isFuture = selectedScenarioObj !== undefined;
    const accent = isFuture ? FUTURE_ACCENT : CURRENT_ACCENT;
    const effView = isFuture ? view : 'single';
    const scenarioShort = selectedScenarioObj
        ? `${periodLabel(selectedScenarioObj.period)} · ${sspLabel(selectedScenarioObj.ssp)}`
        : '';
    const badgeTitle =
        effView === 'swipe'
            ? t('distribution.badge.comparing')
            : effView === 'change'
              ? t('distribution.badge.changeVsCurrent')
              : isFuture
                ? t('distribution.badge.futureProjection')
                : t('distribution.badge.currentClimate');
    const badgeDetail =
        effView === 'swipe'
            ? t('distribution.badge.currentVsScenario', {
                  scenario: scenarioShort,
              })
            : effView === 'change'
              ? t('distribution.badge.minusCurrent', {
                    scenario: scenarioShort,
                })
              : selectedScenarioObj
                ? `${periodLabel(selectedScenarioObj.period)} (${PERIOD_INFO[selectedScenarioObj.period]?.years ?? selectedScenarioObj.period}) · ${sspLabel(selectedScenarioObj.ssp)}`
                : t('distribution.badge.baseline');

    return (
        <>
            <MainLayout>
                <AppSidebar />
                <ContentArea>
                    <MapSection ref={mapSectionRef}>
                        {/* first load: covers the map only; the side panel stays usable */}
                        {!readiness.ready && <LoadingOverlay page />}
                        <MapContainer
                            zoomControl
                            preferCanvas
                            style={{ height: '100%', width: '100%' }}
                            minZoom={2}
                            maxBounds={WORLD_BOUNDS}
                            maxBoundsViscosity={1.0}
                            center={[5, 105]}
                            zoom={4}
                        >
                            <LocalBasemap dark={false} onDetailSettled={onBasemapSettled} />
                            <MapReadySignal onReady={onMapReady} />
                            {distribution && (
                                <>
                                    <FitDistributionBounds
                                        distribution={distribution}
                                        resetSignal={resetSignal}
                                    />
                                    {effView === 'swipe' &&
                                    selectedScenarioObj ? (
                                        <SwipeCompareLayer
                                            distribution={distribution}
                                            scenarioName={
                                                selectedScenarioObj.name
                                            }
                                            position={swipePos}
                                            landMasked
                                            onStatus={onLayerStatus}
                                        />
                                    ) : effView === 'change' &&
                                      selectedScenarioObj ? (
                                        <ChangeMapLayer
                                            currentUrl={
                                                distribution.urls.tif.continuous
                                            }
                                            scenarioUrl={
                                                selectedScenarioObj.url
                                            }
                                            landMasked
                                            onStatus={onLayerStatus}
                                        />
                                    ) : (
                                        <SuitabilityMapLayer
                                            distribution={distribution}
                                            scenarioName={
                                                selectedScenarioObj?.name
                                            }
                                            landMasked
                                            onStatus={onLayerStatus}
                                        />
                                    )}
                                    {distribution.occurrencePoints && (
                                        <OccurrencePointsLayer
                                            points={
                                                distribution.occurrencePoints
                                            }
                                        />
                                    )}
                                </>
                            )}
                            <EnvironmentalClickHandler
                                onMapClick={handleMapClick}
                            />
                            {envQuery && (
                                <CircleMarker
                                    center={[envQuery.lat, envQuery.lng]}
                                    radius={7}
                                    pathOptions={{
                                        color: '#2563eb',
                                        weight: 2,
                                        fillColor: '#2563eb',
                                        fillOpacity: 0.25,
                                    }}
                                    interactive={false}
                                />
                            )}
                        </MapContainer>
                        {readiness.ready && loading && <LoadingOverlay />}
                        {distribution && (
                            <ScenarioBadge $accent={accent}>
                                <BadgeTitle $accent={accent}>
                                    {badgeTitle}
                                </BadgeTitle>
                                <BadgeDetail>{badgeDetail}</BadgeDetail>
                            </ScenarioBadge>
                        )}
                        {distribution && effView === 'swipe' && (
                            <SwipeDivider
                                style={{ left: `${swipePos * 100}%` }}
                                onPointerDown={(e) => {
                                    draggingRef.current = true;
                                    e.currentTarget.setPointerCapture(
                                        e.pointerId,
                                    );
                                }}
                                onPointerMove={handleDividerMove}
                                onPointerUp={(e) => {
                                    draggingRef.current = false;
                                    e.currentTarget.releasePointerCapture(
                                        e.pointerId,
                                    );
                                }}
                            >
                                <SwipeLabel $side="left">
                                    {t('distribution.swipeCurrent')}
                                </SwipeLabel>
                                <SwipeLabel $side="right">
                                    {scenarioShort}
                                </SwipeLabel>
                                <SwipeHandle>
                                    <MoveHorizontal size={18} />
                                </SwipeHandle>
                            </SwipeDivider>
                        )}
                        <MapToolbar>
                            <ToolbarBtn
                                onClick={() => setResetSignal((v) => v + 1)}
                            >
                                <RotateCcw size={14} /> {t('map.resetView')}
                            </ToolbarBtn>
                        </MapToolbar>
                        {distribution && (
                            <MapLegend>
                                {effView === 'change' ? (
                                    <ChangeLegend
                                        title={t('distribution.legendChange')}
                                        accent={accent}
                                    />
                                ) : (
                                    <SuitabilityLegend accent={accent} />
                                )}
                            </MapLegend>
                        )}
                    </MapSection>

                    <ControlPanel>
                        <PanelSection>
                            <PanelLabel>{t('distribution.species')}</PanelLabel>
                            <SelectWrapper>
                                <Select
                                    value={selectedPlantId ?? ''}
                                    onChange={(e) =>
                                        setSelectedPlantId(
                                            Number(e.target.value),
                                        )
                                    }
                                >
                                    {species.map((s) => (
                                        <option
                                            key={s.plant_id}
                                            value={s.plant_id}
                                        >
                                            {s.species_binomial}
                                        </option>
                                    ))}
                                </Select>
                            </SelectWrapper>
                            {loadError && (
                                <EmptyState role="alert">
                                    {t('distribution.loadError')}
                                </EmptyState>
                            )}
                            {species.length === 0 && !loading && !loadError && (
                                <EmptyState>
                                    {t('distribution.noModels')}
                                </EmptyState>
                            )}
                        </PanelSection>

                        {distribution && futureScenarios.length > 0 && (
                            <PanelSection>
                                <LabelWithInfo>
                                    <PanelLabel>
                                        {t('distribution.climateScenario')}
                                    </PanelLabel>
                                    {mode === 'future' && (
                                        <InfoToggle
                                            type="button"
                                            $accent={FUTURE_ACCENT}
                                            aria-label={t(
                                                showGlossary
                                                    ? 'distribution.hideExplanation'
                                                    : 'distribution.whatDoTheseMean',
                                            )}
                                            aria-expanded={showGlossary}
                                            data-state={
                                                showGlossary ? 'open' : 'closed'
                                            }
                                            onClick={() =>
                                                setShowGlossary((v) => !v)
                                            }
                                        >
                                            <Info size={14} />
                                        </InfoToggle>
                                    )}
                                </LabelWithInfo>
                                <ModeToggle>
                                    <ModeButton
                                        $active={mode === 'current'}
                                        $accent={CURRENT_ACCENT}
                                        onClick={() => setMode('current')}
                                    >
                                        {t('distribution.currentClimate')}
                                    </ModeButton>
                                    <ModeButton
                                        $active={mode === 'future'}
                                        $accent={FUTURE_ACCENT}
                                        onClick={() => setMode('future')}
                                    >
                                        {t('distribution.futureProjection')}
                                    </ModeButton>
                                </ModeToggle>

                                {mode === 'current' && (
                                    <HelperText>
                                        {t('distribution.currentHelp')}
                                    </HelperText>
                                )}

                                {mode === 'future' && showGlossary && (
                                    <InfoBox>
                                        {
                                            <>
                                                <span>
                                                    <strong>
                                                        {t(
                                                            'distribution.glossary.periodLabel',
                                                        )}
                                                    </strong>{' '}
                                                    {t(
                                                        'distribution.glossary.periodBody',
                                                    )}
                                                </span>
                                                <span>
                                                    <strong>
                                                        {t(
                                                            'distribution.glossary.emissionsLabel',
                                                        )}
                                                    </strong>{' '}
                                                    {t(
                                                        'distribution.glossary.emissionsBody',
                                                    )}
                                                </span>
                                                <span>
                                                    <strong>
                                                        {t(
                                                            'distribution.glossary.modelLabel',
                                                        )}
                                                    </strong>{' '}
                                                    {t(
                                                        'distribution.glossary.modelBody',
                                                    )}
                                                </span>
                                            </>
                                        }
                                    </InfoBox>
                                )}

                                {mode === 'future' && (
                                    <>
                                        <StepLabel>
                                            {t('distribution.step1Period')}
                                        </StepLabel>
                                        <OptionGrid
                                            $columns={periodOptions.length}
                                        >
                                            {periodOptions.map((p) => (
                                                <OptionButton
                                                    key={p}
                                                    $active={p === effPeriod}
                                                    $accent={FUTURE_ACCENT}
                                                    onClick={() =>
                                                        updatePeriod(p)
                                                    }
                                                >
                                                    <OptionTitle>
                                                        {periodLabel(p)}
                                                    </OptionTitle>
                                                    <OptionSub>
                                                        {PERIOD_INFO[p]
                                                            ?.years ?? p}
                                                    </OptionSub>
                                                </OptionButton>
                                            ))}
                                        </OptionGrid>

                                        <StepLabel>
                                            {t('distribution.step2Emissions')}
                                        </StepLabel>
                                        <OptionGrid $columns={1}>
                                            {sspOptions.map((s) => (
                                                <OptionButton
                                                    key={s}
                                                    $active={s === effSsp}
                                                    $accent={FUTURE_ACCENT}
                                                    onClick={() =>
                                                        updateSsp(s)
                                                    }
                                                >
                                                    <OptionTitle>
                                                        {sspLabel(s)}
                                                        {SSP_INFO[s] &&
                                                            ` (${SSP_INFO[s].code})`}
                                                    </OptionTitle>
                                                    {SSP_INFO[s] && (
                                                        <OptionSub>
                                                            {t(
                                                                `distribution.sspDescription.${SSP_INFO[s].key}`,
                                                            )}
                                                        </OptionSub>
                                                    )}
                                                </OptionButton>
                                            ))}
                                        </OptionGrid>

                                        <StepLabel>
                                            {t('distribution.step3Model')}
                                        </StepLabel>
                                        <HelperText>
                                            {t('distribution.modelIntro')}
                                        </HelperText>
                                        <SelectWrapper>
                                            <Select
                                                value={effGcm}
                                                onChange={(e) =>
                                                    updateGcm(e.target.value)
                                                }
                                            >
                                                {gcmOptions.map((g) => (
                                                    <option key={g} value={g}>
                                                        {g}
                                                    </option>
                                                ))}
                                            </Select>
                                        </SelectWrapper>
                                        <HelperText>
                                            {GCM_KEY[effGcm]
                                                ? t(
                                                      `distribution.gcm.${GCM_KEY[effGcm]}`,
                                                  )
                                                : t('distribution.modelHelp')}
                                        </HelperText>

                                        <StepLabel>
                                            {t('distribution.mapView')}
                                        </StepLabel>
                                        <OptionGrid $columns={3}>
                                            <OptionButton
                                                $active={effView === 'single'}
                                                $accent={FUTURE_ACCENT}
                                                onClick={() =>
                                                    updateView('single')
                                                }
                                            >
                                                <OptionTitle>
                                                    {t(
                                                        'distribution.scenarioOnly',
                                                    )}
                                                </OptionTitle>
                                                <OptionSub>
                                                    {t(
                                                        'distribution.suitabilityMap',
                                                    )}
                                                </OptionSub>
                                            </OptionButton>
                                            <OptionButton
                                                $active={effView === 'swipe'}
                                                $accent={FUTURE_ACCENT}
                                                onClick={() =>
                                                    updateView('swipe')
                                                }
                                            >
                                                <OptionTitle>
                                                    {t('distribution.compare')}
                                                </OptionTitle>
                                                <OptionSub>
                                                    {t(
                                                        'distribution.dragToSwipe',
                                                    )}
                                                </OptionSub>
                                            </OptionButton>
                                            <OptionButton
                                                $active={effView === 'change'}
                                                $accent={FUTURE_ACCENT}
                                                onClick={() =>
                                                    updateView('change')
                                                }
                                            >
                                                <OptionTitle>
                                                    {t(
                                                        'distribution.changeMap',
                                                    )}
                                                </OptionTitle>
                                                <OptionSub>
                                                    {t('distribution.gainLoss')}
                                                </OptionSub>
                                            </OptionButton>
                                        </OptionGrid>
                                    </>
                                )}
                            </PanelSection>
                        )}

                        <PanelSection>
                            <PanelLabel>
                                {t('distribution.env.title')}
                            </PanelLabel>
                            {!envQuery && (
                                <EmptyState>
                                    {t('distribution.env.clickHint')}
                                </EmptyState>
                            )}
                            {envQuery && (
                                <>
                                    <EnvHeader>
                                        <EnvCoords>
                                            <MapPin size={12} />
                                            {t('distribution.env.coords', {
                                                lat: envQuery.lat.toFixed(4),
                                                lng: envQuery.lng.toFixed(4),
                                            })}
                                        </EnvCoords>
                                        <ClearButton
                                            onClick={() => setEnvQuery(null)}
                                            title={t(
                                                'distribution.env.clearTitle',
                                            )}
                                        >
                                            <X size={12} />{' '}
                                            {t('distribution.env.clear')}
                                        </ClearButton>
                                    </EnvHeader>
                                    {envQuery.loading ? (
                                        <LoadingIndicator
                                            label={t('distribution.env.loading')}
                                        />
                                    ) : envQuery.error ? (
                                        <EmptyState>
                                            {envQuery.error}
                                        </EmptyState>
                                    ) : (
                                        <EnvVariableList>
                                            {envQuery.variables?.map((v) => (
                                                <Fragment key={v.code}>
                                                    <EnvVariableTerm>
                                                        {envVarLabel(v)}
                                                    </EnvVariableTerm>
                                                    <EnvVariableValue>
                                                        {v.value !== null
                                                            ? `${v.value.toFixed(2)}${v.unit ? ' ' + v.unit : ''}`
                                                            : t(
                                                                  'distribution.env.na',
                                                              )}
                                                    </EnvVariableValue>
                                                </Fragment>
                                            ))}
                                        </EnvVariableList>
                                    )}
                                </>
                            )}
                        </PanelSection>

                        <MapFooter />
                    </ControlPanel>
                </ContentArea>
            </MainLayout>
        </>
    );
}
