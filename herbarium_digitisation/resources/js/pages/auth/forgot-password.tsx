import { Head, Link, useForm } from '@inertiajs/react';
import type { ChangeEvent, FormEvent } from 'react';
import { useState } from 'react';
import HerBioScanAuthLayout, {
    AuthBottomText,
    AuthFieldError,
    AuthForm,
    AuthFormGroup,
    AuthInput,
    AuthSuccessBanner,
} from '@/layouts/auth/herbioscan-auth-layout';
import { suggestedDomain } from '@/lib/emailUtils';
import { useTranslation } from '@/lib/i18n';
import { FormLabel, PrimaryButton as SubmitButton } from '@/styles/shared';

export default function ForgotPassword({ status }: { status?: string }) {
    const { t } = useTranslation();
    const { data, setData, post, processing, errors } = useForm({
        email: '',
    });

    const [emailError, setEmailError] = useState<string | null>(null);

    const validateEmailDomain = (email: string) => {
        const atIdx = email.lastIndexOf('@');
        if (atIdx < 1 || !email.slice(atIdx + 1).includes('.')) {
            setEmailError(null);
            return;
        }
        const suggestion = suggestedDomain(email.slice(atIdx + 1));
        setEmailError(suggestion ? `Did you mean @${suggestion}?` : null);
    };

    const submit = (e: FormEvent) => {
        e.preventDefault();
        if (emailError) return;
        post('/forgot-password');
    };

    return (
        <HerBioScanAuthLayout
            title={t('auth.forgotTitle')}
            subtitle={t('auth.forgotSubtitle')}
        >
            <Head title={t('auth.forgotHead')} />

            {status && <AuthSuccessBanner>{status}</AuthSuccessBanner>}

            <AuthForm onSubmit={submit}>
                <AuthFormGroup>
                    <FormLabel>{t('auth.email')}</FormLabel>
                    <AuthInput
                        type="email"
                        placeholder="john@example.com"
                        maxLength={254}
                        autoFocus
                        value={data.email}
                        $hasError={!!errors.email || !!emailError}
                        onChange={(e: ChangeEvent<HTMLInputElement>) => {
                            setData('email', e.target.value);
                            if (emailError) validateEmailDomain(e.target.value);
                        }}
                        onBlur={() => validateEmailDomain(data.email)}
                    />
                    {(emailError || errors.email) && (
                        <AuthFieldError>{emailError ?? errors.email}</AuthFieldError>
                    )}
                </AuthFormGroup>

                <SubmitButton type="submit" disabled={processing}>
                    {processing ? t('auth.sending') : t('auth.sendResetLink')}
                </SubmitButton>
            </AuthForm>

            <AuthBottomText>
                {t('auth.rememberPassword')} <Link href="/login">{t('auth.backToLogin')}</Link>
            </AuthBottomText>
        </HerBioScanAuthLayout>
    );
}
