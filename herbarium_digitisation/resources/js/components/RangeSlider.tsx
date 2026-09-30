import styled from 'styled-components';
import { typography } from '@/styles/shared';

const Wrapper = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.6rem;

    label {
        font-size: ${typography.sizes.small};
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: ${(props) => props.theme.mutedText};
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.75rem;

        span.value-badge {
            font-size: ${typography.sizes.small};
            text-transform: none;
            letter-spacing: normal;
            color: ${(props) => props.theme.accent};
            background: ${(props) => props.theme.background};
            padding: 4px 10px;
            border-radius: 8px;
            white-space: nowrap;
        }
    }
`;

const DualSliderContainer = styled.div`
    position: relative;
    width: 100%;
    height: 32px;
    display: flex;
    align-items: center;
`;

// Native thumbs travel from THUMB_SIZE / 2 to (width - THUMB_SIZE / 2), so the
// track and fill are inset by the same amount to line up with thumb centres.
const THUMB_SIZE = 18;

const SliderTrack = styled.div`
    position: absolute;
    left: ${THUMB_SIZE / 2}px;
    width: calc(100% - ${THUMB_SIZE}px);
    height: 6px;
    background: ${(props) => props.theme.mutedText}35;
    border-radius: 10px;
    z-index: 1;
`;

const SliderRange = styled.div<{ $left: number; $width: number }>`
    position: absolute;
    height: 6px;
    left: calc(
        ${THUMB_SIZE / 2}px + (100% - ${THUMB_SIZE}px) * ${(props) => props.$left / 100}
    );
    width: calc((100% - ${THUMB_SIZE}px) * ${(props) => props.$width / 100});
    background: linear-gradient(90deg, ${(props) => props.theme.accent}, #c48b32);
    border-radius: 10px;
    z-index: 1;
`;

const MultiRangeInput = styled.input<{ $isLeft?: boolean }>`
    position: absolute;
    width: 100%;
    pointer-events: none;
    appearance: none;
    background: none;
    outline: none;
    margin: 0;
    z-index: ${(props) => (props.$isLeft ? 3 : 2)};

    &::-webkit-slider-thumb {
        appearance: none;
        pointer-events: auto;
        width: ${THUMB_SIZE}px;
        height: ${THUMB_SIZE}px;
        border-radius: 50%;
        border: 2px solid white;
        background: ${(props) => (props.$isLeft ? props.theme.accent : '#c48b32')};
        cursor: pointer;
        box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
    }

    &::-moz-range-thumb {
        pointer-events: auto;
        width: ${THUMB_SIZE}px;
        height: ${THUMB_SIZE}px;
        box-sizing: border-box;
        border-radius: 50%;
        border: 2px solid white;
        background: ${(props) => (props.$isLeft ? props.theme.accent : '#c48b32')};
        cursor: pointer;
    }
`;

export interface RangeSliderValue {
    min: number;
    max: number;
}

interface RangeSliderProps {
    label: string;
    bounds: RangeSliderValue;
    value: RangeSliderValue;
    step?: number;
    unit?: string;
    onChange: (value: RangeSliderValue) => void;
}

export function RangeSlider({ label, bounds, value, step = 1, unit = '', onChange }: RangeSliderProps) {
    const decimals = step >= 1 ? 0 : Math.ceil(-Math.log10(step));
    const formatNumber = (n: number) => n.toFixed(decimals);

    // Ends keep the exact bounds so an untouched slider never counts as a filter;
    // values in between are rounded to the step's precision.
    const snap = (n: number) => {
        if (n >= bounds.max) return bounds.max;
        if (n <= bounds.min) return bounds.min;
        return Number(n.toFixed(decimals));
    };

    const span = bounds.max - bounds.min;
    const toPercent = (n: number) => (span > 0 ? ((n - bounds.min) / span) * 100 : 0);
    const rangeLeft = toPercent(value.min);
    const rangeWidth = Math.max(0, toPercent(value.max) - rangeLeft);

    return (
        <Wrapper>
            <label>
                <span>{label}</span>
                <span className="value-badge">
                    {formatNumber(value.min)} – {formatNumber(value.max)}
                    {unit ? ` ${unit}` : ''}
                </span>
            </label>

            <DualSliderContainer>
                <SliderTrack />
                <SliderRange $left={rangeLeft} $width={rangeWidth} />
                <MultiRangeInput
                    $isLeft
                    type="range"
                    min={bounds.min}
                    max={bounds.max}
                    step="any"
                    value={value.min}
                    onChange={(e) => {
                        const val = snap(Math.min(parseFloat(e.target.value), value.max - step));
                        onChange({ ...value, min: val });
                    }}
                />
                <MultiRangeInput
                    type="range"
                    min={bounds.min}
                    max={bounds.max}
                    step="any"
                    value={value.max}
                    onChange={(e) => {
                        const val = snap(Math.max(parseFloat(e.target.value), value.min + step));
                        onChange({ ...value, max: val });
                    }}
                />
            </DualSliderContainer>
        </Wrapper>
    );
}
