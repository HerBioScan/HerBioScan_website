import { afterEach, describe, expect, it, vi } from 'vitest';
import { suggestedDomain } from './emailUtils';
import { formatDisplayDateTime } from './formatDisplayDateTime';
import { formatElapsedDuration } from './formatElapsedDuration';
import { FIELD_ORDER, emptyFields, inToPt, mmToPt } from './herbariumFields';
import { passwordRequirements } from './passwordUtils';

describe('passwordRequirements', () => {
    it('reports each rule independently', () => {
        expect(passwordRequirements('Abcdef1!')).toEqual({
            minLength: true,
            maxLength: true,
            hasUpper: true,
            hasLower: true,
            hasNumber: true,
            hasSymbol: true,
        });
        expect(passwordRequirements('abc')).toMatchObject({
            minLength: false,
            hasUpper: false,
            hasNumber: false,
            hasSymbol: false,
            hasLower: true,
        });
    });

    it('applies the 8 and 72 character limits at the boundary', () => {
        expect(passwordRequirements('a'.repeat(7)).minLength).toBe(false);
        expect(passwordRequirements('a'.repeat(8)).minLength).toBe(true);
        expect(passwordRequirements('a'.repeat(72)).maxLength).toBe(true);
        expect(passwordRequirements('a'.repeat(73)).maxLength).toBe(false);
    });

    it('counts a space or underscore as a symbol, not a letter or digit', () => {
        expect(passwordRequirements('a b').hasSymbol).toBe(true);
        expect(passwordRequirements('a_b').hasSymbol).toBe(true);
        expect(passwordRequirements('ab1').hasSymbol).toBe(false);
    });
});

describe('suggestedDomain (email typo hint)', () => {
    it('suggests the common domain for a near miss', () => {
        expect(suggestedDomain('gmial.com')).toBe('gmail.com');
        expect(suggestedDomain('hotmial.com')).toBe('hotmail.com');
        expect(suggestedDomain('GMAIL.CON')).toBe('gmail.com');
    });

    it('stays quiet for an exact common domain, in any case', () => {
        expect(suggestedDomain('gmail.com')).toBeNull();
        expect(suggestedDomain('Gmail.COM')).toBeNull();
    });

    it('stays quiet for an unrelated domain', () => {
        expect(suggestedDomain('swin.edu.my')).toBeNull();
        expect(suggestedDomain('example.org')).toBeNull();
    });
});

describe('formatElapsedDuration', () => {
    afterEach(() => vi.useRealTimers());

    it('formats seconds, minutes and hours', () => {
        expect(
            formatElapsedDuration(
                '2026-01-01T00:00:00Z',
                '2026-01-01T00:00:09Z',
            ),
        ).toBe('9s');
        expect(
            formatElapsedDuration(
                '2026-01-01T00:00:00Z',
                '2026-01-01T00:02:14Z',
            ),
        ).toBe('2m 14s');
        expect(
            formatElapsedDuration(
                '2026-01-01T00:00:00Z',
                '2026-01-01T00:02:04Z',
            ),
        ).toBe('2m 04s');
        expect(
            formatElapsedDuration(
                '2026-01-01T00:00:00Z',
                '2026-01-01T01:02:03Z',
            ),
        ).toBe('1h 02m 03s');
    });

    it('returns null without a start or with an unparseable time', () => {
        expect(formatElapsedDuration(null, '2026-01-01T00:00:00Z')).toBeNull();
        expect(formatElapsedDuration(undefined, undefined)).toBeNull();
        expect(
            formatElapsedDuration('not a date', '2026-01-01T00:00:00Z'),
        ).toBeNull();
        expect(
            formatElapsedDuration('2026-01-01T00:00:00Z', 'nope'),
        ).toBeNull();
    });

    it('never shows a negative duration', () => {
        expect(
            formatElapsedDuration(
                '2026-01-01T00:00:10Z',
                '2026-01-01T00:00:00Z',
            ),
        ).toBe('0s');
    });

    it('measures against now while still running', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-01-01T00:01:30Z'));

        expect(formatElapsedDuration('2026-01-01T00:00:00Z', null)).toBe(
            '1m 30s',
        );
    });
});

describe('formatDisplayDateTime', () => {
    it('writes an upper-case 12-hour timestamp', () => {
        expect(formatDisplayDateTime(new Date(2026, 5, 9, 14, 5, 7))).toBe(
            '9 JUN 2026, 2:05:07 PM',
        );
    });

    it('handles midnight and noon', () => {
        expect(formatDisplayDateTime(new Date(2026, 0, 1, 0, 0, 0))).toBe(
            '1 JAN 2026, 12:00:00 AM',
        );
        expect(formatDisplayDateTime(new Date(2026, 0, 1, 12, 30, 0))).toBe(
            '1 JAN 2026, 12:30:00 PM',
        );
    });

    it('accepts a string or a timestamp as well as a Date', () => {
        const date = new Date(2026, 11, 25, 9, 8, 7);

        expect(formatDisplayDateTime(date.getTime())).toBe(
            formatDisplayDateTime(date),
        );
        expect(formatDisplayDateTime(date.toISOString())).toBe(
            formatDisplayDateTime(date),
        );
    });
});

describe('herbariumFields', () => {
    it('keeps the canonical twelve fields in a fixed order', () => {
        expect(FIELD_ORDER).toHaveLength(12);
        expect(FIELD_ORDER[0]).toBe('species');
        expect(FIELD_ORDER.at(-1)).toBe('collection_date');
        expect(new Set(FIELD_ORDER).size).toBe(12);
    });

    it('emptyFields has every key set to an empty string and is a fresh object each call', () => {
        const fields = emptyFields();

        expect(Object.keys(fields)).toEqual(FIELD_ORDER);
        expect(Object.values(fields).every((v) => v === '')).toBe(true);

        fields.species = 'changed';
        expect(emptyFields().species).toBe('');
    });

    it('converts millimetres and inches to PDF points', () => {
        expect(mmToPt(25.4)).toBeCloseTo(72);
        expect(mmToPt(0)).toBe(0);
        expect(inToPt(1)).toBe(72);
        expect(inToPt(8.5)).toBe(612);
    });
});
