import { wayfinder } from '@laravel/vite-plugin-wayfinder';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import laravel from 'laravel-vite-plugin';
import { loadEnv } from 'vite';
// import { defineConfig } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
    // Derive the LAN host from APP_URL (set per-machine in the gitignored .env)
    // instead of hardcoding an IP here, so this file never needs machine-specific edits.
    const env = loadEnv(mode, process.cwd(), '');
    let lanHost: string | undefined;
    try {
        const { hostname } = new URL(env.APP_URL ?? '');
        if (hostname && hostname !== 'localhost' && hostname !== '127.0.0.1') {
            lanHost = hostname;
        }
    } catch {
        lanHost = undefined;
    }

    return {
        plugins: [
            laravel({
                input: ['resources/css/app.css', 'resources/js/app.tsx'],
                ssr: 'resources/js/ssr.tsx',
                refresh: true,
            }),
            react({
                babel: {
                    plugins: ['babel-plugin-react-compiler'],
                },
            }),
            tailwindcss(),
            wayfinder({
                formVariants: true,
            }),
        ],
        server: {
            host: true,
            port: 5173,
            strictPort: true,
            cors: true,
            ...(lanHost && {
                origin: `http://${lanHost}:5173`,
                hmr: {
                    host: lanHost,
                    protocol: 'ws',
                    port: 5173,
                },
            }),
        },
        esbuild: {
            jsx: 'automatic',
        },
        test: {
            globals: true,
            environment: 'jsdom',
            setupFiles: './resources/js/setupTest.tsx', // Make sure this file exists
        },
    };
});
