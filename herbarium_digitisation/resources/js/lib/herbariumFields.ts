// Canonical label/annotation field set, shared by the manual-annotation editor
// (annotate.tsx) and the label generator (labels.tsx) so both stay in sync with
// AnnotationController::FIELD_KEYS / LabelController::FIELD_KEYS on the backend.

export type CanonicalFieldKey =
    | 'species'
    | 'genus'
    | 'family'
    | 'vernacular_name'
    | 'country'
    | 'region'
    | 'locality'
    | 'elevation'
    | 'coordinates'
    | 'institution'
    | 'collector'
    | 'collection_date';

export const FIELD_ORDER: CanonicalFieldKey[] = [
    'species',
    'genus',
    'family',
    'vernacular_name',
    'country',
    'region',
    'locality',
    'elevation',
    'coordinates',
    'institution',
    'collector',
    'collection_date',
];

export const emptyFields = (): Record<CanonicalFieldKey, string> =>
    FIELD_ORDER.reduce(
        (acc, key) => {
            acc[key] = '';
            return acc;
        },
        {} as Record<CanonicalFieldKey, string>,
    );

export const mmToPt = (mm: number): number => (mm * 72) / 25.4;

export const inToPt = (inches: number): number => inches * 72;
