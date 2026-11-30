// Every sheet in this collection is from Asia (see herbarium_sheets.country),
// so the OCR review form's Country field is constrained to this list rather
// than free text - OCR/manual entry has no other guard against "Malaysia" /
// "MALAYSIA" / "Malasia" all ending up as different values.
//
// Spelled to match the UN official short names already sitting in the
// database (e.g. "Viet Nam", "Brunei Darussalam", not "Vietnam"/"Brunei") so
// a reviewer picking from this list can only ever produce a value that's
// identical to - and so groups with - what's already there, never a
// near-duplicate.
export const ASIA_COUNTRIES: string[] = [
    'Afghanistan',
    'Armenia',
    'Azerbaijan',
    'Bahrain',
    'Bangladesh',
    'Bhutan',
    'Brunei Darussalam',
    'Cambodia',
    'China',
    "Democratic People's Republic of Korea",
    'Georgia',
    'India',
    'Indonesia',
    'Iran (Islamic Republic of)',
    'Iraq',
    'Israel',
    'Japan',
    'Jordan',
    'Kazakhstan',
    'Kuwait',
    'Kyrgyzstan',
    "Lao People's Democratic Republic",
    'Lebanon',
    'Malaysia',
    'Maldives',
    'Mongolia',
    'Myanmar',
    'Nepal',
    'Oman',
    'Pakistan',
    'Philippines',
    'Qatar',
    'Republic of Korea',
    'Saudi Arabia',
    'Singapore',
    'Sri Lanka',
    'State of Palestine',
    'Syrian Arab Republic',
    'Tajikistan',
    'Thailand',
    'Timor-Leste',
    'Turkey',
    'Turkmenistan',
    'United Arab Emirates',
    'Uzbekistan',
    'Viet Nam',
    'Yemen',
];
