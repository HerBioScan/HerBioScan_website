import L from 'leaflet';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Marker, Tooltip, useMap } from 'react-leaflet';
import { createGlobalStyle } from 'styled-components';
import { NoImage } from '@/components/no-image';
import { formatScientificName } from '@/lib/formatScientificName';
import { useTranslation } from '@/lib/i18n';
import { typography } from '@/styles/shared';

// SmartMarker's tooltip needs .custom-tooltip's wrapping/width rule (Leaflet
// tooltips don't accept normal styled-component scoping), and the top-left
// zoom control needs to be nudged clear of the sidebar/header chrome that
// sits over it. Render this once per page that uses SmartMarker.
export const SpecimenMarkerGlobalStyle = createGlobalStyle`
  .leaflet-tooltip.custom-tooltip {
    white-space: normal !important;
    max-width: 200px;
  }
  .leaflet-top.leaflet-left {
    margin-left: 1rem;
  }
`;

export const createLeafIcon = (count: number) =>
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
      ${count > 1 ? `<div style="position: absolute; top: 0; right: 0; background: #c0392b; color: white; border-radius: 50%; width: ${count >= 10 ? '19px' : '17px'}; height: ${count >= 10 ? '19px' : '17px'}; font-size: ${count >= 10 ? '8px' : '10px'}; display: flex; align-items: center; justify-content: center; font-weight: bold; border: 1.5px solid white; box-sizing: border-box;">${count}</div>` : ''}
    </div>
  `,
        className: 'custom-leaf-pin',
        iconSize: [40, 40],
        iconAnchor: [20, 40],
    });

interface SmartMarkerProps {
    group: any[];
    onSingleClick: (rep: any) => void;
    onGroupClick: (group: any[]) => void;
    // Overrides where the pin is placed -- used when `group` is a spatial
    // cluster of specimens from several nearby (but not identical)
    // coordinates, so the pin sits at the cluster's centroid rather than on
    // any one specimen. Defaults to the first specimen's own coordinates.
    position?: [number, number];
}

// Groups specimens at the same coordinates into one pin (badge shows count),
// with a hover tooltip that repositions itself to stay clear of the map
// edges. Shared between map.tsx (all specimens) and speciesdistribution.tsx
// (specimens for the currently selected species only).
export function SmartMarker({
    group,
    onSingleClick,
    onGroupClick,
    position,
}: SmartMarkerProps) {
    const map = useMap();
    const { t } = useTranslation();
    const rep = group[0];
    const count = group.length;
    const pinPosition = position ?? (rep.coords as [number, number]);
    const markerRef = useRef<L.Marker>(null);
    const isHoveredRef = useRef(false);
    // A tooltip image that fails to load shows the standard "No image" picture instead of a broken icon.
    const [failedSrc, setFailedSrc] = useState<string | null>(null);
    const imgFailed = !!rep.image && failedSrc === rep.image;
    const [direction, setDirection] = useState<
        'top' | 'bottom' | 'left' | 'right'
    >('top');

    const computeDirection = useCallback(():
        | 'top'
        | 'bottom'
        | 'left'
        | 'right' => {
        const size = map.getSize();
        const pt = map.latLngToContainerPoint(pinPosition);
        const nearTop = pt.y < 300;
        const nearLeft = pt.x < 120;
        const nearRight = pt.x > size.x - 120;
        // Corner cases: near top AND near a side — pick the side so the tooltip
        // stays clear of both the top and the side boundary.
        if (nearTop && nearRight) return 'left';
        if (nearTop && nearLeft) return 'right';
        if (nearTop) return 'bottom';
        if (nearLeft) return 'right';
        if (nearRight) return 'left';
        return 'top';
    }, [map, pinPosition]);

    // Keep direction current after map pan/zoom
    useEffect(() => {
        const update = () => setDirection(computeDirection());
        map.on('moveend zoomend', update);
        return () => {
            map.off('moveend zoomend', update);
        };
    }, [map, computeDirection]);

    // After Tooltip remounts (key changed), reopen it if cursor is still over the marker
    useEffect(() => {
        if (isHoveredRef.current) {
            markerRef.current?.openTooltip();
        }
    }, [direction]);

    return (
        <Marker
            ref={markerRef}
            position={pinPosition}
            icon={createLeafIcon(count)}
            eventHandlers={{
                mouseover: () => {
                    isHoveredRef.current = true;
                    setDirection(computeDirection());
                },
                mouseout: () => {
                    isHoveredRef.current = false;
                },
                click: () => {
                    if (count === 1) {
                        onSingleClick(rep);
                    } else {
                        onGroupClick(group);
                    }
                },
            }}
        >
            <Tooltip
                key={direction}
                direction={direction}
                offset={[0, -20]}
                opacity={1}
                className="custom-tooltip"
            >
                <div
                    style={{
                        textAlign: 'center',
                        width: '180px',
                        maxWidth: '180px',
                        overflowWrap: 'break-word',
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
                                    marginBottom: '8px',
                                    color: '#333',
                                    width: '100%',
                                    wordBreak: 'break-word',
                                    whiteSpace: 'normal',
                                }}
                            >
                                {formatScientificName(rep.name)}
                            </strong>
                            <div
                                style={{
                                    width: '100%',
                                    height: '140px',
                                    backgroundColor: '#f9f9f9',
                                    borderRadius: '4px',
                                    overflow: 'hidden',
                                    display: 'flex',
                                    justifyContent: 'center',
                                }}
                            >
                                {rep.image && !imgFailed ? (
                                    <img
                                        src={rep.image}
                                        alt={rep.name}
                                        onError={() => setFailedSrc(rep.image)}
                                        style={{
                                            maxHeight: '100%',
                                            maxWidth: '100%',
                                            objectFit: 'contain',
                                        }}
                                    />
                                ) : (
                                    <NoImage width={164} height={140} />
                                )}
                            </div>
                        </>
                    ) : (
                        <>
                            <strong
                                style={{
                                    fontSize: typography.sizes.small,
                                    marginBottom: '6px',
                                    color: '#333',
                                }}
                            >
                                {t('specimenPanel.specimensAtLocation', {
                                    n: count,
                                })}
                            </strong>
                            <div style={{ width: '100%', textAlign: 'left' }}>
                                {group.slice(0, 4).map((s) => (
                                    <div
                                        key={s.id}
                                        style={{
                                            fontSize: typography.sizes.small,
                                            color: '#555',
                                            padding: '3px 0',
                                            borderBottom: '1px solid #eee',
                                            wordBreak: 'break-word',
                                            overflowWrap: 'break-word',
                                        }}
                                    >
                                        {formatScientificName(s.name)}
                                    </div>
                                ))}
                                {count > 4 && (
                                    <div
                                        style={{
                                            fontSize: typography.sizes.small,
                                            color: '#999',
                                            marginTop: '4px',
                                        }}
                                    >
                                        {t('map.moreCount', { n: count - 4 })}
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </Tooltip>
        </Marker>
    );
}
