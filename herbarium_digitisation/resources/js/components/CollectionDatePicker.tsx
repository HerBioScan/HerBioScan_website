import { useMemo } from 'react';
import styled from 'styled-components';
import {
    daysInMonth,
    formatCollectionDate,
    MONTH_LABELS,
    parseCollectionDate,
} from '@/lib/collectionDate';
import { useTranslation } from '@/lib/i18n';
import { selectChevron, typography } from '@/styles/shared';

// Herbarium labels routinely show just a year or "Month Year" (see
// digitisation_pipeline's resources/categorization_guide/rules/
// collection_date_formats.yaml), and herbarium_sheets.collection_date is a
// real SQL DATETIME with no partial-date type - so rather than a native
// <input type="date"> (which can't represent "unknown day" at all, and
// would otherwise tempt someone into typing a guess), this is three plain
// <select>s: Year, Month, Day, each either a real calendar value or an
// explicit "Unknown". Never free text - see lib/collectionDate.ts for the
// "YYYY" / "YYYY-MM" / "YYYY-MM-DD" string this writes back, and
// app/Support/PartialDate.php for how that reaches the database without
// Carbon::parse()/strtotime() silently padding a missing part with today's
// date instead of a fixed placeholder.
const MIN_YEAR = 1700;

const Columns = styled.div`
    display: flex;
    gap: 0.5rem;
`;

const Column = styled.div`
    flex: 1;
    min-width: 0;
`;

const ColumnLabel = styled.span`
    display: block;
    margin-bottom: 0.2rem;
    font-size: ${typography.sizes.small};
    color: ${(p) => p.theme.mutedText};
`;

const DateSelect = styled.select`
    width: 100%;
    padding: 0.6rem 2rem 0.6rem 0.5rem;
    border-radius: 0.6rem;
    border: 1.5px solid ${(p) => p.theme.mutedText}40;
    background-color: ${(p) => p.theme.cardBg};
    color: ${(p) => p.theme.text};
    font-size: ${typography.sizes.small};
    outline: none;
    box-sizing: border-box;

    &:focus {
        border-color: ${(p) => p.theme.accent};
    }

    &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }
    ${selectChevron}
`;

const LegacyNotice = styled.p`
    margin: 0.4rem 0 0;
    font-size: ${typography.sizes.small};
    color: ${(p) => p.theme.mutedText};
    font-style: italic;
`;

export type CollectionDatePickerProps = {
    value: string;
    onChange: (value: string) => void;
    idPrefix?: string;
    disabled?: boolean;
};

export function CollectionDatePicker({
    value,
    onChange,
    idPrefix,
    disabled,
}: CollectionDatePickerProps) {
    const { t } = useTranslation();
    const parsed = parseCollectionDate(value);
    const year = parsed?.year ?? null;
    const month = parsed?.month ?? null;
    const day = parsed?.day ?? null;
    const isUnrecognizedLegacyText = value.trim() !== '' && parsed === null;

    const currentYear = new Date().getFullYear();
    const years = useMemo(
        () =>
            Array.from(
                { length: currentYear - MIN_YEAR + 1 },
                (_, i) => currentYear - i,
            ),
        [currentYear],
    );
    const dayCount =
        year !== null && month !== null ? daysInMonth(year, month) : 31;
    const days = useMemo(
        () => Array.from({ length: dayCount }, (_, i) => i + 1),
        [dayCount],
    );

    const handleYearChange = (raw: string) => {
        if (raw === '') {
            onChange('');
            return;
        }
        // Keeps month/day if already set - only clamps the day down if it
        // no longer exists in that year's month (29 Feb on a non-leap year).
        const nextYear = Number(raw);
        const clampedDay =
            day !== null && month !== null
                ? Math.min(day, daysInMonth(nextYear, month))
                : day;
        onChange(formatCollectionDate(nextYear, month, clampedDay));
    };

    const handleMonthChange = (raw: string) => {
        if (year === null) return;
        if (raw === '') {
            onChange(formatCollectionDate(year, null, null));
            return;
        }
        const nextMonth = Number(raw);
        const clampedDay =
            day !== null ? Math.min(day, daysInMonth(year, nextMonth)) : null;
        onChange(formatCollectionDate(year, nextMonth, clampedDay));
    };

    const handleDayChange = (raw: string) => {
        if (year === null || month === null) return;
        onChange(
            formatCollectionDate(year, month, raw === '' ? null : Number(raw)),
        );
    };

    return (
        <div>
            <Columns>
                <Column>
                    <ColumnLabel>
                        {t('annotate.fields.collectionDateYear')}
                    </ColumnLabel>
                    <DateSelect
                        id={idPrefix}
                        value={year ?? ''}
                        onChange={(e) => handleYearChange(e.target.value)}
                        disabled={disabled}
                    >
                        <option value="">
                            {t('annotate.fields.collectionDateUnset')}
                        </option>
                        {years.map((y) => (
                            <option key={y} value={y}>
                                {y}
                            </option>
                        ))}
                    </DateSelect>
                </Column>

                <Column>
                    <ColumnLabel>
                        {t('annotate.fields.collectionDateMonth')}
                    </ColumnLabel>
                    <DateSelect
                        value={month ?? ''}
                        onChange={(e) => handleMonthChange(e.target.value)}
                        disabled={disabled || year === null}
                    >
                        <option value="">
                            {t('annotate.fields.collectionDateUnknown')}
                        </option>
                        {MONTH_LABELS.map((label, i) => (
                            <option key={label} value={i + 1}>
                                {label}
                            </option>
                        ))}
                    </DateSelect>
                </Column>

                <Column>
                    <ColumnLabel>
                        {t('annotate.fields.collectionDateDay')}
                    </ColumnLabel>
                    <DateSelect
                        value={day ?? ''}
                        onChange={(e) => handleDayChange(e.target.value)}
                        disabled={disabled || year === null || month === null}
                    >
                        <option value="">
                            {t('annotate.fields.collectionDateUnknown')}
                        </option>
                        {days.map((d) => (
                            <option key={d} value={d}>
                                {d}
                            </option>
                        ))}
                    </DateSelect>
                </Column>
            </Columns>

            {isUnrecognizedLegacyText && (
                <LegacyNotice>
                    {t('annotate.fields.collectionDateLegacyNotice', { value })}
                </LegacyNotice>
            )}
        </div>
    );
}

export default CollectionDatePicker;
