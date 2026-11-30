import { Head } from '@inertiajs/react';
import { Clock } from 'lucide-react';
import styled from 'styled-components';
import TextLink from '@/components/text-link';
import HerBioScanSplitLayout, {
    SplitBottomText,
} from '@/layouts/auth/herbioscan-split-layout';
import { useTranslation } from '@/lib/i18n';
import { logout } from '@/routes';
import { FormSubtitle, FormTitle, typography } from '@/styles/shared';

// "Request sent" card with the email the request was made for (same look as the register page's sent card).
const SentPanel = styled.div`
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 1rem;
    margin-bottom: 1.3rem;
    padding: 2.5rem 2rem;
    border-radius: 16px;
    background: ${(props) => props.theme.cardBg};

    svg {
        width: 3.5rem;
        height: 3.5rem;
        color: ${(props) => props.theme.secondaryGreen};
    }

    h3 {
        margin: 0;
        font-size: ${typography.sizes.large};
        color: ${(props) => props.theme.text};
    }

    p {
        margin: 0;
        font-size: ${typography.sizes.medium};
        font-weight: 600;
        color: ${(props) => props.theme.text};
        word-break: break-all;
    }
`;

// Holding page for an account that is registered but not yet approved by an admin.
// EnsureUserIsActive keeps pending accounts on this page; "Back to Login" logs out
// and returns to the login page.
export default function Pending({ email }: { email: string }) {
    const { t } = useTranslation();

    return (
        <HerBioScanSplitLayout>
            <Head title={t('auth.pendingTitle')} />

            <FormTitle>{t('auth.pendingTitle')}</FormTitle>

            <FormSubtitle>{t('auth.pendingBody')}</FormSubtitle>

            <SentPanel>
                <Clock />
                <h3>{t('auth.requestSentTitle')}</h3>
                <p>{email}</p>
            </SentPanel>

            <SplitBottomText>
                <TextLink href={logout()}>{t('auth.backToLogin')}</TextLink>
            </SplitBottomText>
        </HerBioScanSplitLayout>
    );
}
