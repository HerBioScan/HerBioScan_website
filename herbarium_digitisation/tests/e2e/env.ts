import path from 'node:path';

// Shared by playwright.config.ts and the specs/helpers.
export const E2E_PORT = process.env.E2E_PORT ?? '8100';
export const BASE_URL =
    process.env.E2E_BASE_URL ?? `http://127.0.0.1:${E2E_PORT}`;

// Seeded by database/seeders/UsersSeeder.php.
export const USER = {
    email: process.env.E2E_EMAIL ?? 'test@example.com',
    password: process.env.E2E_PASSWORD ?? '1234',
};
// Seeded by E2eSeeder; a junior botanist (own records only). The default USER is a senior botanist.
export const JUNIOR = { email: 'junior@example.com', password: '1234' };
export const ADMIN = {
    email: process.env.E2E_ADMIN_EMAIL ?? 'admin123@gmail.com',
    password: process.env.E2E_ADMIN_PASSWORD ?? 'Admin123!',
};

// storageState files written by auth.setup.ts (root /playwright/.auth is gitignored).
const authDir = path.resolve(__dirname, '../../../playwright/.auth');
export const USER_STATE = path.join(authDir, 'user.json');
export const JUNIOR_STATE = path.join(authDir, 'junior.json');
export const ADMIN_STATE = path.join(authDir, 'admin.json');
export const GUEST_STATE = { cookies: [], origins: [] };

// Where the e2e app sends Herbascan/OCR submissions. Nothing real listens here; pipeline/rotation.spec.ts
// starts receivers on these ports. High ports so a live service on 9000/8002 is never hit or blocked.
export const FAKE_HERBASCAN = { port: 19000, url: 'http://127.0.0.1:19000' };
export const FAKE_OCR = { port: 18002, url: 'http://127.0.0.1:18002' };

// Callback bearer tokens. The e2e app is started with these values; for @real runs
// export the real HERBASCAN/IQC/OCR/CC_CALLBACK_TOKEN values before running so the
// live services' callbacks are accepted.
const token = (name: string) => process.env[name] ?? `e2e-${name.toLowerCase()}`;
export const TOKENS = {
    HERBASCAN_CALLBACK_TOKEN: token('HERBASCAN_CALLBACK_TOKEN'),
    IQC_CALLBACK_TOKEN: token('IQC_CALLBACK_TOKEN'),
    OCR_CALLBACK_TOKEN: token('OCR_CALLBACK_TOKEN'),
    CC_CALLBACK_TOKEN: token('CC_CALLBACK_TOKEN'),
};
