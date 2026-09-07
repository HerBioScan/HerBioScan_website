export interface IdentificationNotificationData {
    request_id: number;
    status: 'submitted' | 'completed' | 'failed' | 'retrying' | 'processing';
    species: string | null;
    image_path: string | null;
    error_message: string | null;
    attempt?: number;
    max_attempts?: number;
    retrying_phase?: 'running' | 'failed';
}

export interface DigitisationNotificationData {
    job_id: string;
    job_name: string | null;
    status: 'pending' | 'completed' | 'failed';
    error_message: string | null;
}

export type AppNotification =
    | { id: string; kind: 'IdentificationStatusChanged'; data: IdentificationNotificationData; read_at: string | null; created_at: string; updated_at: string }
    | { id: string; kind: 'DigitisationStatusChanged'; data: DigitisationNotificationData; read_at: string | null; created_at: string; updated_at: string };

export interface NotificationsResponse {
    notifications: AppNotification[];
    unread_count: number;
}
