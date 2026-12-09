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
// The SVG has no size of its own and is laid out in percentages, so it fills whatever box shows it
// (even with object-fit: contain) with no gaps beside it; width/height only size the label text.
export function imageNotFoundPlaceholder(width: number, height: number, text = 'No image'): string {
    const fontSize = Math.max(11, Math.min(width, height) * 0.065);
    // The leaf keeps its shape (the nested viewBox) and sits centred in this area of the box.
    const icon = text ? 'x="25%" y="14%" width="50%" height="48%"' : 'x="15%" y="15%" width="70%" height="70%"';

    const svg = `<svg xmlns="http://www.w3.org/2000/svg">
<rect width="100%" height="100%" fill="#eef1ea"/>
<svg ${icon} viewBox="0 0 100 100">
<ellipse cx="50" cy="82" rx="30" ry="6" fill="#c9cfc0"/>
<path d="M50 82 C50 65 50 50 50 32" stroke="#5c7a4e" stroke-width="4" fill="none" stroke-linecap="round"/>
<path d="M50 58 C25 52 18 32 38 26 C41 40 46 50 50 58 Z" fill="#6f9457"/>
<path d="M50 42 C75 34 80 12 60 9 C57 24 52 34 50 42 Z" fill="#8fb377"/>
</svg>
<text x="50%" y="72%" text-anchor="middle" dominant-baseline="middle" font-family="system-ui, sans-serif" font-size="${fontSize}" fill="#7a8272">${text}</text>
</svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
