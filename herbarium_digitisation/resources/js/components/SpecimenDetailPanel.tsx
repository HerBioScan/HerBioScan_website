import styled from 'styled-components';
import { router } from '@inertiajs/react';
import { currentLocation } from '@/lib/backNavigation';
import { formatScientificName } from '@/lib/formatScientificName';
import { typography } from '@/styles/shared';
import { useTranslation } from '@/lib/i18n';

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
    transition:
        background 0.2s,
        color 0.2s;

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
    transition:
        background 0.2s,
        color 0.2s;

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

interface SpecimenDetailPanelProps {
    selectedSpecimen: any | null;
    selectedGroup: any[] | null;
    onSelectFromGroup: (specimen: any) => void;
    onBackToGroup: () => void;
}

// Shows what a clicked SmartMarker pin represents: either a list of
// specimens sharing that location, or the full details of one specimen once
// picked (with a "View Details" link out to its plant-details page). Shared
// between map.tsx (all specimens) and speciesdistribution.tsx (specimens for
// the selected species only) so both pages' pin-click behavior stays identical.
export function SpecimenDetailPanel({
    selectedSpecimen,
    selectedGroup,
    onSelectFromGroup,
    onBackToGroup,
}: SpecimenDetailPanelProps) {
    const { t } = useTranslation();
    return (
        <SpecimenCard
            style={{
                opacity: selectedSpecimen || selectedGroup ? 1 : 0.5,
                borderStyle:
                    selectedSpecimen || selectedGroup ? 'solid' : 'dashed',
                display: 'flex',
                flexDirection: 'column',
                height: 'auto',
            }}
        >
            {selectedGroup && !selectedSpecimen ? (
                <div style={{ textAlign: 'left', width: '100%' }}>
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
                            {t('specimenPanel.specimensAtLocation', {
                                n: selectedGroup.length,
                            })}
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
                                onClick={() => onSelectFromGroup(s)}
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
                                            background: '#f0f0f0',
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
                                        {formatScientificName(s.name)}
                                    </div>
                                    <div
                                        className="group-item-meta"
                                        style={{
                                            fontSize: typography.sizes.small,
                                            marginTop: '2px',
                                        }}
                                    >
                                        {s.family !== 'N/A' ? s.family : ''}
                                    </div>
                                </div>
                            </GroupItemButton>
                        ))}
                    </div>
                </div>
            ) : selectedSpecimen ? (
                <div style={{ textAlign: 'left', width: '100%' }}>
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
                                (e.target as HTMLImageElement).src =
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
                            {t('specimenPanel.noImage')}
                        </div>
                    )}

                    <h4
                        style={{
                            margin: '0 0 4px 0',
                            color: 'inherit',
                            fontSize: typography.sizes.medium,
                        }}
                    >
                        {formatScientificName(selectedSpecimen.name)}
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
                            <b>{t('specimenPanel.collector')}</b>{' '}
                            {selectedSpecimen.collector}
                        </p>
                        <p>
                            <b>{t('specimenPanel.locality')}</b>{' '}
                            {selectedSpecimen.location},{' '}
                            {selectedSpecimen.country}
                        </p>
                        <p>
                            <b>{t('specimenPanel.collectionDate')}</b>{' '}
                            {selectedSpecimen.full_date}
                        </p>
                    </div>
                    <ActionRow>
                        {selectedGroup && (
                            <ActionButton onClick={onBackToGroup}>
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
                                    <line x1="19" y1="12" x2="5" y2="12"></line>
                                    <polyline points="12 19 5 12 12 5"></polyline>
                                </svg>
                                <span className="action-label">
                                    {t('specimenPanel.specimenList')}
                                </span>
                            </ActionButton>
                        )}
                        <ViewDetailsButton
                            onClick={() => {
                                router.get('/plant-details', {
                                    sheet_id: selectedSpecimen.id,
                                    from: currentLocation(),
                                });
                            }}
                        >
                            <span className="action-label">
                                {t('specimenPanel.viewDetails')}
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
                                <line x1="5" y1="12" x2="19" y2="12"></line>
                                <polyline points="12 5 19 12 12 19"></polyline>
                            </svg>
                        </ViewDetailsButton>
                    </ActionRow>
                </div>
            ) : (
                <div style={{ padding: '20px' }}>
                    {t('specimenPanel.clickMarker')}
                </div>
            )}
        </SpecimenCard>
    );
}
