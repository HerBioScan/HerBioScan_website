import { useMemo, useState } from 'react';
import styled from 'styled-components';
import { LoadingSkeleton } from '@/components/loading-indicator';
import { useTranslation } from '@/lib/i18n';
import { imageNotFoundPlaceholder } from '@/lib/utils';

/**
 * The image to show for a specimen / species, given several possible sources in
 * order of preference. A source that is empty is skipped; one that fails to load
 * moves on to the next; when none is left the standard "no image" placeholder is
 * shown, so the browser's broken-image icon never appears.
 */
export function useFallbackImage(
    sources: Array<string | null | undefined>,
    placeholder: string,
) {
    const key = JSON.stringify(sources);
    const candidates = useMemo(
        () => [...new Set(sources.filter((s): s is string => !!s && s.trim() !== ''))],
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [key],
    );

    // Progress through the candidates is remembered against the sources it belongs to, so a
    // different species/specimen reusing this component starts again from its first source.
    const [progress, setProgress] = useState({ key, index: 0, loaded: false });
    const { index, loaded } = progress.key === key ? progress : { index: 0, loaded: false };
    const markLoaded = () => setProgress({ key, index, loaded: true });

    const exhausted = index >= candidates.length;
    const src = exhausted ? placeholder : candidates[index];

    return {
        src,
        unavailable: exhausted,
        loaded,
        onLoad: markLoaded,
        onError: () => {
            if (!exhausted) setProgress({ key, index: index + 1, loaded: false });
        },
    };
}

const PreviewImage = styled.img<{ $loaded: boolean }>`
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    /* contain, not cover: a herbarium sheet is mostly the plant, cropping would lose it */
    object-fit: contain;
    opacity: ${(p) => (p.$loaded ? 1 : 0)};
    transition: opacity 0.2s ease;

    @media (prefers-reduced-motion: reduce) {
        transition: none;
    }
`;

const PreviewSkeleton = styled(LoadingSkeleton).attrs({ $height: '100%', $radius: '0' })`
    position: absolute;
    inset: 0;
`;

/**
 * Fills its parent (e.g. `CardImageStage`) with a specimen image: shimmer while it
 * loads, lazy-loaded, never a broken-image icon, with alt text naming the species.
 */
export function SpecimenPreview({
    sources,
    name,
    width = 300,
    height = 220,
}: {
    sources: Array<string | null | undefined>;
    /** Scientific name, used for the alt text. */
    name: string;
    /** Size of the "no image" placeholder, matching the box it fills. */
    width?: number;
    height?: number;
}) {
    const { t } = useTranslation();
    const image = useFallbackImage(
        sources,
        imageNotFoundPlaceholder(width, height, t('species.noImage')),
    );

    return (
        <>
            {!image.loaded && <PreviewSkeleton />}
            <PreviewImage
                ref={(img) => {
                    // Already complete (cached, or loaded before hydration): onLoad will not fire.
                    if (img?.complete && img.naturalWidth > 0 && !image.loaded) image.onLoad();
                }}
                src={image.src}
                alt={t(image.unavailable ? 'species.previewUnavailableAlt' : 'species.previewAlt', { name })}
                loading="lazy"
                decoding="async"
                $loaded={image.loaded}
                onLoad={image.onLoad}
                onError={image.onError}
            />
        </>
    );
}
