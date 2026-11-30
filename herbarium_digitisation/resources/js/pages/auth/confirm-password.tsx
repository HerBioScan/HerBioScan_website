import { Form, Head } from '@inertiajs/react';
import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import styled from 'styled-components';
import HerBioScanAuthLayout, {
    AuthFieldError,
    AuthFormGroup,
    AuthInput,
    AuthPasswordWrapper,
    AuthToggleButton,
} from '@/layouts/auth/herbioscan-auth-layout';
import { store } from '@/routes/password/confirm';
import { FormLabel, PrimaryButton as SubmitButton } from '@/styles/shared';
import { useTranslation } from '@/lib/i18n';

// <Form> already renders the <form>, so this only provides the spacing.
const FormBody = styled.div`
    display: flex;
    flex-direction: column;
    gap: 1.3rem;
`;

export default function ConfirmPassword() {
    const { t } = useTranslation();
    const [showPassword, setShowPassword] = useState(false);

    return (
        <HerBioScanAuthLayout
            title={t('auth.confirmTitle')}
            subtitle={t('auth.confirmSubtitle')}
        >
            <Head title={t('auth.confirmHead')} />

            <Form {...store.form()} resetOnSuccess={['password']}>
                {({ processing, errors }) => (
                    <FormBody>
                        <AuthFormGroup>
                            <FormLabel htmlFor="password">{t('auth.password')}</FormLabel>
                            <AuthPasswordWrapper>
                                <AuthInput
                                    id="password"
                                    type={showPassword ? 'text' : 'password'}
                                    name="password"
                                    placeholder={t('auth.enterPassword')}
                                    autoComplete="current-password"
                                    autoFocus
                                    $hasError={!!errors.password}
                                    style={{ flex: 1, paddingRight: '3rem' }}
                                />
                                <AuthToggleButton
                                    type="button"
                                    onClick={() => setShowPassword((v) => !v)}
                                    aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                                >
                                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                                </AuthToggleButton>
                            </AuthPasswordWrapper>
                            {errors.password && (
                                <AuthFieldError>{errors.password}</AuthFieldError>
                            )}
                        </AuthFormGroup>

                        <SubmitButton
                            type="submit"
                            disabled={processing}
                            data-test="confirm-password-button"
                        >
                            {processing ? t('auth.confirming') : t('auth.confirmPassword')}
                        </SubmitButton>
                    </FormBody>
                )}
            </Form>
        </HerBioScanAuthLayout>
    );
}
