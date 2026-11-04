import { Head, router } from '@inertiajs/react';
import TextLink from '@/components/text-link';
import { Button } from '@/components/ui/button';
import AuthLayout from '@/layouts/auth-layout';
import { useTranslation } from '@/lib/i18n';
import { logout } from '@/routes';

// Holding page for an account that is registered but not yet approved by an admin.
// EnsureUserIsActive keeps pending accounts on this page; "Check again" just reloads the app,
// which lands on the dashboard once the account has been approved.
export default function Pending({ email }: { email: string }) {
    const { t } = useTranslation();

    return (
        <AuthLayout
            title={t('auth.pendingTitle')}
            description={t('auth.pendingBody')}
        >
            <Head title={t('auth.pendingTitle')} />

            <div className="space-y-6 text-center">
                <p className="text-sm font-medium">{email}</p>

                <Button variant="secondary" onClick={() => router.visit('/')}>
                    {t('auth.pendingCheck')}
                </Button>

                <TextLink href={logout()} className="mx-auto block text-sm">
                    {t('common.logout')}
                </TextLink>
            </div>
        </AuthLayout>
    );
}
