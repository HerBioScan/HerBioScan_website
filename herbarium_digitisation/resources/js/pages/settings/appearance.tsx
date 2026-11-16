import { Head } from '@inertiajs/react';
import AppearanceTabs from '@/components/appearance-tabs';
import Heading from '@/components/heading';
import AppLayout from '@/layouts/app-layout';
import SettingsLayout from '@/layouts/settings/layout';
import { edit as editAppearance } from '@/routes/appearance';
import type { BreadcrumbItem } from '@/types';
import { useTranslation } from '@/lib/i18n';

export default function Appearance() {
    const { t } = useTranslation();
    const breadcrumbs: BreadcrumbItem[] = [{ title: t('settings.appearanceHeading'), href: editAppearance() }];
    return (
        <AppLayout breadcrumbs={breadcrumbs}>
            <Head title={t('settings.appearanceHeading')} />

            <h1 className="sr-only">{t('settings.appearanceHeading')}</h1>

            <SettingsLayout>
                <div className="space-y-6">
                    <Heading
                        variant="small"
                        title={t('settings.appearanceHeading')}
                        description={t('settings.appearanceDesc')}
                    />
                    <AppearanceTabs />
                </div>
            </SettingsLayout>
        </AppLayout>
    );
}
