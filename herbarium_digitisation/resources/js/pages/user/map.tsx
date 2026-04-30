import React, { useState, useRef, useEffect } from "react";
import styled from "styled-components";
import { MapContainer, TileLayer, Marker, ZoomControl, useMap, Tooltip } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { AppSidebar } from '@/components/app-sidebar';
import { RotateCcw, Search, X } from "lucide-react";
import axios from "axios";
import { router } from '@inertiajs/react';

import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";

const MainLayout = styled.div`
  display: flex;
  width: 100%;
  height: 100vh;
  background: ${(props) => props.theme.background};
`;

const ContentArea = styled.div`
  display: flex;
  flex: 1;
  margin-left: 16rem; 
  height: 100vh;
  overflow: hidden;
`;

const MapSection = styled.div`
  flex: 3;
  position: relative;
  display: flex;
  flex-direction: column;
`;

const ResetButton = styled.button`
  position: absolute;
  bottom: 2rem;
  left: 2rem;
  z-index: 1000;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.75rem 1.25rem;
  background: ${(props) => props.theme.sidebar};
  color: ${(props) => props.theme.text};
  border: 1px solid ${(props) => props.theme.background}80;
  border-radius: 8px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(0,0,0,0.1);
  transition: all 0.2s;
  &:hover { background: ${(props) => props.theme.accent}; color: white; }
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
  &:focus-within { border-color: ${(props) => props.theme.accent}; }
  input {
    background: transparent;
    border: none;
    color: ${(props) => props.theme.text};
    outline: none;
    width: 100%;
    font-size: 0.9rem;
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
  box-shadow: 0 10px 25px rgba(0,0,0,0.2);
`;

const SuggestionItem = styled.li`
  padding: 0.8rem 1rem;
  cursor: pointer;
  font-size: 0.85rem;
  border-radius: 8px;
  color: ${(props) => props.theme.text};
  &:hover { background: ${(props) => props.theme.accent}; color: white; }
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
  font-size: 0.8rem;
`;

const SliderWrapper = styled.div`
  padding: 1rem 0;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  label {
    font-size: 0.75rem;
    font-weight: 800;
    text-transform: uppercase;
    color: ${(props) => props.theme.text};
    display: flex;
    justify-content: space-between;
    align-items: center;
    span.year-badge {
      font-size: 0.9rem;
      color: ${(props) => props.theme.accent};
      background: ${(props) => props.theme.background};
      padding: 4px 10px;
      border-radius: 8px;
    }
  }
`;

const ModeToggle = styled.div`
  display: flex;
  background: ${(props) => props.theme.background};
  padding: 4px;
  border-radius: 10px;
  gap: 4px;
  button {
    flex: 1;
    border: none;
    padding: 6px;
    border-radius: 6px;
    font-size: 0.7rem;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.2s;
  }
`;

const RangeInput = styled.input`
  width: 100%;
  accent-color: ${(props) => props.theme.accent};
  cursor: pointer;
  height: 6px;
  border-radius: 10px;
  background: ${(props) => props.theme.background};
  appearance: none;
  outline: none;
  &::-webkit-slider-thumb {
    appearance: none;
    width: 18px;
    height: 18px;
    background: ${(props) => props.theme.accent};
    border: 2px solid white;
    border-radius: 50%;
  }
`;

const ViewDetailsButton = styled.button`
  align-self: flex-end; /* Moves button to the right */
  margin-top: 20px;
  padding: 8px 18px;
  display: flex;
  align-items: center;
  gap: 8px;
  background: transparent;
  color: #5d7356; 
  border: 1.5px solid #5d7356;
  border-radius: 30px;

  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.8px;
  
  cursor: pointer;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);

  &:hover {
    background: #5d7356;
    color: white;
    box-shadow: 0 4px 10px rgba(93, 115, 86, 0.2);
    transform: translateY(-1px);

    svg {
      transform: translateX(4px);
    }
  }

  svg {
    transition: transform 0.2s ease;
  }
`;

const DefaultIcon = L.icon({
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});
L.Marker.prototype.options.icon = DefaultIcon;

const MALAYSIA_BOUNDS: L.LatLngBoundsExpression = [
  [1.3, 100.0], 
  [7.2, 119.0]
];

