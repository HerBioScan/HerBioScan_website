import React, { useState, useRef, useEffect } from "react";
import styled from "styled-components";
import { MapContainer, TileLayer, Marker, Popup, ZoomControl, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { AppSidebar } from '@/components/app-sidebar';
import { RotateCcw, Search, X } from "lucide-react";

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
    if (reset || (markers.length > 0 && markers.length === 6)) { 
      map.fitBounds(MALAYSIA_BOUNDS, { padding: [100, 100], duration: 1.5 });
    } else if (markers.length > 0 && markers.length < 6) {
      const first = markers[0].coords;
      map.flyTo([first[0], first[1]], 8, { duration: 1.5 });
    }
  }, [markers, map, reset]);
  return null;
}

export default function PlantDetails() {
  const allSpecies = [
    { id: 1, name: "Rafflesia arnoldii", year: 2021, coords: [3.139, 101.6869], location: "Selangor" },
    { id: 2, name: "Rafflesia arnoldii", year: 2022, coords: [5.414, 100.328], location: "Penang" },
    { id: 3, name: "Nepenthes rajah", year: 2015, coords: [6.15, 116.5], location: "Sabah" },
    { id: 4, name: "Phalaenopsis amabilis", year: 2024, coords: [1.553, 110.359], location: "Sarawak" },
    { id: 5, name: "Durio zibethinus", year: 2018, coords: [2.189, 102.250], location: "Melaka" },
    { id: 6, name: "Rhizophora apiculata", year: 2005, coords: [4.846, 100.738], location: "Perak" }
  ];

  const [filterMode, setFilterMode] = useState<"single" | "range">("single");
  const [year, setYear] = useState<number | "all">("all");
  const [range, setRange] = useState({ min: 2000, max: 2026 });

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
      matchesYear = year === "all" || s.year === year;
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
    setRange({ min: 2000, max: 2026 });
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
            <TileLayer url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}" />
            <MapRecenter markers={visibleMarkers} reset={isResetting} />
            {visibleMarkers.map((specimen) => (
              <Marker 
                key={specimen.id} 
                position={specimen.coords as [number, number]}
                eventHandlers={{ click: () => setSelectedSpecimen(specimen) }}
              >
                <Popup><strong>{specimen.name}</strong></Popup>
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

          <SpecimenCard style={{ opacity: selectedSpecimen ? 1 : 0.5, borderStyle: selectedSpecimen ? 'solid' : 'dashed' }}>
            {selectedSpecimen ? (
              <div style={{ textAlign: 'left', width: '100%' }}>
                <h4 style={{ margin: '0 0 8px 0', color: '#3b82f6' }}>{selectedSpecimen.name}</h4>
                <p><b>State:</b> {selectedSpecimen.location}</p>
                <p><b>Year:</b> {selectedSpecimen.year}</p>
              </div>
            ) : "Click a marker to view details"}
          </SpecimenCard>

          <SliderWrapper>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label style={{ margin: 0 }}>Year Filter</label>
              <ModeToggle>
                <button 
                  onClick={() => setFilterMode("single")}
                  style={{ background: filterMode === "single" ? '#5d7356' : 'transparent', color: filterMode === "single" ? 'white' : 'inherit' }}
                >SINGLE</button>
                <button 
                  onClick={() => setFilterMode("range")}
                  style={{ background: filterMode === "range" ? '#5d7356' : 'transparent', color: filterMode === "range" ? 'white' : 'inherit' }}
                >RANGE</button>
              </ModeToggle>
            </div>

            {filterMode === "single" ? (
              <>
                <label><span className="year-badge">{year === "all" ? "ALL" : year}</span></label>
                <RangeInput
                  type="range" min="1999" max="2026" 
                  value={year === "all" ? 1999 : year}
                  onChange={(e) => {
                      const val = parseInt(e.target.value);
                      setYear(val === 1999 ? "all" : val);
                  }}
                />
              </>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <label><span className="year-badge">{range.min} — {range.max}</span></label>
                <div style={{ fontSize: '0.65rem', opacity: 0.6 }}>FROM:</div>
                <RangeInput 
                  type="range" min="2000" max={range.max} value={range.min} 
                  onChange={(e) => setRange({ ...range, min: parseInt(e.target.value) })}
                />
                <div style={{ fontSize: '0.65rem', opacity: 0.6 }}>TO:</div>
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