import { useEffect, useState } from 'react';

/**
 * Shows `lowSrc` (e.g. a small cached thumbnail) immediately while `highSrc`
 * (the full-resolution original) preloads in the background, then swaps to
 * `highSrc` once it has fully downloaded. Avoids blocking the initial paint
 * on a multi-MB image - the thumbnail covers the wait instead of a blank
 * skeleton, and the swap is already browser-cached by the time it happens.
 */
export function useProgressiveImage(
    lowSrc: string | null | undefined,
    highSrc: string | null | undefined,
) {
    const [src, setSrc] = useState<string | null | undefined>(lowSrc ?? highSrc);

    useEffect(() => {
        setSrc(lowSrc ?? highSrc);

        if (!highSrc || highSrc === lowSrc) {
            return;
        }

        let cancelled = false;
        const img = new Image();
        img.onload = () => {
            if (!cancelled) setSrc(highSrc);
        };
        img.src = highSrc;

        return () => {
            cancelled = true;
        };
    }, [lowSrc, highSrc]);

    return src;
}
