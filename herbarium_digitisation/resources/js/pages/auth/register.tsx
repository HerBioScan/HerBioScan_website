import React, { FormEvent, ChangeEvent, useState } from 'react';
import { useForm, Link } from '@inertiajs/react';
import styled from 'styled-components';
import { CheckCircle2 } from 'lucide-react';
import HerBioScanSplitLayout, {
    SplitBottomText,
} from '@/layouts/auth/herbioscan-split-layout';
import { suggestedDomain } from '@/lib/emailUtils';
import { useTranslation } from '@/lib/i18n';
import {
    FormLabel,
    FormSubtitle,
    FormTitle,
    PrimaryButton as SubmitButton,
    typography,
} from '@/styles/shared';

const Form = styled.form`
    display: flex;
    flex-direction: column;
    gap: 1.3rem;
`;

const FormGroup = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
`;

const Input = styled.input<{ $hasError?: boolean }>`
    padding: 1rem 1.1rem;
    border: 1.5px solid
        ${(props) => (props.$hasError ? '#dc3545' : 'transparent')};
    border-radius: 10px;
    background: ${(props) => props.theme.cardBg};
    color: ${(props) => props.theme.text};
    font-size: ${typography.sizes.medium};

    &::placeholder {
        color: ${(props) => props.theme.mutedText};
    }

    &:focus {
        outline: 2px solid
            ${(props) =>
                props.$hasError
                    ? 'rgba(220,53,69,0.25)'
                    : 'rgba(103, 152, 77, 0.25)'};
    }
`;

const FieldError = styled.span`
    color: #dc3545;
    font-size: ${typography.sizes.small};
`;

// Shown in place of the form once the access request has been submitted
const SentPanel = styled.div`
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 1rem;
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
        line-height: 1.6;
        color: ${(props) => props.theme.mutedText};
    }
`;

export default function Register() {
    const { t } = useTranslation();
    const { data, setData, post, processing, errors } = useForm({
        email: '',
    });

    const [submitted, setSubmitted] = useState(false);
    const [emailError, setEmailError] = useState<string | null>(null);

    const validateEmailDomain = (email: string) => {
        const atIdx = email.lastIndexOf('@');
        if (atIdx < 1 || !email.slice(atIdx + 1).includes('.')) {
            setEmailError(null);
            return;
        }
        const domain = email.slice(atIdx + 1);
        const suggestion = suggestedDomain(domain);
        setEmailError(
            suggestion ? t('auth.didYouMean', { domain: suggestion }) : null,
        );
    };

    // Registration is an access request: only the email is sent. The account
    // stays pending until an admin approves it and emails a set-password link.
    const submit = (e: FormEvent) => {
        e.preventDefault();
        if (emailError) return;
        post('/register', { onSuccess: () => setSubmitted(true) });
    };

    return (
        <HerBioScanSplitLayout>
            {submitted ? (
                <SentPanel>
                    <CheckCircle2 />
                    <h3>{t('auth.requestSentTitle')}</h3>
                    <p>{t('auth.requestSentBody')}</p>
                    <p>
                        <strong>{data.email}</strong>
                    </p>
                </SentPanel>
            ) : (
                <>
                    <FormTitle>{t('auth.requestAccess')}</FormTitle>

                    <FormSubtitle>{t('auth.requestSubtitle')}</FormSubtitle>

                    <Form onSubmit={submit} aria-label={t('auth.formLabel')}>
                        <FormGroup>
                            <FormLabel>{t('auth.email')}</FormLabel>
                            <Input
                                type="email"
                                placeholder="john@example.com"
                                maxLength={254}
                                value={data.email}
                                $hasError={!!errors.email || !!emailError}
                                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                                    setData('email', e.target.value);
                                    if (emailError)
                                        validateEmailDomain(e.target.value);
                                }}
                                onBlur={() => validateEmailDomain(data.email)}
                            />
                            {(emailError || errors.email) && (
                                <FieldError>
                                    {emailError ?? errors.email}
                                </FieldError>
                            )}
                        </FormGroup>

                        <SubmitButton type="submit" disabled={processing}>
                            {processing
                                ? t('auth.sending')
                                : t('auth.requestAccess')}
                        </SubmitButton>
                    </Form>
                </>
            )}

            <SplitBottomText>
                {submitted ? (
                    <Link href="/login">{t('auth.backToLogin')}</Link>
                ) : (
                    <>
                        {t('auth.haveAccount')}{' '}
                        <Link href="/login">{t('auth.login')}</Link>
                    </>
                )}
            </SplitBottomText>
        </HerBioScanSplitLayout>
    );
}
