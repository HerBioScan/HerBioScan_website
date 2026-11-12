import { describe, expect, it } from 'vitest';
import {
    daysInMonth,
    formatCollectionDate,
    formatCollectionDateForDisplay,
    parseCollectionDate,
} from './collectionDate';
import { parseDecimalCoordinates } from './coordinates';

describe('parseCollectionDate', () => {
    it('reads the three reduced-ISO shapes with their precision', () => {
        expect(parseCollectionDate('1985')).toEqual({
            year: 1985,
            month: null,
            day: null,
            precision: 'year',
        });
        expect(parseCollectionDate('1985-06')).toEqual({
            year: 1985,
            month: 6,
            day: null,
            precision: 'month',
        });
        expect(parseCollectionDate('1985-06-19')).toEqual({
            year: 1985,
            month: 6,
            day: 19,
            precision: 'day',
        });
    });

    it('trims whitespace', () => {
        expect(parseCollectionDate('  1985-06  ')?.precision).toBe('month');
    });

    it.each([
        '',
        'June 1985',
        '85',
        '1985/06/19',
        '1985-6',
        '1985-06-1',
        '19850619',
        'circa 1985',
    ])('returns null for %j', (value) => {
        expect(parseCollectionDate(value)).toBeNull();
    });
});

describe('formatCollectionDate', () => {
    it('writes only as much precision as is known, zero-padded', () => {
        expect(formatCollectionDate(1985, null, null)).toBe('1985');
        expect(formatCollectionDate(1985, 6, null)).toBe('1985-06');
        expect(formatCollectionDate(1985, 6, 9)).toBe('1985-06-09');
        expect(formatCollectionDate(985, 1, 1)).toBe('0985-01-01');
    });

    it('is empty without a year, ignoring a stray month or day', () => {
        expect(formatCollectionDate(null, 6, 9)).toBe('');
    });

    it('round-trips through parseCollectionDate', () => {
        for (const value of ['1985', '1985-06', '1985-06-19']) {
            const p = parseCollectionDate(value)!;

            expect(formatCollectionDate(p.year, p.month, p.day)).toBe(value);
        }
    });
});

describe('daysInMonth', () => {
    it('knows month lengths and leap years', () => {
        expect(daysInMonth(2023, 2)).toBe(28);
        expect(daysInMonth(2024, 2)).toBe(29);
        expect(daysInMonth(1900, 2)).toBe(28); // century, not a leap year
        expect(daysInMonth(2000, 2)).toBe(29);
        expect(daysInMonth(2024, 4)).toBe(30);
        expect(daysInMonth(2024, 12)).toBe(31);
    });
});

describe('formatCollectionDateForDisplay', () => {
    it('shows year, month-year or day-month-year', () => {
        expect(formatCollectionDateForDisplay('1985')).toBe('1985');
        expect(formatCollectionDateForDisplay('1985-06')).toBe('Jun 1985');
        expect(formatCollectionDateForDisplay('1985-06-19')).toBe(
            '19 Jun 1985',
        );
        expect(formatCollectionDateForDisplay('1985-12-01')).toBe('1 Dec 1985');
    });

    it('prints legacy free text verbatim rather than mangling it', () => {
        expect(formatCollectionDateForDisplay('circa 1985')).toBe('circa 1985');
    });
});

describe('parseDecimalCoordinates', () => {
    it('reads "lat, lng" decimal degrees', () => {
        expect(parseDecimalCoordinates('3.13900, 101.68690')).toEqual({
            lat: 3.139,
            lng: 101.6869,
        });
        expect(parseDecimalCoordinates('-33.9,18.4')).toEqual({
            lat: -33.9,
            lng: 18.4,
        });
        expect(parseDecimalCoordinates('  10, -20  ')).toEqual({
            lat: 10,
            lng: -20,
        });
    });

    it('accepts the exact range limits', () => {
        expect(parseDecimalCoordinates('90, 180')).toEqual({
            lat: 90,
            lng: 180,
        });
        expect(parseDecimalCoordinates('-90, -180')).toEqual({
            lat: -90,
            lng: -180,
        });
    });

    it.each(['90.1, 0', '-90.1, 0', '0, 180.1', '0, -180.1'])(
        'rejects out-of-range %j',
        (value) => {
            expect(parseDecimalCoordinates(value)).toBeNull();
        },
    );

    it.each([
        "6°10'N 100°20'E",
        '',
        '3.139',
        '3.139; 101.687',
        'a, b',
        '1,2,3',
        '3.139 101.687',
    ])('returns null (no pin) for %j', (value) => {
        expect(parseDecimalCoordinates(value)).toBeNull();
    });
});
