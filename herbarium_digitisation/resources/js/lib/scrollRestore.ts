import { router } from '@inertiajs/react';

// Scroll position is remembered per URL, and put back only when the user
// arrives through a back link (see BackLink), not on ordinary navigation.

const POSITION = 'scrollpos:';
const FLAG = 'scrollrestore:';

export function markScrollRestore(href: string): void {
    try {
        sessionStorage.setItem(FLAG + href, '1');
    } catch {
        // storage unavailable: just no scroll restore
    }
}

export function initScrollRestore(): void {
    let queued = false;

    window.addEventListener(
        'scroll',
        () => {
            if (queued) return;
            queued = true;
            requestAnimationFrame(() => {
                queued = false;
                // 0 is the page resetting itself on arrival, not a position worth keeping.
                if (window.scrollY <= 0) return;
                try {
                    sessionStorage.setItem(POSITION + window.location.pathname + window.location.search, String(window.scrollY));
                } catch {
                    // ignore
                }
            });
        },
        { passive: true },
    );

    router.on('navigate', (event) => {
        const url = event.detail.page.url;
        try {
            if (!sessionStorage.getItem(FLAG + url)) return;
            sessionStorage.removeItem(FLAG + url);

            const y = Number(sessionStorage.getItem(POSITION + url));
            if (!(y > 0)) return;

            // Content such as charts arrives after the page does, so try a few times.
            [0, 150, 400, 900, 1600].forEach((delay) => {
                setTimeout(() => {
                    if (delay === 1600 || document.documentElement.scrollHeight >= y + window.innerHeight * 0.5) {
                        window.scrollTo(0, y);
                    }
                }, delay);
            });
        } catch {
            // ignore
        }
    });
}
