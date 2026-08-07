export interface NotificationData {
    request_id: number;
    status: 'submitted' | 'completed' | 'failed' | 'retrying' | 'processing';
    species: string | null;
    image_path: string | null;
    error_message: string | null;
    attempt?: number;
    max_attempts?: number;
    retrying_phase?: 'running' | 'failed';
}

export interface AppNotification {
    id: string;
    data: NotificationData;
    read_at: string | null;
    created_at: string;
}

export interface NotificationsResponse {
    notifications: AppNotification[];
    unread_count: number;
}
