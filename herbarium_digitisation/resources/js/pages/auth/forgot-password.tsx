import { Head, Link, useForm } from '@inertiajs/react';
import type { ChangeEvent, FormEvent } from 'react';
import { useState } from 'react';
import HerbascanAuthLayout, {
    AuthBottomText,
    AuthFieldError,
    AuthForm,
    AuthFormGroup,
    AuthInput,
    AuthSuccessBanner,
} from '@/layouts/auth/herbascan-auth-layout';
import { suggestedDomain } from '@/lib/emailUtils';
import { FormLabel, PrimaryButton as SubmitButton } from '@/styles/shared';

export default function ForgotPassword({ status }: { status?: string }) {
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
        <HerbascanAuthLayout
            title="Forgot your password?"
            subtitle="Enter your email and we'll send you a link to reset your password"
        >
            <Head title="Forgot password" />

            {status && <AuthSuccessBanner>{status}</AuthSuccessBanner>}

            <AuthForm onSubmit={submit}>
                <AuthFormGroup>
                    <FormLabel>Email Address</FormLabel>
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
                    {processing ? 'Sending...' : 'Send Reset Link'}
                </SubmitButton>
            </AuthForm>

            <AuthBottomText>
                Remember your password? <Link href="/login">Back to Login</Link>
            </AuthBottomText>
        </HerbascanAuthLayout>
    );
}
