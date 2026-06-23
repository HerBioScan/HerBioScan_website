import React, { useState, useRef, useEffect, useMemo } from 'react';
import styled, { createGlobalStyle } from 'styled-components';
import {
    MapContainer,
    TileLayer,
    Marker,
    ZoomControl,
    useMap,
    Tooltip,
} from 'react-leaflet';
import { formatScientificName } from '@/lib/formatScientificName';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import 'leaflet.heat';
import { AppFooter } from '@/components/app-footer';
import { AppSidebar } from '@/components/app-sidebar';
import { RotateCcw, Search, X, Flame, MapPin } from 'lucide-react';
import axios from 'axios';
import { router } from '@inertiajs/react';
import { PageContainer, typography } from '@/styles/shared';

declare module 'leaflet' {
    function heatLayer(
        latlngs: [number, number, number?][],
        options?: Record<string, unknown>,
    ): L.Layer;
}

import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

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

const SpecimenCard = styled.div`
    flex: 1;
    background: ${(props) => props.theme.background};
    border-radius: 16px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 2px dashed ${(props) => props.theme.text}20;
    color: ${(props) => props.theme.text};
    text-align: center;
    padding: 1.5rem;
    font-weight: 600;
    font-size: ${typography.sizes.small};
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

const TooltipGlobalStyle = createGlobalStyle`
  .leaflet-tooltip.custom-tooltip {
    white-space: normal !important;
    max-width: 200px;
  }
  .leaflet-top.leaflet-left {
    margin-left: 1rem;
  }
`;

const ActionRow = styled.div`
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 8px;
    margin-top: 20px;
    width: 100%;
`;

const ActionButton = styled.button`
    flex: 1;
    min-width: 0;
    padding: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    background: transparent;
    color: ${(props) => props.theme.secondaryGreen};
    border: 1.5px solid ${(props) => props.theme.secondaryGreen};
    border-radius: 30px;
    font-size: calc(${typography.sizes.small} - 0.125rem);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition: background 0.2s, color 0.2s;

    .action-label {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: clip;
    }

    svg {
        width: 0.9rem;
        height: 0.9rem;
        flex-shrink: 0;
    }

    &:hover {
        background: ${(props) => props.theme.secondaryGreen};
        color: white;
    }
`;

const ViewDetailsButton = ActionButton;

const GroupItemButton = styled.button`
    display: flex;
    align-items: center;
    gap: 10px;
    background: transparent;
    border: 1.5px solid ${(props) => props.theme.secondaryGreen}30;
    border-radius: 10px;
    padding: 8px 10px;
    cursor: pointer;
    text-align: left;
    width: 100%;
    transition: background 0.2s, color 0.2s;

    .group-item-meta {
        color: #888;
    }

    &:hover {
        background: ${(props) => props.theme.secondaryGreen};
        border-color: ${(props) => props.theme.secondaryGreen};
        color: white;
    }
    &:hover .group-item-meta {
        color: white;
    }
