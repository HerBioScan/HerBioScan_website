// The XSRF-TOKEN cookie is reissued by Laravel on every response, so unlike
// the `csrf-token` <meta> tag (rendered once when the page loads) it stays
// valid for the lifetime of a long-running Inertia SPA session. Laravel
// decrypts this value when it arrives as the X-XSRF-TOKEN header, so send it
// there instead of X-CSRF-TOKEN to avoid "CSRF token mismatch" on pages that
// poll or stay open across a session/token rotation.
export function resolveXsrfCookie(): string {
    const xsrfCookie = document.cookie
        .split('; ')
        .find((cookie) => cookie.startsWith('XSRF-TOKEN='))
        ?.split('=')
        .slice(1)
        .join('=');
    return xsrfCookie ? decodeURIComponent(xsrfCookie) : '';
}
