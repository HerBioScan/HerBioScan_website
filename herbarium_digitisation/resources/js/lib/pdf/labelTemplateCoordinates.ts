import type { CanonicalFieldKey } from '@/lib/herbariumFields';

export type LabelFont = 'times' | 'times-italic' | 'times-bold';

// The template (Sarawak Forestry Corporation label) has two printed lines —
// Habitat and Notes — with no matching column in the shared 11-field
// annotation set. They map straight to herbarium_sheets.habitat and
// .plant_description, so they're added here as label-only extra fields
// rather than widening the annotation form's canonical field set.
export type LabelFieldKey = CanonicalFieldKey | 'habitat' | 'notes';

export type LabelCoordinate = {
    /** pt, measured against the template PDF's own page size (PDF origin is bottom-left) */
    x: number;
    y: number;
    fontSize: number;
    font?: LabelFont;
    /** pt; when set, drawText wraps onto multiple lines instead of overflowing */
    maxWidth?: number;
    lineHeight?: number;
};

// Measured directly off public/templates/herbarium_label_template.pdf (native
// page size 297.75 x 419.25 pt — effectively A6). Coordinates sit just to the
// right of each printed label, on the same baseline; fillHerbariumLabel()
// scales all of this automatically for whatever output size the user picks,
// so these never need to change for that reason.
//
// Deliberately left unmapped (no data source, or intentionally filled in by
// hand after printing): "No:" (specimen number), "Det:" (the template's own
// footer says this is added later by a botanist), "Distributed to:".
//
// y is nudged a touch (1pt) below each label's own measured baseline so
// filled text reads as sitting on the label's line.
//
// "locality" renders as "{locality}, {coordinates}" (see labels.tsx) — the
// form keeps them as two separate fields, but the template only has one
// printed line for them, so they're combined just before drawing.
export const LABEL_COORDINATES: Partial<Record<LabelFieldKey, LabelCoordinate>> = {
    collector: { x: 72, y: 373, fontSize: 10 },
    collection_date: { x: 48, y: 332, fontSize: 10 },
    family: { x: 60, y: 303, fontSize: 10 },
    species: { x: 54, y: 283, fontSize: 10, font: 'times-italic' },
    vernacular_name: { x: 84, y: 255, fontSize: 10 },
    locality: { x: 66, y: 200, fontSize: 10, maxWidth: 215, lineHeight: 12 },
    habitat: { x: 63, y: 145, fontSize: 10, maxWidth: 218, lineHeight: 12 },
    notes: { x: 54, y: 108, fontSize: 10, maxWidth: 228, lineHeight: 12 },
};
