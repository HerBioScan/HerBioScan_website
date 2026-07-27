import React, { useEffect, useState } from 'react';
import styled from 'styled-components';
import { MapContainer, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import axios from 'axios';
import { ChevronDown, RotateCcw } from 'lucide-react';
import { AppSidebar } from '@/components/app-sidebar';
import { AppFooter } from '@/components/app-footer';
import { formatScientificName } from '@/lib/formatScientificName';
import { PageContainer, typography } from '@/styles/shared';
import SuitabilityMapLayer, {
    LAYER_LABELS,
    SuitabilityDistribution,
    SuitabilityLegend,
    SuitabilityLayerKey,
} from '@/components/SuitabilityMapLayer';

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

const ButtonGroup = styled.div`
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
`;

const ChoiceButton = styled.button<{ $active: boolean }>`
    padding: 0.5rem 0.8rem;
    border-radius: 8px;
    border: 1px solid
        ${(props) =>
            props.$active ? props.theme.accent : `${props.theme.mutedText}40`};
    background: ${(props) =>
        props.$active ? props.theme.accent : 'transparent'};
    color: ${(props) => (props.$active ? 'white' : props.theme.text)};
    font-size: ${typography.sizes.small};
    font-weight: 600;
    cursor: pointer;
    transition:
        background 0.2s,
        color 0.2s;
`;

const MetricsGrid = styled.div`
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem 1rem;
    font-size: ${typography.sizes.small};

    dt {
        color: ${(props) => props.theme.mutedText};
    }
    dd {
        margin: 0;
        font-weight: 700;
    }
`;

const EmptyState = styled.div`
    padding: 2rem;
    text-align: center;
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.small};
`;

const WORLD_BOUNDS: L.LatLngBoundsExpression = [
    [-85, -180],
    [85, 180],
];

interface SpeciesOption {
    plant_id: number;
    species_binomial: string;
    ensemble_auc: number | null;
    ensemble_tss: number | null;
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

export default function SpeciesDistribution() {
    const [species, setSpecies] = useState<SpeciesOption[]>([]);
    const [selectedPlantId, setSelectedPlantId] = useState<number | null>(null);
    const [distribution, setDistribution] =
        useState<SuitabilityDistribution | null>(null);
    const [layer, setLayer] = useState<SuitabilityLayerKey>('continuous');
    const [loading, setLoading] = useState(false);
    const [resetSignal, setResetSignal] = useState(0);

    useEffect(() => {
        axios.get('/api/species-distribution').then((res) => {
            setSpecies(res.data);
            if (res.data.length > 0) setSelectedPlantId(res.data[0].plant_id);
        });
    }, []);

    useEffect(() => {
        if (selectedPlantId === null) return;
        setLoading(true);
        axios
            .get(`/api/species-distribution/${selectedPlantId}`)
            .then((res) => setDistribution(res.data))
            .finally(() => setLoading(false));
    }, [selectedPlantId]);

    const selected =
        species.find((s) => s.plant_id === selectedPlantId) ?? null;

    return (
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
                                    layer={layer}
                                />
                            </>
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
                            <SuitabilityLegend
                                layer={layer}
                                metrics={distribution.metrics}
                            />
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
                                    setSelectedPlantId(Number(e.target.value))
                                }
                            >
                                {species.map((s) => (
                                    <option key={s.plant_id} value={s.plant_id}>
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

                    <PanelSection>
                        <PanelLabel>Layer</PanelLabel>
                        <ButtonGroup>
                            {(
                                Object.keys(
                                    LAYER_LABELS,
                                ) as SuitabilityLayerKey[]
                            ).map((l) => (
                                <ChoiceButton
                                    key={l}
                                    $active={layer === l}
                                    onClick={() => setLayer(l)}
                                >
                                    {LAYER_LABELS[l]}
                                </ChoiceButton>
                            ))}
                        </ButtonGroup>
                    </PanelSection>

                    {selected && (
                        <PanelSection>
                            <PanelLabel>Model Metrics</PanelLabel>
                            <MetricsGrid as="dl">
                                <dt>Species</dt>
                                <dd>
                                    {formatScientificName(
                                        selected.species_binomial,
                                    )}
                                </dd>
                                <dt>Ensemble AUC</dt>
                                <dd>
                                    {selected.ensemble_auc?.toFixed(3) ?? 'N/A'}
                                </dd>
                                <dt>Ensemble TSS</dt>
                                <dd>
                                    {selected.ensemble_tss?.toFixed(3) ?? 'N/A'}
                                </dd>
                            </MetricsGrid>
                        </PanelSection>
                    )}

                    <MapFooter />
                </ControlPanel>
            </ContentArea>
        </MainLayout>
    );
}
