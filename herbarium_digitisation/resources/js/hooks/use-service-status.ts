import axios from 'axios';
import { useCallback, useEffect, useState } from 'react';
import type { ServiceStatusItem } from '@/lib/serviceStatus';

/**
 * Fetches reachability for every service via GET /api/service-status.
 * Fires the first ping `autoPingDelayMs` after mount (rather than competing
 * with initial page load) when `enabled` is true; `refresh()` re-pings on
 * demand from either caller.
 */
export function useServiceStatus(enabled: boolean = true, autoPingDelayMs: number = 5000) {
    const [services, setServices] = useState<ServiceStatusItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [checked, setChecked] = useState(false);
    const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);

    const refresh = useCallback(async () => {
        setLoading(true);
        try {
            const response = await axios.get('/api/service-status');
            setServices(response.data.services || []);
            setLastCheckedAt(new Date());
            setChecked(true);
        } catch (error) {
            console.error('Service status handshake failed:', error);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!enabled) return;
        const timer = setTimeout(refresh, autoPingDelayMs);
        return () => clearTimeout(timer);
    }, [enabled, autoPingDelayMs, refresh]);

    return { services, loading, checked, lastCheckedAt, refresh };
}
