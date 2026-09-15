import { createInertiaApp, router } from '@inertiajs/react';
import { resolvePageComponent } from 'laravel-vite-plugin/inertia-helpers';
import { StrictMode, useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from 'styled-components';
import '../css/app.css';
import '@/bootstrap';
import { PcdUploadStatusWidget } from '@/components/pcd-upload-status-widget';
import { initializeTheme } from '@/hooks/use-appearance';
import { initializeLocale, syncServerLocale } from '@/hooks/use-locale';
import { I18nProvider } from '@/lib/i18n';
import { lightTheme, darkTheme } from './themes/theme';

// When the session expires the server returns 419 (CSRF token mismatch).
// Redirect to login so the user gets a fresh session, CSRF token, and a clear message.
router.on('invalid', (event) => {
    if (event.detail.response.status === 419) {
        event.preventDefault();
        window.location.href = '/login?expired=1';
    }
});

// Keep the UI locale in sync with the account's saved value across SPA
// navigations (login, profile save, etc.) since those don't trigger a full
// reload and `initializeLocale` only runs once at boot.
router.on('success', (event) => {
    syncServerLocale(event.detail.page.props.auth?.user?.locale ?? null);
});

const appName = import.meta.env.VITE_APP_NAME || 'Laravel';

createInertiaApp({
    title: (title) => (title ? `${title} - ${appName}` : appName),
    resolve: (name) =>
        resolvePageComponent(
            `./pages/${name}.tsx`,
            import.meta.glob('./pages/**/*.tsx'),
        ),
    setup({ el, App, props }) {
        const root = createRoot(el);

        initializeLocale(props.initialPage.props.auth?.user?.locale ?? null);

        const RootApp = () => {
            const [isDark, setIsDark] = useState(document.documentElement.classList.contains('dark'));

            useEffect(() => {
                const observer = new MutationObserver(() => {
                    setIsDark(document.documentElement.classList.contains('dark'));
                });
                observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
                return () => observer.disconnect();
            }, []);

            return (
                <ThemeProvider theme={isDark ? darkTheme : lightTheme}>
                    <I18nProvider>
                        <App {...props} />
                        <PcdUploadStatusWidget />
                    </I18nProvider>
                </ThemeProvider>
            );
        };

        root.render(
            <StrictMode>
                <RootApp />
            </StrictMode>
        );
    },
});

initializeTheme();