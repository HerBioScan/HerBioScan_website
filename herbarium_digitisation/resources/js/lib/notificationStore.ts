import { resolveXsrfCookie } from '@/lib/csrf';
import type { AppNotification, NotificationsResponse } from '@/types/notification';

/**
 * Module-level notification store (observer pattern).
 *
 * Pages each render their own <AppSidebar />, so it unmounts/remounts on every
 * Inertia navigation. Keeping the notification state and the Reverb
 * subscription in component state meant a REST refetch plus a leave/re-join of
 * the channel on every page change. Here the subscription lives for the whole
 * session: one initial fetch, then pushes from `.NotificationUpdated`.
 */
interface NotificationState {
    notifications: AppNotification[];
    unreadCount: number;
}

const EMPTY: NotificationState = { notifications: [], unreadCount: 0 };

let state: NotificationState = EMPTY;
let connectedUserId: number | null = null;
let channelName: string | null = null;
const listeners = new Set<() => void>();

function setState(next: NotificationState) {
    state = next;
    listeners.forEach((l) => l());
}

function applyResponse(data: NotificationsResponse | null) {
    if (!data) return;
    setState({
        notifications: data.notifications || [],
        unreadCount: data.unread_count || 0,
    });
}

export function subscribeNotifications(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function getNotificationSnapshot(): NotificationState {
    return state;
}

/** Idempotent: repeated calls for the same user (remounts, StrictMode) do nothing. */
export function connectNotifications(userId: number) {
    if (connectedUserId === userId) return;
    if (connectedUserId !== null) disconnectNotifications();

    connectedUserId = userId;

    fetch('/api/user/notifications')
        .then((res) => (res.ok ? res.json() : null))
        .then((data: NotificationsResponse | null) => {
            // Ignore a response that arrives after logout / user switch.
            if (connectedUserId === userId) applyResponse(data);
        })
        .catch(console.error);

    if (!window.Echo) return;

    channelName = `notifications.user.${userId}`;
    window.Echo.private(channelName).listen('.NotificationUpdated', (data: NotificationsResponse) => {
        applyResponse(data);
    });
}

export function disconnectNotifications() {
    if (channelName) window.Echo?.leave(channelName);
    channelName = null;
    connectedUserId = null;
    if (state !== EMPTY) setState(EMPTY);
}

export async function markNotificationRead(id: string) {
    const notification = state.notifications.find((n) => n.id === id);
    if (!notification || notification.read_at !== null) return;

    setState({
        unreadCount: Math.max(0, state.unreadCount - 1),
        notifications: state.notifications.map((n) =>
            n.id === id ? { ...n, read_at: new Date().toISOString() } : n,
        ),
    });

    try {
        await fetch(`/api/user/notifications/${id}/mark-read`, {
            method: 'POST',
            headers: { 'X-XSRF-TOKEN': resolveXsrfCookie() },
            credentials: 'include',
        });
    } catch (err) {
        console.error('Failed to mark notification as read:', err);
    }
}

export async function markAllNotificationsRead() {
    setState({
        unreadCount: 0,
        notifications: state.notifications.map((n) => ({
            ...n,
            read_at: n.read_at ?? new Date().toISOString(),
        })),
    });

    try {
        await fetch('/api/user/notifications/mark-read', {
            method: 'POST',
            headers: { 'X-XSRF-TOKEN': resolveXsrfCookie() },
            credentials: 'include',
        });
    } catch (err) {
        console.error('Failed to mark notifications as read:', err);
    }
}
