import { createInertiaApp, router } from '@inertiajs/react';
import { resolvePageComponent } from 'laravel-vite-plugin/inertia-helpers';
import { StrictMode, useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from 'styled-components';
import '../css/app.css';
import '@/bootstrap';
import { PcdUploadStatusWidget } from '@/components/pcd-upload-status-widget';
import { initializeTheme } from '@/hooks/use-appearance';
import { lightTheme, darkTheme } from './themes/theme';

// When the session expires the server returns 419 (CSRF token mismatch).
// Redirect to login so the user gets a fresh session, CSRF token, and a clear message.
router.on('invalid', (event) => {
    if (event.detail.response.status === 419) {
        event.preventDefault();
        window.location.href = '/login?expired=1';
    }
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
                    <App {...props} />
                    <PcdUploadStatusWidget />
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