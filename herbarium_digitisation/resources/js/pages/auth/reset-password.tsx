import { Head, Link, useForm } from '@inertiajs/react';
import { Eye, EyeOff } from 'lucide-react';
import type { ChangeEvent, FormEvent } from 'react';
import { useState } from 'react';
import styled from 'styled-components';
import HerBioScanAuthLayout, {
    AuthBottomText,
    AuthFieldError,
    AuthForm,
    AuthFormGroup,
    AuthInput,
    AuthPasswordWrapper,
    AuthToggleButton,
} from '@/layouts/auth/herbioscan-auth-layout';
import { useTranslation } from '@/lib/i18n';
import { passwordRequirements } from '@/lib/passwordUtils';
import {
    FormLabel,
    PrimaryButton as SubmitButton,
    typography,
} from '@/styles/shared';

// Live checklist shown while the user types their password (same as register)
const RequirementsList = styled.ul`
    list-style: none;
    padding: 0.6rem 0.8rem;
    margin: 0;
    background: #f0f0f0;
    border-radius: 8px;
    font-size: ${typography.sizes.small};
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
`;

const Requirement = styled.li<{ $met: boolean }>`
    color: ${(props) => (props.$met ? '#2e7d32' : '#64748b')};
    &::before {
        content: '${(props) => (props.$met ? '✓' : '○')}';
        margin-right: 0.4rem;
    }
`;

type Props = {
    token: string;
    email: string;
    mode?: 'create' | 'reset';
};

export default function ResetPassword({ token, email, mode = 'reset' }: Props) {
    const { t } = useTranslation();
    const { data, setData, post, processing, errors, reset } = useForm({
        token,
        email,
        password: '',
        password_confirmation: '',
    });

    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);

    const reqs = passwordRequirements(data.password);
    const allMet = Object.values(reqs).every(Boolean);

    const submit = (e: FormEvent) => {
        e.preventDefault();
        post('/reset-password', {
            onFinish: () => reset('password', 'password_confirmation'),
        });
    };

    return (
        <HerBioScanAuthLayout
            title={mode === 'create' ? t('auth.createPasswordTitle') : t('auth.resetTitle')}
            subtitle={t('auth.resetSubtitle')}
        >
            <Head title={t('auth.resetHead')} />

            <AuthForm onSubmit={submit}>
                <AuthFormGroup>
                    <FormLabel>{t('auth.email')}</FormLabel>
                    <AuthInput type="email" value={data.email} readOnly />
                    {errors.email && <AuthFieldError>{errors.email}</AuthFieldError>}
                </AuthFormGroup>

                <AuthFormGroup>
                    <FormLabel>{t('auth.newPassword')}</FormLabel>
                    <AuthPasswordWrapper>
                        <AuthInput
                            type={showPassword ? 'text' : 'password'}
                            placeholder={t('auth.createPasswordPlaceholder')}
                            maxLength={72}
                            autoFocus
                            value={data.password}
                            $hasError={!!errors.password}
                            style={{ flex: 1, paddingRight: '3rem' }}
                            onChange={(e: ChangeEvent<HTMLInputElement>) =>
                                setData('password', e.target.value)
                            }
                        />
                        <AuthToggleButton
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                        >
                            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                        </AuthToggleButton>
                    </AuthPasswordWrapper>
                    {data.password.length > 0 && !allMet && (
                        <RequirementsList>
                            <Requirement $met={reqs.minLength}>
                                {t('auth.req.minLength')}
                            </Requirement>
                            <Requirement $met={reqs.hasUpper}>
                                {t('auth.req.upper')}
                            </Requirement>
                            <Requirement $met={reqs.hasLower}>
                                {t('auth.req.lower')}
                            </Requirement>
                            <Requirement $met={reqs.hasNumber}>
                                {t('auth.req.number')}
                            </Requirement>
                            <Requirement $met={reqs.hasSymbol}>
                                {t('auth.req.symbol', { examples: '! @ # $ % ^ & * _ - + = ?' })}
                            </Requirement>
                        </RequirementsList>
                    )}
                    {errors.password && (
                        <AuthFieldError>{errors.password}</AuthFieldError>
                    )}
                </AuthFormGroup>

                <AuthFormGroup>
                    <FormLabel>{t('auth.confirmPassword')}</FormLabel>
                    <AuthPasswordWrapper>
                        <AuthInput
                            type={showConfirmPassword ? 'text' : 'password'}
                            placeholder={t('auth.confirmPasswordPlaceholder')}
                            maxLength={72}
                            value={data.password_confirmation}
                            $hasError={!!errors.password_confirmation}
                            style={{ flex: 1, paddingRight: '3rem' }}
                            onChange={(e: ChangeEvent<HTMLInputElement>) =>
                                setData('password_confirmation', e.target.value)
                            }
                        />
                        <AuthToggleButton
                            type="button"
                            onClick={() => setShowConfirmPassword((v) => !v)}
                            aria-label={
                                showConfirmPassword ? t('auth.hidePassword') : t('auth.showPassword')
                            }
                        >
                            {showConfirmPassword ? (
                                <EyeOff size={18} />
                            ) : (
                                <Eye size={18} />
                            )}
                        </AuthToggleButton>
                    </AuthPasswordWrapper>
                    {errors.password_confirmation && (
                        <AuthFieldError>{errors.password_confirmation}</AuthFieldError>
                    )}
                </AuthFormGroup>

                <SubmitButton type="submit" disabled={processing}>
                    {processing ? t('auth.resetting') : t('auth.resetPassword')}
                </SubmitButton>
            </AuthForm>

            <AuthBottomText>
                {t('auth.rememberPassword')} <Link href="/login">{t('auth.backToLogin')}</Link>
            </AuthBottomText>
        </HerBioScanAuthLayout>
    );
}
