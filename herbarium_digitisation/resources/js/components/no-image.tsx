import type React from 'react';
import { useTranslation } from '@/lib/i18n';
import { imageNotFoundPlaceholder } from '@/lib/utils';

/**
 * For <img>s that are awkward to restructure: `src` is the "No image" picture (use it when there is no
 * URL), and `onError` swaps a broken image to it once, undoing any rotation/zoom transform.
 */
export function useNoImageFallback() {
    const { t } = useTranslation();
    const src = imageNotFoundPlaceholder(300, 300, t('common.noImage'));
    return {
        src,
        onError: (e: React.SyntheticEvent<HTMLImageElement>) => {
            const img = e.currentTarget;
            if (img.getAttribute('src') === src) return;
            img.src = src;
            img.style.transform = 'none';
        },
    };
}

/**
 * The standard "No image" picture (leaf + label) shown wherever a specimen image is missing or fails
 * to load, so every page looks the same. `label={false}` drops the text for thumbnails too small for it.
 */
export function NoImage({
    width,
    height,
    label = true,
    style,
    className,
}: {
    width: number;
    height: number;
    label?: boolean;
    style?: React.CSSProperties;
    className?: string;
}) {
    const { t } = useTranslation();
    return (
        <img
            className={className}
            src={imageNotFoundPlaceholder(width, height, label ? t('common.noImage') : '')}
            alt={t('common.noImage')}
            style={{ width: '100%', height: '100%', objectFit: 'contain', ...style }}
        />
    );
}
