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
    const iconSize = Math.min(width, height) * 0.4;
    const iconX = width / 2 - iconSize / 2;
    const iconY = height * 0.14;
    const fontSize = Math.max(11, Math.min(width, height) * 0.065);
    const textY = Math.min(iconY + iconSize + fontSize + 12, height - 8);

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="100%" height="100%" fill="#eef1ea"/>
<svg x="${iconX}" y="${iconY}" width="${iconSize}" height="${iconSize}" viewBox="0 0 100 100">
<ellipse cx="50" cy="82" rx="30" ry="6" fill="#c9cfc0"/>
<path d="M50 82 C50 65 50 50 50 32" stroke="#5c7a4e" stroke-width="4" fill="none" stroke-linecap="round"/>
<path d="M50 58 C25 52 18 32 38 26 C41 40 46 50 50 58 Z" fill="#6f9457"/>
<path d="M50 42 C75 34 80 12 60 9 C57 24 52 34 50 42 Z" fill="#8fb377"/>
</svg>
<text x="50%" y="${textY}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="${fontSize}" fill="#7a8272">${text}</text>
</svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
