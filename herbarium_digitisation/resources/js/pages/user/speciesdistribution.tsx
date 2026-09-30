import { Fragment, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import {
    CircleMarker,
    MapContainer,
    TileLayer,
    useMap,
    useMapEvents,
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import axios from 'axios';
import {
    ChevronDown,
    Info,
    MapPin,
    MoveHorizontal,
    RotateCcw,
    X,
} from 'lucide-react';
import { AppSidebar } from '@/components/app-sidebar';
import { AppFooter } from '@/components/app-footer';
import { PageContainer, typography } from '@/styles/shared';
import {
    ChangeMapLayer,
    SwipeCompareLayer,
} from '@/components/SuitabilityCompareLayers';
import SuitabilityMapLayer, {
    ChangeLegend,
    FutureScenario,
    OccurrencePointsLayer,
    SuitabilityDistribution,
    SuitabilityLegend,
} from '@/components/SuitabilityMapLayer';

// The pipeline stores raw CMIP6/CHELSA codes (e.g. "ssp585", "2041-2070",
// "GFDL-ESM4"); everything below is display-only plain-language metadata,
// with a fallback to the raw code for anything not listed here.
const CURRENT_ACCENT = '#2563eb';
const FUTURE_ACCENT = '#d97706';

const PERIOD_INFO: Record<string, { label: string; years: string }> = {
    '2011-2040': { label: 'Near future', years: '2011–2040' },
    '2041-2070': { label: 'Mid-century', years: '2041–2070' },
    '2071-2100': { label: 'End of century', years: '2071–2100' },
};

const SSP_INFO: Record<
    string,
    { label: string; code: string; description: string }
> = {
    ssp126: {
        label: 'Low emissions',
        code: 'SSP1-2.6',
        description: 'Strong climate action',
    },
    ssp370: {
        label: 'Medium-high emissions',
        code: 'SSP3-7.0',
        description: 'Limited climate action',
    },
    ssp585: {
        label: 'High emissions',
        code: 'SSP5-8.5',
        description: 'Fossil-fuel heavy, strongest warming',
    },
};

const GCM_FULL_NAME: Record<string, string> = {
    'GFDL-ESM4':
        'Geophysical Fluid Dynamics Laboratory Earth System Model, version 4',
    'IPSL-CM6A-LR':
        'Institut Pierre-Simon Laplace Climate Model 6A, low resolution',
    'MPI-ESM1-2-HR':
        'Max Planck Institute Earth System Model 1.2, high resolution',
    'MRI-ESM2-0':
        'Meteorological Research Institute Earth System Model, version 2.0',
    'UKESM1-0-LL': 'UK Earth System Model, version 1.0, low resolution',
};

const periodLabel = (p: string) => PERIOD_INFO[p]?.label ?? p;
const sspLabel = (s: string) => SSP_INFO[s]?.label ?? s;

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
`;

const SelectChevron = styled(ChevronDown)`
    position: absolute;
    top: 50%;
    right: 0.5rem;
    transform: translateY(-50%);
    pointer-events: none;
    color: ${(props) => props.theme.mutedText};
`;

const ScenarioBadge = styled.div<{ $accent: string }>`
    position: absolute;
    top: 1rem;
    left: 4rem;
    z-index: 1000;
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    max-width: 22rem;
    padding: 0.55rem 0.9rem;
    background: ${(props) => props.theme.sidebar};
    border: 1px solid ${(props) => props.theme.background}80;
    border-left: 5px solid ${(props) => props.$accent};
    border-radius: 10px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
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
    max-width: 14rem;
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
    gap: 0.35rem;
    align-self: flex-start;
    padding: 0.4rem 0.75rem;
    background: ${(props) => props.theme.background};
    border: 1px solid ${(props) => props.theme.mutedText}55;
    border-radius: 999px;
    cursor: pointer;
    font-size: 0.85em;
    font-weight: 700;
    color: ${(props) => props.theme.text};
    transition:
        border-color 0.2s,
        color 0.2s;

    &:hover {
        border-color: ${(props) => props.$accent};
        color: ${(props) => props.$accent};
    }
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
    const [species, setSpecies] = useState<SpeciesOption[]>([]);
    const [selectedPlantId, setSelectedPlantId] = useState<number | null>(null);
    const [distribution, setDistribution] =
        useState<SuitabilityDistribution | null>(null);
    const [loading, setLoading] = useState(false);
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
                        'Failed to load environmental data.',
                }),
            );
    };

    useEffect(() => {
        axios.get('/api/species-distribution').then((res) => {
            setSpecies(res.data);
            if (res.data.length > 0) setSelectedPlantId(res.data[0].plant_id);
        });
    }, []);

    useEffect(() => {
        if (selectedPlantId === null) return;
        setLoading(true);
        setEnvQuery(null);
        setMode('current');
        setView('single');
        axios
            .get(`/api/species-distribution/${selectedPlantId}`)
            .then((res) => setDistribution(res.data))
            .finally(() => setLoading(false));
    }, [selectedPlantId]);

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
    const legendTitle = selectedScenarioObj
        ? `Future suitability · ${scenarioShort}`
        : 'Current climate suitability';
    const badgeTitle =
        effView === 'swipe'
            ? 'Comparing'
            : effView === 'change'
              ? 'Change vs current'
              : isFuture
                ? 'Future projection'
                : 'Current climate';
    const badgeDetail =
        effView === 'swipe'
            ? `Current climate ⟷ ${scenarioShort}`
            : effView === 'change'
              ? `${scenarioShort}, minus current climate`
              : selectedScenarioObj
                ? `${periodLabel(selectedScenarioObj.period)} (${PERIOD_INFO[selectedScenarioObj.period]?.years ?? selectedScenarioObj.period}) · ${sspLabel(selectedScenarioObj.ssp)}`
                : 'Baseline (historical) climate';
    const scenarioDescription = selectedScenarioObj
        ? `the ${periodLabel(selectedScenarioObj.period).toLowerCase()} (${PERIOD_INFO[selectedScenarioObj.period]?.years ?? selectedScenarioObj.period}) under ${sspLabel(selectedScenarioObj.ssp).toLowerCase()}`
        : '';
    const scenarioSummary =
        effView === 'swipe'
            ? `Left: current climate. Right: ${scenarioDescription}. Drag the handle on the map.`
            : effView === 'change'
              ? `Red = less suitable than today, blue = more suitable, for ${scenarioDescription}.`
              : `Habitat suitability for ${scenarioDescription}.`;

    return (
        <>
            <MainLayout>
                <AppSidebar />
                <ContentArea>
                    <MapSection ref={mapSectionRef}>
                        <MapContainer
                            zoomControl
                            style={{ height: '100%', width: '100%' }}
                            minZoom={2}
                            maxBounds={WORLD_BOUNDS}
                            maxBoundsViscosity={1.0}
                            center={[5, 105]}
                            zoom={4}
                        >
                            <TileLayer
                                url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}"
                                maxZoom={15}
                            />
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
                                        />
                                    ) : (
                                        <SuitabilityMapLayer
                                            distribution={distribution}
                                            scenarioName={
                                                selectedScenarioObj?.name
                                            }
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
                                <SwipeLabel $side="left">Current</SwipeLabel>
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
                                <RotateCcw size={14} /> RESET VIEW
                            </ToolbarBtn>
                        </MapToolbar>
                        {distribution && (
                            <MapLegend>
                                {effView === 'change' ? (
                                    <ChangeLegend
                                        title="Change from current climate"
                                        accent={accent}
                                    />
                                ) : (
                                    <SuitabilityLegend
                                        title={legendTitle}
                                        accent={accent}
                                    />
                                )}
                            </MapLegend>
                        )}
                    </MapSection>

                    <ControlPanel>
                        <PanelSection>
                            <PanelLabel>Species</PanelLabel>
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
                                <SelectChevron size={16} />
                            </SelectWrapper>
                            {species.length === 0 && !loading && (
                                <EmptyState>
                                    No published distribution models yet.
                                </EmptyState>
                            )}
                        </PanelSection>

                        {distribution && futureScenarios.length > 0 && (
                            <PanelSection>
                                <PanelLabel>Climate Scenario</PanelLabel>
                                <ModeToggle>
                                    <ModeButton
                                        $active={mode === 'current'}
                                        $accent={CURRENT_ACCENT}
                                        onClick={() => setMode('current')}
                                    >
                                        Current climate
                                    </ModeButton>
                                    <ModeButton
                                        $active={mode === 'future'}
                                        $accent={FUTURE_ACCENT}
                                        onClick={() => setMode('future')}
                                    >
                                        Future projection
                                    </ModeButton>
                                </ModeToggle>

                                {mode === 'current' && (
                                    <HelperText>
                                        Where the species is suitable under
                                        today&apos;s (baseline) climate. Switch
                                        to &quot;Future projection&quot; to see
                                        how that may change.
                                    </HelperText>
                                )}

                                {mode === 'future' && (
                                    <>
                                        <StepLabel>1. Time period</StepLabel>
                                        <OptionGrid
                                            $columns={periodOptions.length}
                                        >
                                            {periodOptions.map((p) => (
                                                <OptionButton
                                                    key={p}
                                                    $active={p === effPeriod}
                                                    $accent={FUTURE_ACCENT}
                                                    onClick={() => setPeriod(p)}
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
                                            2. Emissions level
                                        </StepLabel>
                                        <OptionGrid $columns={1}>
                                            {sspOptions.map((s) => (
                                                <OptionButton
                                                    key={s}
                                                    $active={s === effSsp}
                                                    $accent={FUTURE_ACCENT}
                                                    onClick={() => setSsp(s)}
                                                >
                                                    <OptionTitle>
                                                        {sspLabel(s)}
                                                        {SSP_INFO[s] &&
                                                            ` (${SSP_INFO[s].code})`}
                                                    </OptionTitle>
                                                    {SSP_INFO[s] && (
                                                        <OptionSub>
                                                            {
                                                                SSP_INFO[s]
                                                                    .description
                                                            }
                                                        </OptionSub>
                                                    )}
                                                </OptionButton>
                                            ))}
                                        </OptionGrid>

                                        <StepLabel>3. Climate model</StepLabel>
                                        <SelectWrapper>
                                            <Select
                                                value={effGcm}
                                                onChange={(e) =>
                                                    setGcm(e.target.value)
                                                }
                                            >
                                                {gcmOptions.map((g) => (
                                                    <option key={g} value={g}>
                                                        {g}
                                                    </option>
                                                ))}
                                            </Select>
                                            <SelectChevron size={16} />
                                        </SelectWrapper>
                                        <HelperText>
                                            {GCM_FULL_NAME[effGcm] ??
                                                'Which research model simulated the future climate.'}
                                        </HelperText>

                                        <StepLabel>Map view</StepLabel>
                                        <OptionGrid $columns={3}>
                                            <OptionButton
                                                $active={effView === 'single'}
                                                $accent={FUTURE_ACCENT}
                                                onClick={() =>
                                                    setView('single')
                                                }
                                            >
                                                <OptionTitle>
                                                    Scenario only
                                                </OptionTitle>
                                                <OptionSub>
                                                    Suitability map
                                                </OptionSub>
                                            </OptionButton>
                                            <OptionButton
                                                $active={effView === 'swipe'}
                                                $accent={FUTURE_ACCENT}
                                                onClick={() => setView('swipe')}
                                            >
                                                <OptionTitle>
                                                    Compare
                                                </OptionTitle>
                                                <OptionSub>
                                                    Drag to swipe
                                                </OptionSub>
                                            </OptionButton>
                                            <OptionButton
                                                $active={effView === 'change'}
                                                $accent={FUTURE_ACCENT}
                                                onClick={() =>
                                                    setView('change')
                                                }
                                            >
                                                <OptionTitle>
                                                    Change map
                                                </OptionTitle>
                                                <OptionSub>
                                                    Gain / loss
                                                </OptionSub>
                                            </OptionButton>
                                        </OptionGrid>
                                        <InfoBox>
                                            <strong>
                                                What you&apos;re seeing
                                            </strong>
                                            <span>{scenarioSummary}</span>
                                        </InfoBox>
                                    </>
                                )}

                                {mode === 'future' && (
                                    <InfoToggle
                                        $accent={FUTURE_ACCENT}
                                        onClick={() =>
                                            setShowGlossary((v) => !v)
                                        }
                                    >
                                        <Info size={14} />
                                        {showGlossary
                                            ? 'Hide explanation'
                                            : 'What do these mean?'}
                                        <ChevronDown
                                            size={14}
                                            style={{
                                                transform: showGlossary
                                                    ? 'rotate(180deg)'
                                                    : undefined,
                                            }}
                                        />
                                    </InfoToggle>
                                )}
                                {mode === 'future' && showGlossary && (
                                    <InfoBox>
                                        {
                                            <>
                                                <span>
                                                    <strong>
                                                        Time period:
                                                    </strong>{' '}
                                                    the 30-year window of future
                                                    climate used for the
                                                    projection.
                                                </span>
                                                <span>
                                                    <strong>
                                                        Emissions level:
                                                    </strong>{' '}
                                                    an assumed future path of
                                                    greenhouse-gas emissions (a
                                                    Shared Socioeconomic
                                                    Pathway, SSP). The code
                                                    number is the extra heating
                                                    by 2100 in W/m². Official
                                                    names: SSP1-2.6
                                                    &quot;Sustainability&quot;,
                                                    SSP3-7.0 &quot;Regional
                                                    rivalry&quot;, SSP5-8.5
                                                    &quot;Fossil-fuelled
                                                    development&quot;.
                                                    Differences between levels
                                                    are small in the near future
                                                    and grow later in the
                                                    century.
                                                </span>
                                                <span>
                                                    <strong>
                                                        Climate model:
                                                    </strong>{' '}
                                                    a computer simulation of the
                                                    global climate, built by a
                                                    research centre. Each model
                                                    gives slightly different
                                                    results.
                                                </span>
                                            </>
                                        }
                                    </InfoBox>
                                )}
                            </PanelSection>
                        )}

                        <PanelSection>
                            <PanelLabel>Environmental Conditions</PanelLabel>
                            {!envQuery && (
                                <EmptyState>
                                    Click anywhere on the map to see the
                                    climatic and edaphic conditions there.
                                </EmptyState>
                            )}
                            {envQuery && (
                                <>
                                    <EnvHeader>
                                        <EnvCoords>
                                            <MapPin size={12} />
                                            Lat {envQuery.lat.toFixed(4)}, Lon{' '}
                                            {envQuery.lng.toFixed(4)}
                                        </EnvCoords>
                                        <ClearButton
                                            onClick={() => setEnvQuery(null)}
                                            title="Remove the marker and readings"
                                        >
                                            <X size={12} /> Clear
                                        </ClearButton>
                                    </EnvHeader>
                                    {envQuery.loading ? (
                                        <EmptyState>
                                            Loading environmental conditions…
                                        </EmptyState>
                                    ) : envQuery.error ? (
                                        <EmptyState>
                                            {envQuery.error}
                                        </EmptyState>
                                    ) : (
                                        <EnvVariableList>
                                            {envQuery.variables?.map((v) => (
                                                <Fragment key={v.code}>
                                                    <EnvVariableTerm>
                                                        {v.label}
                                                    </EnvVariableTerm>
                                                    <EnvVariableValue>
                                                        {v.value !== null
                                                            ? `${v.value}${v.unit ? ' ' + v.unit : ''}`
                                                            : 'N/A'}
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
