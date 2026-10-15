/**
 * Formats the duration between a start and end timestamp as "1h 02m 03s" /
 * "2m 14s" / "9s". `endedAt` null/undefined means still running - duration is
 * measured against the current time instead (ticks up as the caller re-polls).
 */
export function formatElapsedDuration(
    startedAt: string | null | undefined,
    endedAt: string | null | undefined,
): string | null {
    if (!startedAt) {
        return null;
    }

    const start = new Date(startedAt).getTime();
    const end = endedAt ? new Date(endedAt).getTime() : Date.now();

    if (Number.isNaN(start) || Number.isNaN(end)) {
        return null;
    }

    const totalSeconds = Math.max(0, Math.floor((end - start) / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (hours > 0) {
        return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
    }
    if (minutes > 0) {
        return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
    }
    return `${seconds}s`;
}
