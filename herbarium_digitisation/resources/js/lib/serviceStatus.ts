import type { LucideIcon } from 'lucide-react';
import {
    Server,
    Zap,
    Database,
    Radio,
    HardDrive,
    Cpu,
    ShieldCheck,
    Palette,
    ScanText,
    Leaf,
    Bot,
    Flame,
} from 'lucide-react';
import type { StatusTone } from '@/styles/shared';

// 'degraded' comes from a service's own /health body (e.g. colour_correction
// reports it when its detector failed to load) -- distinct from 'offline'
// (unreachable) since the process is up and answering, just not fully ready.
export type ServiceStatusValue = 'online' | 'offline' | 'degraded' | 'unconfigured';

export type ServiceStatusItem = {
    key: string;
    label: string;
    status: ServiceStatusValue;
    latency_ms: number | null;
};

// Mirrors the fixed service list ServiceStatusController@index always
// returns - keep in sync with app/Http/Controllers/ServiceStatusController.php
export const SERVICE_ORDER = [
    'laravel',
    'vite',
    'database',
    'redis',
    'reverb',
    'seaweedfs',
    'identification',
    'iqc',
    'cc',
    'ocr',
    'herbascan',
    'ollama',
] as const;

export type ServiceKey = (typeof SERVICE_ORDER)[number];

export const SERVICE_ICONS: Record<ServiceKey, LucideIcon> = {
    laravel: Server,
    vite: Zap,
    database: Database,
    redis: Flame,
    reverb: Radio,
    seaweedfs: HardDrive,
    identification: Cpu,
    iqc: ShieldCheck,
    cc: Palette,
    ocr: ScanText,
    herbascan: Leaf,
    ollama: Bot,
};

export function statusToneFor(status: string): StatusTone {
    if (status === 'online') return 'success';
    if (status === 'offline') return 'error';
    return 'warning';
}

export type RankedService = {
    key: ServiceKey;
    status: ServiceStatusValue | 'checking';
    item?: ServiceStatusItem;
};

// Online services first (so a widget with limited room surfaces what's
// actually working), SERVICE_ORDER as the tiebreaker within each bucket.
export function rankServices(
    services: ServiceStatusItem[],
    checked: boolean,
): RankedService[] {
    const byKey = new Map(services.map((s) => [s.key, s]));
    const priority = (status: string) => (status === 'online' ? 0 : status === 'offline' ? 2 : 1);

    return SERVICE_ORDER.map((key) => {
        const item = byKey.get(key);
        const status: ServiceStatusValue | 'checking' = checked
            ? (item?.status ?? 'offline')
            : 'checking';
        return { key, status, item };
    }).sort((a, b) => priority(a.status) - priority(b.status));
}
