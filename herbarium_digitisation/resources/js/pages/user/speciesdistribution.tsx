import { Fragment, useEffect, useState } from 'react';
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
import { ChevronDown, MapPin, RotateCcw } from 'lucide-react';
import { AppSidebar } from '@/components/app-sidebar';
import { AppFooter } from '@/components/app-footer';
import { PageContainer, typography } from '@/styles/shared';
import SuitabilityMapLayer, {
    FutureScenario,
    OccurrencePointsLayer,
    SuitabilityDistribution,
    SuitabilityLegend,
} from '@/components/SuitabilityMapLayer';

// Standard CMIP6 SSP naming (ssp<narrative><forcing>) -- the pipeline
// stores the raw code (e.g. "ssp126"); this is purely a display label.
const SSP_LABELS: Record<string, string> = {
    ssp126: 'SSP1-2.6',
    ssp370: 'SSP3-7.0',
    ssp585: 'SSP5-8.5',
};

function formatScenarioLabel(scenario: FutureScenario): string {
    const ssp = SSP_LABELS[scenario.ssp] ?? scenario.ssp;
    return `${scenario.gcm} · ${ssp} · ${scenario.period}`;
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
    // "current" sentinel, or a FutureScenario.name.
    const [selectedScenario, setSelectedScenario] = useState('current');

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
        setSelectedScenario('current');
        axios
            .get(`/api/species-distribution/${selectedPlantId}`)
            .then((res) => setDistribution(res.data))
            .finally(() => setLoading(false));
    }, [selectedPlantId]);

    const selectedScenarioObj = distribution?.futureScenarios?.find(
        (s) => s.name === selectedScenario,
    );
    const legendTitle = selectedScenarioObj
        ? `Continuous Suitability (${formatScenarioLabel(selectedScenarioObj)})`
        : 'Continuous Suitability';

    return (
        <>
            <MainLayout>
                <AppSidebar />
                <ContentArea>
                    <MapSection>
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
                                    <SuitabilityMapLayer
                                        distribution={distribution}
                                        scenarioName={
                                            selectedScenario === 'current'
                                                ? undefined
                                                : selectedScenario
                                        }
                                    />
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
                        <MapToolbar>
                            <ToolbarBtn
                                onClick={() => setResetSignal((v) => v + 1)}
                            >
                                <RotateCcw size={14} /> RESET VIEW
                            </ToolbarBtn>
                        </MapToolbar>
                        {distribution && (
                            <MapLegend>
                                <SuitabilityLegend title={legendTitle} />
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

                        {distribution &&
                            distribution.futureScenarios &&
                            distribution.futureScenarios.length > 0 && (
                                <PanelSection>
                                    <PanelLabel>Climate Scenario</PanelLabel>
                                    <SelectWrapper>
                                        <Select
                                            value={selectedScenario}
                                            onChange={(e) =>
                                                setSelectedScenario(
                                                    e.target.value,
                                                )
                                            }
                                        >
                                            <option value="current">
                                                Current climate
                                            </option>
                                            {distribution.futureScenarios.map(
                                                (s) => (
                                                    <option
                                                        key={s.name}
                                                        value={s.name}
                                                    >
                                                        {formatScenarioLabel(
                                                            s,
                                                        )}
                                                    </option>
                                                ),
                                            )}
                                        </Select>
                                        <SelectChevron size={16} />
                                    </SelectWrapper>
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
                                    <EnvCoords>
                                        <MapPin size={12} />
                                        Lat {envQuery.lat.toFixed(4)}, Lon{' '}
                                        {envQuery.lng.toFixed(4)}
                                    </EnvCoords>
                                    {envQuery.loading ? (
                                        <EmptyState>
                                            Loading environmental
                                            conditions…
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
