import React from 'react';
import styled from 'styled-components';
import { CollectionDatePicker } from '@/components/CollectionDatePicker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { parseDecimalCoordinates } from '@/lib/coordinates';
import { FIELD_ORDER } from '@/lib/herbariumFields';
import type { CanonicalFieldKey } from '@/lib/herbariumFields';
import { useTranslation } from '@/lib/i18n';
import { typography } from '@/styles/shared';

// Lazy: pulls in leaflet + the bundled world-atlas basemap data (~450KB
// gzip) - only loads once the coordinates field actually renders, same
// reasoning as annotate.tsx's own lazy import of this component.
const CoordinatePicker = React.lazy(() => import('@/components/CoordinatePicker'));

// Suspense fallback while that chunk is being fetched - matches the height
// of the picker's own field+button row so the form doesn't jump once ready.
const MapPlaceholder = styled.div`
    height: 2.6rem;
    border-radius: 0.6rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    background: ${(p) => p.theme.cardBg};
`;

const FieldHint = styled.p`
    font-size: ${typography.sizes.small};
    color: ${(p) => p.theme.mutedText};
    margin: 0.35rem 0 0;
    line-height: 1.5;
`;

type SheetFieldsFormProps = {
    values: Record<CanonicalFieldKey, string>;
    onChange: (key: CanonicalFieldKey, value: string) => void;
    disabled?: boolean;
    idPrefix?: string;
    excludeKeys?: CanonicalFieldKey[];
};

export function SheetFieldsForm({
    values,
    onChange,
    disabled,
    idPrefix = 'sheet-field',
    excludeKeys,
}: SheetFieldsFormProps) {
    const { t } = useTranslation();
    const fieldOrder = excludeKeys ? FIELD_ORDER.filter((key) => !excludeKeys.includes(key)) : FIELD_ORDER;

    return (
        <div className="grid gap-4 sm:grid-cols-2">
            {fieldOrder.map((key) => (
                <div key={key} className="flex flex-col gap-1.5">
                    <Label htmlFor={`${idPrefix}-${key}`}>{t(`annotate.fields.${key}`)}</Label>
                    {key === 'collection_date' ? (
                        // Year/Month/Day selects, not a native date input - the
                        // sheet's stored value may only be known to year or
                        // year-month precision (see LabelController::
                        // formatStoredCollectionDate()), which a native date
                        // input can neither display nor write back.
                        <CollectionDatePicker
                            idPrefix={`${idPrefix}-${key}`}
                            value={values[key]}
                            onChange={(value) => onChange(key, value)}
                            disabled={disabled}
                        />
                    ) : key === 'coordinates' ? (
                        // Just the picker's own coords-display + "Pick on map"
                        // row, same as annotate.tsx - no separate free-text
                        // input above it.
                        <>
                            <React.Suspense fallback={<MapPlaceholder />}>
                                <CoordinatePicker
                                    lat={parseDecimalCoordinates(values[key])?.lat ?? null}
                                    lng={parseDecimalCoordinates(values[key])?.lng ?? null}
                                    onPick={(lat, lng) => onChange(key, `${lat.toFixed(5)}, ${lng.toFixed(5)}`)}
                                />
                            </React.Suspense>
                            <FieldHint>{t('annotate.fields.coordinatesHint')}</FieldHint>
                        </>
                    ) : (
                        <Input
                            id={`${idPrefix}-${key}`}
                            type="text"
                            value={values[key]}
                            disabled={disabled}
                            onChange={(e) => onChange(key, e.target.value)}
                            className="dark:border-white/25 dark:bg-white/5"
                        />
                    )}
                </div>
            ))}
        </div>
    );
}