`;

const createLeafIcon = (count: number) =>
    L.divIcon({
        html: `
    <div style="position: relative; width: 40px; height: 40px;">
      <div style="width: 40px; height: 40px; display: flex; align-items: center; justify-content: center; filter: drop-shadow(0px 3px 5px rgba(0,0,0,0.3));">
        <svg width="100%" height="100%" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M12 2C7.58 2 4 5.58 4 10C4 15.25 12 22 12 22C12 22 20 15.25 20 10C20 5.58 16.42 2 12 2Z" fill="#4b6e40"/>
          <circle cx="12" cy="10" r="5.5" fill="#ffffff"/>
          <path d="M12 13V9.5M12 9.5C12 8 10.5 7.5 9.5 8.5C9 9 9.5 10.5 12 10.5M12 9.5C12 8 13.5 7.5 14.5 8.5C15 9 14.5 10.5 12 10.5" stroke="#4b6e40" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </div>
      ${count > 1 ? `<div style="position: absolute; top: 0; right: 0; background: #c0392b; color: white; border-radius: 50%; width: 17px; height: 17px; font-size: ${typography.sizes.small}; display: flex; align-items: center; justify-content: center; font-weight: bold; border: 1.5px solid white; box-sizing: border-box;">${count}</div>` : ''}
    </div>
  `,
        className: 'custom-leaf-pin',
        iconSize: [40, 40],
        iconAnchor: [20, 40],
    });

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
            <TooltipGlobalStyle />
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
                                groupedMarkers.map((group) => {
                                    const rep = group[0];
                                    const count = group.length;
                                    return (
                                        <Marker
                                            key={`${rep.coords[0]},${rep.coords[1]}`}
                                            position={
                                                rep.coords as [number, number]
                                            }
                                            icon={createLeafIcon(count)}
                                            eventHandlers={{
                                                click: () => {
                                                    if (count === 1) {
                                                        setSelectedGroup(null);
                                                        setSelectedSpecimen(
                                                            null,
                                                        );
                                                        setTimeout(
                                                            () =>
                                                                setSelectedSpecimen(
                                                                    rep,
                                                                ),
                                                            10,
                                                        );
                                                    } else {
                                                        setSelectedSpecimen(
                                                            null,
                                                        );
                                                        setSelectedGroup(group);
                                                    }
                                                },
                                            }}
                                        >
                                            <Tooltip
                                                direction="top"
                                                offset={[0, -20]}
                                                opacity={1}
                                                className="custom-tooltip"
                                            >
                                                <div
                                                    style={{
                                                        textAlign: 'center',
                                                        width: '180px',
                                                        maxWidth: '180px',
                                                        overflowWrap:
                                                            'break-word',
                                                        wordBreak: 'break-word',
                                                        display: 'flex',
                                                        flexDirection: 'column',
                                                        alignItems: 'center',
                                                        padding: '8px',
                                                    }}
                                                >
                                                    {count === 1 ? (
                                                        <>
                                                            <strong
                                                                style={{
                                                                    fontSize: typography.sizes.small,
                                                                    marginBottom:
                                                                        '8px',
                                                                    color: '#333',
                                                                    width: '100%',
                                                                    wordBreak:
                                                                        'break-word',
                                                                    whiteSpace:
                                                                        'normal',
                                                                }}
                                                            >
                                                                {formatScientificName(
                                                                    rep.name,
                                                                )}
                                                            </strong>
                                                            {rep.image && (
                                                                <div
                                                                    style={{
                                                                        width: '100%',
                                                                        height: '140px',
                                                                        backgroundColor:
                                                                            '#f9f9f9',
                                                                        borderRadius:
                                                                            '4px',
                                                                        overflow:
                                                                            'hidden',
                                                                        display:
                                                                            'flex',
                                                                        justifyContent:
                                                                            'center',
                                                                    }}
                                                                >
                                                                    <img
                                                                        src={
                                                                            rep.image
                                                                        }
                                                                        alt={
                                                                            rep.name
                                                                        }
                                                                        style={{
                                                                            maxHeight:
                                                                                '100%',
                                                                            maxWidth:
                                                                                '100%',
                                                                            objectFit:
                                                                                'contain',
                                                                        }}
                                                                    />
                                                                </div>
                                                            )}
                                                        </>
                                                    ) : (
                                                        <>
                                                            <strong
                                                                style={{
                                                                    fontSize: typography.sizes.small,
                                                                    marginBottom:
                                                                        '6px',
                                                                    color: '#333',
                                                                }}
                                                            >
                                                                {count}{' '}
                                                                specimens at
                                                                this location
                                                            </strong>
                                                            <div
                                                                style={{
                                                                    width: '100%',
                                                                    textAlign:
                                                                        'left',
                                                                }}
                                                            >
                                                                {group
                                                                    .slice(0, 4)
                                                                    .map(
                                                                        (s) => (
                                                                            <div
                                                                                key={
                                                                                    s.id
                                                                                }
                                                                                style={{
                                                                                    fontSize: typography.sizes.small,
                                                                                    color: '#555',
                                                                                    padding:
                                                                                        '3px 0',
                                                                                    borderBottom:
                                                                                        '1px solid #eee',
                                                                                    wordBreak:
                                                                                        'break-word',
                                                                                    overflowWrap:
                                                                                        'break-word',
                                                                                }}
                                                                            >
                                                                                {formatScientificName(
                                                                                    s.name,
                                                                                )}
                                                                            </div>
                                                                        ),
                                                                    )}
                                                                {count > 4 && (
                                                                    <div
                                                                        style={{
                                                                            fontSize: typography.sizes.small,
                                                                            color: '#999',
                                                                            marginTop:
                                                                                '4px',
                                                                        }}
                                                                    >
                                                                        +
                                                                        {count -
                                                                            4}{' '}
                                                                        more
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            </Tooltip>
                                        </Marker>
                                    );
                                })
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
                                                        .join(' Â· ')}
                                                </SuggestionMeta>
                                            </SuggestionItem>
                                        ))}
                                </SuggestionList>
                            )}
                        </PanelSection>

                        <SpecimenCard
                            style={{
                                opacity:
                                    selectedSpecimen || selectedGroup ? 1 : 0.5,
                                borderStyle:
                                    selectedSpecimen || selectedGroup
                                        ? 'solid'
                                        : 'dashed',
                                display: 'flex',
                                flexDirection: 'column',
                                height: 'auto',
                            }}
                        >
                            {selectedGroup && !selectedSpecimen ? (
                                <div
                                    style={{ textAlign: 'left', width: '100%' }}
                                >
                                    <div
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '8px',
                                            marginBottom: '12px',
                                        }}
                                    >
                                        <div
                                            style={{
                                                width: '8px',
                                                height: '8px',
                                                borderRadius: '50%',
                                                background: '#c0392b',
                                                flexShrink: 0,
                                            }}
                                        />
                                        <span
                                            style={{
                                                fontSize: typography.sizes.small,
                                                fontWeight: 800,
                                                textTransform: 'uppercase',
                                                letterSpacing: '0.05em',
                                                color: '#555',
                                            }}
                                        >
                                            {selectedGroup.length} specimens at
                                            this location
                                        </span>
                                    </div>
                                    <div
                                        style={{
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '8px',
                                            maxHeight: '320px',
                                            overflowY: 'auto',
                                            paddingRight: '4px',
                                        }}
                                    >
                                        {selectedGroup.map((s) => (
                                            <GroupItemButton
                                                key={s.id}
                                                onClick={() =>
                                                    setSelectedSpecimen(s)
                                                }
                                            >
                                                {s.image ? (
                                                    <img
                                                        src={s.image}
                                                        alt={s.name}
                                                        style={{
                                                            width: '40px',
                                                            height: '40px',
                                                            objectFit: 'cover',
                                                            borderRadius: '6px',
                                                            flexShrink: 0,
                                                        }}
                                                    />
                                                ) : (
                                                    <div
                                                        style={{
                                                            width: '40px',
                                                            height: '40px',
                                                            background:
                                                                '#f0f0f0',
                                                            borderRadius: '6px',
                                                            flexShrink: 0,
                                                        }}
                                                    />
                                                )}
                                                <div>
                                                    <div
                                                        style={{
                                                            fontSize: typography.sizes.small,
                                                            fontWeight: 600,
                                                        }}
                                                    >
                                                        {formatScientificName(
                                                            s.name,
                                                        )}
                                                    </div>
                                                    <div
                                                        className="group-item-meta"
                                                        style={{
                                                            fontSize: typography.sizes.small,
                                                            marginTop: '2px',
                                                        }}
                                                    >
                                                        {s.family !== 'N/A'
                                                            ? s.family
                                                            : ''}
                                                    </div>
                                                </div>
                                            </GroupItemButton>
                                        ))}
                                    </div>
                                </div>
                            ) : selectedSpecimen ? (
                                <div
                                    style={{ textAlign: 'left', width: '100%' }}
                                >
                                    {/* 1. Direct HTTPS Image Rendering */}
                                    {selectedSpecimen.image ? (
                                        <img
                                            key={selectedSpecimen.id}
                                            src={selectedSpecimen.image}
                                            alt={selectedSpecimen.name}
                                            style={{
                                                width: '100%',
                                                height: '200px',
                                                objectFit: 'contain',
                                                borderRadius: '8px',
                                                marginBottom: '12px',
                                                backgroundColor: '#f8f9fa',
                                            }}
                                            onError={(e) => {
                                                (
                                                    e.target as HTMLImageElement
                                                ).src =
                                                    'https://via.placeholder.com/300x400?text=Image+Not+Found';
                                            }}
                                        />
                                    ) : (
                                        <div
                                            style={{
                                                height: '200px',
                                                background: '#f0f0f0',
                                                borderRadius: '8px',
                                                marginBottom: '12px',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                fontSize: typography.sizes.small,
                                            }}
                                        >
                                            No Image Available
                                        </div>
                                    )}

                                    {/* 2. Details Section */}
                                    <h4
                                        style={{
                                            margin: '0 0 4px 0',
                                            color: 'inherit',
                                            fontSize: typography.sizes.medium,
                                        }}
                                    >
                                        {formatScientificName(
                                            selectedSpecimen.name,
                                        )}
                                    </h4>
                                    <p
                                        style={{
                                            fontSize: typography.sizes.small,
                                            fontWeight: 'bold',
                                            color: '#666',
                                            marginBottom: '8px',
                                        }}
                                    >
                                        {selectedSpecimen.family}
                                    </p>

                                    <div
                                        style={{
                                            fontSize: typography.sizes.small,
                                            display: 'flex',
                                            flexDirection: 'column',
                                            gap: '5px',
                                        }}
                                    >
                                        <p>
                                            <b>Collector:</b>{' '}
                                            {selectedSpecimen.collector}
                                        </p>
                                        <p>
                                            <b>Locality:</b>{' '}
                                            {selectedSpecimen.location},{' '}
                                            {selectedSpecimen.country}
                                        </p>
                                        <p>
                                            <b>Collection Date:</b>{' '}
                                            {selectedSpecimen.full_date}
                                        </p>
                                    </div>
                                    <ActionRow>
                                        {selectedGroup && (
                                            <ActionButton
                                                onClick={() =>
                                                    setSelectedSpecimen(null)
                                                }
                                            >
                                                <svg
                                                    width="16"
                                                    height="16"
                                                    viewBox="0 0 24 24"
                                                    fill="none"
                                                    stroke="currentColor"
                                                    strokeWidth="2.5"
                                                    strokeLinecap="round"
                                                    strokeLinejoin="round"
                                                >
                                                    <line
                                                        x1="19"
                                                        y1="12"
                                                        x2="5"
                                                        y2="12"
                                                    ></line>
                                                    <polyline points="12 19 5 12 12 5"></polyline>
                                                </svg>
                                                <span className="action-label">
                                                    Specimen List
                                                </span>
                                            </ActionButton>
                                        )}
                                        <ViewDetailsButton
                                            onClick={() => {
                                                router.get('/plant-details', {
                                                    sheet_id:
                                                        selectedSpecimen.id,
                                                });
                                            }}
                                        >
                                            <span className="action-label">
                                                View Details
                                            </span>
                                            <svg
                                                width="16"
                                                height="16"
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="currentColor"
                                                strokeWidth="2.5"
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                            >
                                                <line
                                                    x1="5"
                                                    y1="12"
                                                    x2="19"
                                                    y2="12"
                                                ></line>
                                                <polyline points="12 5 19 12 12 19"></polyline>
                                            </svg>
                                        </ViewDetailsButton>
                                    </ActionRow>
                                </div>
                            ) : (
                                <div style={{ padding: '20px' }}>
                                    Click a marker to view specimen details
                                </div>
                            )}
                        </SpecimenCard>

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
                                                fontSize: typography.sizes.small,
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
                                                fontSize: typography.sizes.small,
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
