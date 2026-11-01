import type { TranslationKey } from '@/lib/i18n';

export type UserRole = 'admin' | 'junior_botanist' | 'senior_botanist';

/** i18n key for each role's display label. */
export const ROLE_LABEL_KEYS: Record<UserRole, TranslationKey> = {
    admin: 'profile.admin',
    junior_botanist: 'profile.juniorBotanist',
    senior_botanist: 'profile.seniorBotanist',
};

export function roleLabelKey(role: string | undefined | null): TranslationKey {
    return ROLE_LABEL_KEYS[role as UserRole] ?? ROLE_LABEL_KEYS.junior_botanist;
}
