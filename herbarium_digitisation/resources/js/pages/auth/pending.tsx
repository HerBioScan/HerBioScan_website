import { Head, router } from '@inertiajs/react';
import { Clock } from 'lucide-react';
import styled from 'styled-components';
import TextLink from '@/components/text-link';
import HerbascanSplitLayout, {
    SplitBottomText,
} from '@/layouts/auth/herbascan-split-layout';
import { useTranslation } from '@/lib/i18n';
import { logout } from '@/routes';
import {
    FormSubtitle,
    FormTitle,
    PrimaryButton as CheckButton,
    typography,
} from '@/styles/shared';

// Email the request was made for, shown above the "Check again" button.
const EmailPanel = styled.div`
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    margin-bottom: 1.3rem;
    padding: 1.75rem 2rem;
    border-radius: 16px;
    background: ${(props) => props.theme.cardBg};
    color: ${(props) => props.theme.text};
    font-size: ${typography.sizes.medium};
    font-weight: 600;
    word-break: break-all;

    svg {
        width: 2.5rem;
        height: 2.5rem;
        color: ${(props) => props.theme.secondaryGreen};
    }
`;

// Holding page for an account that is registered but not yet approved by an admin.
// EnsureUserIsActive keeps pending accounts on this page; "Check again" just reloads the app,
// which lands on the dashboard once the account has been approved.
export default function Pending({ email }: { email: string }) {
    const { t } = useTranslation();

    return (
        <HerbascanSplitLayout>
            <Head title={t('auth.pendingTitle')} />

            <FormTitle>{t('auth.pendingTitle')}</FormTitle>

            <FormSubtitle>{t('auth.pendingBody')}</FormSubtitle>

            <EmailPanel>
                <Clock />
                {email}
            </EmailPanel>

            <CheckButton type="button" onClick={() => router.visit('/')}>
                {t('auth.pendingCheck')}
            </CheckButton>

            <SplitBottomText>
                <TextLink href={logout()}>{t('common.logout')}</TextLink>
            </SplitBottomText>
        </HerbascanSplitLayout>
    );
}
