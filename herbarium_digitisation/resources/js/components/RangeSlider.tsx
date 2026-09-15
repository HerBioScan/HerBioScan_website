import styled from 'styled-components';
import { typography } from '@/styles/shared';

const Wrapper = styled.div`
    padding: 1rem 0;
    display: flex;
    flex-direction: column;
    gap: 1rem;

    label {
        font-size: ${typography.sizes.small};
        font-weight: 700;
        text-transform: uppercase;
        color: ${(props) => props.theme.text};
        display: flex;
        justify-content: space-between;
        align-items: center;

        span.value-badge {
            font-size: ${typography.sizes.small};
            color: ${(props) => props.theme.accent};
            background: ${(props) => props.theme.background};
            padding: 4px 10px;
            border-radius: 8px;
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

const SliderTrack = styled.div`
    position: absolute;
    width: 100%;
    height: 6px;
    background: ${(props) => props.theme.mutedText}35;
    border-radius: 10px;
    z-index: 1;
`;

const SliderRange = styled.div<{ $left: number; $width: number }>`
    position: absolute;
    height: 6px;
    left: ${(props) => props.$left}%;
    width: ${(props) => props.$width}%;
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
        width: 18px;
        height: 18px;
        border-radius: 50%;
        border: 2px solid white;
        background: ${(props) => (props.$isLeft ? props.theme.accent : '#c48b32')};
        cursor: pointer;
        box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
    }

    &::-moz-range-thumb {
        pointer-events: auto;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        border: 2px solid white;
        background: ${(props) => (props.$isLeft ? props.theme.accent : '#c48b32')};
        cursor: pointer;
    }
`;

const Legend = styled.div`
    display: flex;
    justify-content: space-between;
    margin-top: 4px;
`;

const LegendEntry = styled.div`
    display: flex;
    align-items: center;
    gap: 4px;
`;

const LegendDot = styled.div<{ $color: string }>`
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: ${(props) => props.$color};
`;

const LegendLabel = styled.span<{ $color: string }>`
    font-size: ${typography.sizes.small};
    color: ${(props) => props.$color};
    font-weight: 700;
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

const round2 = (n: number) => Math.round(n * 100) / 100;

export function RangeSlider({ label, bounds, value, step = 1, unit = '', onChange }: RangeSliderProps) {
    const formatValue = (n: number) => `${n.toFixed(2)}${unit ? ` ${unit}` : ''}`;

    const span = bounds.max - bounds.min;
    const toPercent = (n: number) => (span > 0 ? ((n - bounds.min) / span) * 100 : 0);
    const rangeLeft = toPercent(value.min);
    const rangeWidth = Math.max(0, toPercent(value.max) - rangeLeft);

    return (
        <Wrapper>
            <label>
                <span>{label}</span>
                <span className="value-badge">
                    {formatValue(value.min)} – {formatValue(value.max)}
                </span>
            </label>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '8px' }}>
                <DualSliderContainer>
                    <SliderTrack />
                    <SliderRange $left={rangeLeft} $width={rangeWidth} />
                    <MultiRangeInput
                        $isLeft
                        type="range"
                        min={bounds.min}
                        max={bounds.max}
                        step={step}
                        value={value.min}
                        onChange={(e) => {
                            const val = round2(Math.min(parseFloat(e.target.value), value.max - step));
                            onChange({ ...value, min: val });
                        }}
                    />
                    <MultiRangeInput
                        type="range"
                        min={bounds.min}
                        max={bounds.max}
                        step={step}
                        value={value.max}
                        onChange={(e) => {
                            const val = round2(Math.max(parseFloat(e.target.value), value.min + step));
                            onChange({ ...value, max: val });
                        }}
                    />
                </DualSliderContainer>

                <Legend>
                    <LegendEntry>
                        <LegendDot $color="#365533" />
                        <LegendLabel $color="#365533">FROM: {formatValue(value.min)}</LegendLabel>
                    </LegendEntry>
                    <LegendEntry>
                        <LegendLabel $color="#c48b32">TO: {formatValue(value.max)}</LegendLabel>
                        <LegendDot $color="#c48b32" />
                    </LegendEntry>
                </Legend>
            </div>
        </Wrapper>
    );
}
