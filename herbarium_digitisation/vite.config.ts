import { wayfinder } from '@laravel/vite-plugin-wayfinder';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import laravel from 'laravel-vite-plugin';
// import { defineConfig } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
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
        host: '0.0.0.0',
        port: 5173,
        strictPort: true,
        origin: 'http://172.17.121.83:5173', // Change to Server's IP address
        hmr: {
          host: '172.17.121.83', // Change to Server's IP address
          protocol: 'ws',
          port: 5173,
        },
        cors: true,
    },
    esbuild: {
        jsx: 'automatic',
    },
    test: {
        globals: true,
        environment: 'jsdom',
        // Playwright specs live in tests/e2e and must not be collected by vitest.
        include: ['resources/js/**/*.test.{ts,tsx}'],
        setupFiles: './resources/js/setupTest.tsx', // Make sure this file exists
    },
});
