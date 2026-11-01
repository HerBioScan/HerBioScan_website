export type User = {
    // Model's actual primary key column — id does not exist at runtime.
    user_id: number;
    id: number;
    name: string;
    email: string;
    avatar?: string;
    email_verified_at: string | null;
    two_factor_enabled?: boolean;
    role: 'admin' | 'junior_botanist' | 'senior_botanist';
    status: 'active' | 'inactive';
    locale: 'en' | 'zh' | 'ms';
    created_at: string;
    updated_at: string;
    [key: string]: unknown;
};

export type Auth = {
    user: User;
};

export type TwoFactorSetupData = {
    svg: string;
    url: string;
};

export type TwoFactorSecretKey = {
    secretKey: string;
};
