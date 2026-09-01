import type { InertiaLinkProps } from '@inertiajs/react';
import { clsx } from 'clsx';
import type { ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}

export function toUrl(url: NonNullable<InertiaLinkProps['href']>): string {
    return typeof url === 'string' ? url : url.url;
}

// Inline SVG data URI so a missing specimen image never depends on reaching
// an external placeholder service (the app is used offline/on a LAN).
export function imageNotFoundPlaceholder(width: number, height: number, text = 'Image Not Found'): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#e5e5e0"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-family="system-ui, sans-serif" font-size="16" fill="#8a8a82">${text}</text></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