function MapRecenter({ markers, reset }: { markers: any[], reset?: boolean }) {
  const map = useMap();

  useEffect(() => {
    if (reset || markers.length === 0) {
      map.fitBounds(MALAYSIA_BOUNDS, { padding: [50, 50], duration: 1.5 });
    } else if (markers.length > 0) {
      const bounds = L.latLngBounds(markers.map(m => m.coords as [number, number]));

      if (markers.length === 1) {
        map.flyTo(markers[0].coords, 10, { duration: 1.5 });
      } else {
        map.fitBounds(bounds, { padding: [70, 70], duration: 1.5 });
      }
    }
  }, [markers, map, reset]);

  return null;
}

export default function PlantDetails() {
  const [allSpecies, setAllSpecies] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await axios.get('/herbarium-sheets');
        setAllSpecies(response.data);
        setLoading(false);
      } catch (error) {
        console.error("Database connection failed:", error);
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  const [filterMode, setFilterMode] = useState<"single" | "range">("single");
  const [year, setYear] = useState<number | "all">("all");
  const [range, setRange] = useState({ min: 1950, max: 2026 });

  const [searchTerm, setSearchTerm] = useState("");
  const [filterTerm, setFilterTerm] = useState(""); 
  const [selectedSpecimen, setSelectedSpecimen] = useState<any>(null); 
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const visibleMarkers = allSpecies.filter(s => {
    const matchesSearch = s.name.toLowerCase().includes(filterTerm.toLowerCase());
    
    let matchesYear = true;
    if (filterMode === "single") {
      matchesYear = year === "all" || s.year <= year; 
    } else {
      matchesYear = s.year >= range.min && s.year <= range.max;
    }
    
    return matchesSearch && matchesYear;
  });

  const handleSelect = (specimen: any) => {
    setSearchTerm(specimen.name);
    setFilterTerm(specimen.name);
    setIsDropdownOpen(false);
  };

  const handleReset = () => {
    setSearchTerm("");
    setFilterTerm("");
    setSelectedSpecimen(null);
    setYear("all");
    setRange({ min: 1950, max: 2026 });
    setFilterMode("single");
    setIsResetting(true);
    setTimeout(() => setIsResetting(false), 1500);
  };

  return (
    <MainLayout>
      <AppSidebar />
      <ContentArea>
        <MapSection>
          <MapContainer bounds={MALAYSIA_BOUNDS} zoomControl={false} style={{ height: "100%", width: "100%" }}>
            <ZoomControl position="topleft" />
            <TileLayer 
              url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}" 
              maxZoom={15} 
            />
            <MapRecenter markers={visibleMarkers} reset={isResetting} />
            {visibleMarkers.map((specimen) => (
              <Marker 
                key={specimen.id} 
                position={specimen.coords as [number, number]}
                eventHandlers={{ 
                  click: () => {
                    setSelectedSpecimen(null);
                    setTimeout(() => setSelectedSpecimen(specimen), 10);
                  } 
                }}
              >
                <Tooltip 
                  direction="top" 
                  offset={[0, -20]} 
                  opacity={1}
                  className="custom-tooltip" 
                >
                  <div style={{ 
                    textAlign: 'center', 
                    width: '180px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    padding: '8px'
                  }}>
                    <strong style={{ 
                      fontSize: '0.9rem', 
                      marginBottom: '8px',
                      color: '#333',
                      width: '100%',
                      wordBreak: 'break-word',
                      whiteSpace: 'normal'
                    }}>
                      {specimen.name}
                    </strong>
                    
                    {specimen.image && (
                      <div style={{ 
                        width: '100%', 
                        height: '140px', 
                        backgroundColor: '#f9f9f9',
                        borderRadius: '4px',
                        overflow: 'hidden',
                        display: 'flex',
                        justifyContent: 'center'
                      }}>
                        <img 
                          src={specimen.image} 
                          alt={specimen.name} 
                          style={{ maxHeight: '100%', maxWidth: '100%', objectFit: 'contain' }} 
                        />
                      </div>
                    )}
                  </div>
                </Tooltip>
              </Marker>
            ))}
          </MapContainer>
          <ResetButton onClick={handleReset}><RotateCcw size={16} /> RESET VIEW</ResetButton>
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
                onChange={(e) => { setSearchTerm(e.target.value); setIsDropdownOpen(true); }}
                onKeyDown={(e) => e.key === 'Enter' && setFilterTerm(searchTerm)}
              />
              {searchTerm && <X size={16} onClick={() => {setSearchTerm(""); setFilterTerm(""); setSelectedSpecimen(null);}} style={{ cursor: 'pointer' }} />}
            </SearchBox>
            
            {isDropdownOpen && (
              <SuggestionList>
                {allSpecies.filter(s => s.name.toLowerCase().includes(searchTerm.toLowerCase())).map(s => (
                  <SuggestionItem key={s.id} onClick={() => handleSelect(s)}>{s.name}</SuggestionItem>
                ))}
              </SuggestionList>
            )}
          </PanelSection>

          <SpecimenCard style={{ 
              opacity: selectedSpecimen ? 1 : 0.5, 
              borderStyle: selectedSpecimen ? 'solid' : 'dashed',
              display: 'flex',
              flexDirection: 'column',
              height: 'auto'
          }}>
            {selectedSpecimen ? (
              <div style={{ textAlign: 'left', width: '100%' }}>
                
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
                      backgroundColor: '#f8f9fa' 
                    }} 
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = 'https://via.placeholder.com/300x400?text=Image+Not+Found';
                    }}
                  />
                ) : (
                  <div style={{ height: '200px', background: '#f0f0f0', borderRadius: '8px', marginBottom: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.7rem' }}>
                    No Image Available
                  </div>
                )}

                {/* 2. Details Section */}
                <h4 style={{ margin: '0 0 4px 0', color: '#3b82f6', fontSize: '1rem' }}>{selectedSpecimen.name}</h4>
                <p style={{ fontSize: '0.8rem', fontWeight: 'bold', color: '#666', marginBottom: '8px' }}>{selectedSpecimen.family}</p>
                
                <div style={{ fontSize: '0.85rem', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <p><b>Collector:</b> {selectedSpecimen.collector}</p>
                  <p><b>Locality:</b> {selectedSpecimen.location}, {selectedSpecimen.country}</p>
                  <p><b>Date:</b> {selectedSpecimen.full_date}</p>
                </div>
                <ViewDetailsButton
                  onClick={() => {
                    router.get('/plant-details', {
                      scientific_name: selectedSpecimen.name
                    });
                  }}
                >
                  View Details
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
                    <line x1="5" y1="12" x2="19" y2="12"></line>
                    <polyline points="12 5 19 12 12 19"></polyline>
                  </svg>
                </ViewDetailsButton>
              </div>
            ) : (
              <div style={{ padding: '20px' }}>Click a marker to view specimen details</div>
            )}
          </SpecimenCard>

          <SliderWrapper>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label style={{ margin: 0 }}>Timeline View</label>
              <ModeToggle>
                <button 
                  onClick={() => setFilterMode("single")}
                  style={{ background: filterMode === "single" ? '#5d7356' : 'transparent', color: filterMode === "single" ? 'white' : 'inherit' }}
                >CUMULATIVE</button>
                <button 
                  onClick={() => setFilterMode("range")}
                  style={{ background: filterMode === "range" ? '#5d7356' : 'transparent', color: filterMode === "range" ? 'white' : 'inherit' }}
                >RANGE</button>
              </ModeToggle>
            </div>

            {filterMode === "single" ? (
              <>
                <label>
                  <span className="year-badge">
                    {year === "all" ? "All History" : `1950 — ${year}`}
                  </span>
                </label>
                <RangeInput
                  type="range" 
                  min="1949" 
                  max="2026" 
                  value={year === "all" ? 1949 : year}
                  onChange={(e) => {
                      const val = parseInt(e.target.value);
                      setYear(val === 1949 ? "all" : val);
                  }}
                />
                <div style={{ fontSize: '0.65rem', opacity: 0.6, textAlign: 'center' }}>
                  Slide to see collection growth over time
                </div>
              </>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <label><span className="year-badge">{range.min} — {range.max}</span></label>
                <div style={{ fontSize: '0.65rem', opacity: 0.6 }}>START YEAR:</div>
                <RangeInput 
                  type="range" min="1950" max={range.max} value={range.min} 
                  onChange={(e) => setRange({ ...range, min: parseInt(e.target.value) })}
                />
                <div style={{ fontSize: '0.65rem', opacity: 0.6 }}>END YEAR:</div>
                <RangeInput 
                  type="range" min={range.min} max="2026" value={range.max} 
                  onChange={(e) => setRange({ ...range, max: parseInt(e.target.value) })}
                />
              </div>
            )}
          </SliderWrapper>
        </ControlPanel>
      </ContentArea>
    </MainLayout>
  );
}