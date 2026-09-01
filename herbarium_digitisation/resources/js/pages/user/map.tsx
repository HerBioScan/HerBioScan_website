import React, { useState, useRef, useEffect, useMemo } from 'react';
import styled from 'styled-components';
import { MapContainer, TileLayer, ZoomControl, useMap } from 'react-leaflet';
import { formatScientificName } from '@/lib/formatScientificName';
import { imageNotFoundPlaceholder } from '@/lib/utils';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import 'leaflet.heat';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { RotateCcw, Search, X, Flame, MapPin } from 'lucide-react';
import axios from 'axios';
import { PageContainer, typography } from '@/styles/shared';
import {
    SmartMarker,
    SpecimenMarkerGlobalStyle,
} from '@/components/SpecimenMarker';
import { SpecimenDetailPanel } from '@/components/SpecimenDetailPanel';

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

const SuggestionList = styled.ul`
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    background: ${(props) => props.theme.sidebar};
    border: 1px solid ${(props) => props.theme.background}80;
    border-radius: 12px;
    margin-top: 0.5rem;
    max-height: 250px;
    overflow-y: auto;
    z-index: 2000;
    list-style: none;
    padding: 0.5rem;
    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.2);
`;

const SuggestionItem = styled.li`
    padding: 0.6rem 1rem;
    cursor: pointer;
    border-radius: 8px;
    color: ${(props) => props.theme.text};
    &:hover {
        background: ${(props) => props.theme.accent};
        color: white;
    }
    &:hover .suggestion-meta {
        color: rgba(255, 255, 255, 0.75);
    }
`;

const SuggestionName = styled.div`
    font-size: ${typography.sizes.small};
    font-weight: 600;
`;

const SuggestionMeta = styled.div`
    font-size: ${typography.sizes.small};
    color: ${(props) => props.theme.mutedText};
    margin-top: 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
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

function HeatmapLayer({ markers }: { markers: any[] }) {
    const map = useMap();

    useEffect(() => {
        const points: [number, number, number][] = markers.map((m) => [
            m.coords[0],
            m.coords[1],
            1,
        ]);
        const heat = L.heatLayer(points, {
            radius: 35,
            blur: 25,
            minOpacity: 0.45,
            gradient: {
                0.2: '#4575b4',
                0.45: '#91bfdb',
                0.65: '#fee090',
                0.85: '#fc8d59',
                1.0: '#d73027',
            },
        }).addTo(map);

        return () => {
            map.removeLayer(heat);
        };
    }, [markers, map]);

    return null;
}

function MapRecenter({ markers, reset }: { markers: any[]; reset?: boolean }) {
    const map = useMap();
    const prevResetRef = useRef(false);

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

        const wasReset = prevResetRef.current;
        prevResetRef.current = !!reset;

        if (reset) {
            fitMarkerBounds();
        } else if (wasReset) {
            // transitioning out of reset - marker view is already set, don't override it
        } else {
            fitMarkerBounds();
        }
    }, [markers, map, reset]);

    return null;
}

export default function PlantDetails() {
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
                    setRange({ min: minY, max: maxY });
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

    const [showHeatmap, setShowHeatmap] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [filterTerm, setFilterTerm] = useState('');
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [selectedSpecimen, setSelectedSpecimen] = useState<any>(null);
    const [selectedGroup, setSelectedGroup] = useState<any[] | null>(null);
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const [isResetting, setIsResetting] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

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

        return matchesSearch && matchesYear;
    });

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
        setIsResetting(true);
        setTimeout(() => setIsResetting(false), 1500);
    };

    return (
        <>
            <SpecimenMarkerGlobalStyle />
            <MainLayout>
                <AppSidebar />
                <ContentArea>
                    <MapSection>
                        <MapContainer
                            bounds={SEA_BOUNDS}
                            zoomControl={false}
                            style={{ height: '100%', width: '100%' }}
                            minZoom={3}
                            maxBounds={WORLD_BOUNDS}
                            maxBoundsViscosity={1.0}
                        >
                            <ZoomControl position="topleft" />
                            {showHeatmap ? (
                                <TileLayer
                                    key="dark"
                                    url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
                                    attribution='&copy; <a href="https://carto.com/">CARTO</a>'
                                    maxZoom={15}
                                />
                            ) : (
                                <TileLayer
                                    key="topo"
                                    url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}"
                                    maxZoom={15}
                                />
                            )}
                            <MapRecenter
                                markers={visibleMarkers}
                                reset={isResetting}
                            />
                            {showHeatmap ? (
                                <HeatmapLayer markers={allSpecies} />
                            ) : (
                                groupedMarkers.map((group) => (
                                    <SmartMarker
                                        key={`${group[0].coords[0]},${group[0].coords[1]}`}
                                        group={group}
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
                                ))
                            )}
                        </MapContainer>
                        <MapToolbar $align="left">
                            <ToolbarBtn onClick={handleReset}>
                                <RotateCcw size={14} /> RESET VIEW
                            </ToolbarBtn>
                        </MapToolbar>

                        <MapToolbar $align="right">
                            <ToolbarBtn
                                $active={showHeatmap}
                                onClick={() => setShowHeatmap((v) => !v)}
                            >
                                {showHeatmap ? (
                                    <MapPin size={14} />
                                ) : (
                                    <Flame size={14} />
                                )}
                                {showHeatmap ? 'PINS' : 'HEATMAP'}
                            </ToolbarBtn>
                        </MapToolbar>
                    </MapSection>

                    <ControlPanel>
                        <PanelSection ref={dropdownRef}>
                            <SearchBox>
                                <Search size={18} opacity={0.5} />
                                <input
                                    type="text"
                                    placeholder="Search species..."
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
                                    <X
                                        size={16}
                                        onClick={() => {
                                            setSearchTerm('');
                                            setFilterTerm('');
                                            setSelectedId(null);
                                            setSelectedSpecimen(null);
                                        }}
                                        style={{ cursor: 'pointer' }}
                                    />
                                )}
                            </SearchBox>

                            {isDropdownOpen && (
                                <SuggestionList>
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
                                            <SuggestionItem
                                                key={s.id}
                                                onClick={() => handleSelect(s)}
                                            >
                                                <SuggestionName>
                                                    {formatScientificName(
                                                        s.name,
                                                    )}
                                                </SuggestionName>
                                                <SuggestionMeta className="suggestion-meta">
                                                    {[
                                                        s.family !== 'N/A'
                                                            ? s.family
                                                            : null,
                                                        s.country,
                                                        s.location,
                                                    ]
                                                        .filter(Boolean)
                                                        .join(' · ')}
                                                </SuggestionMeta>
                                            </SuggestionItem>
                                        ))}
                                </SuggestionList>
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
                                <span>Timeline Range</span>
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
                                            FROM: {range.min}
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
                                            TO: {range.max}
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
