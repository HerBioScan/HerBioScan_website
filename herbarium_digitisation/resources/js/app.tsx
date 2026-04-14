import { createInertiaApp } from '@inertiajs/react';
import { resolvePageComponent } from 'laravel-vite-plugin/inertia-helpers';
import { StrictMode, useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from 'styled-components';
import { lightTheme, darkTheme } from './themes/theme';
import '../css/app.css';
import '@/bootstrap';
import { initializeTheme } from '@/hooks/use-appearance';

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