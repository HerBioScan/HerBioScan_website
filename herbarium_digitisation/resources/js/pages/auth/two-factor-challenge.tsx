import { Form, Head } from '@inertiajs/react';
import { OTPInputContext, REGEXP_ONLY_DIGITS } from 'input-otp';
import { useContext, useMemo, useState } from 'react';
import styled from 'styled-components';
import { InputOTP } from '@/components/ui/input-otp';
import { OTP_MAX_LENGTH } from '@/hooks/use-two-factor-auth';
import HerbascanAuthLayout, {
    AuthBottomText,
    AuthFieldError,
    AuthFormGroup,
    AuthInput,
} from '@/layouts/auth/herbascan-auth-layout';
import { store } from '@/routes/two-factor/login';
import { PrimaryButton as SubmitButton } from '@/styles/shared';

const ChallengeForm = styled(Form)`
    display: flex;
    flex-direction: column;
    gap: 1.3rem;
`;

const OTPRow = styled.div`
    display: flex;
    justify-content: center;
    gap: 0.5rem;

    @media (max-width: 600px) {
        gap: 0.35rem;
    }
`;

const OTPCell = styled.div<{ $active?: boolean; $hasError?: boolean }>`
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 3rem;
    height: 3.5rem;
    border: 1.5px solid
        ${(props) => (props.$hasError ? '#dc3545' : 'transparent')};
    border-radius: 10px;
    background: ${(props) => props.theme.background};
    color: ${(props) => props.theme.text};
    font-size: 1.25rem;
    outline: ${(props) =>
        props.$active
            ? `2px solid ${props.$hasError ? 'rgba(220,53,69,0.25)' : 'rgba(103, 152, 77, 0.25)'}`
            : 'none'};

    @media (max-width: 600px) {
        width: 2.5rem;
        height: 3rem;
    }
`;

const Caret = styled.span`
    width: 1px;
    height: 1.25rem;
    background: ${(props) => props.theme.text};
    animation: otp-caret 1s step-end infinite;

    @keyframes otp-caret {
        50% {
            opacity: 0;
        }
    }
`;

const LinkButton = styled.button`
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    font: inherit;
    color: ${(props) => props.theme.secondaryGreen};
    font-weight: 700;
    text-decoration: underline;
`;

function OTPSlot({ index, hasError }: { index: number; hasError?: boolean }) {
    const { slots } = useContext(OTPInputContext);
    const { char, isActive, hasFakeCaret } = slots[index];

    return (
        <OTPCell $active={isActive} $hasError={hasError}>
            {char}
            {hasFakeCaret && <Caret />}
        </OTPCell>
    );
}

export default function TwoFactorChallenge() {
    const [showRecoveryInput, setShowRecoveryInput] = useState<boolean>(false);
    const [code, setCode] = useState<string>('');

    const authConfigContent = useMemo<{
        title: string;
        description: string;
        toggleText: string;
    }>(() => {
        if (showRecoveryInput) {
            return {
                title: 'Recovery code',
                description:
                    'Please confirm access to your account by entering one of your emergency recovery codes.',
                toggleText: 'login using an authentication code',
            };
        }

        return {
            title: 'Authentication code',
            description:
                'Enter the authentication code provided by your authenticator application.',
            toggleText: 'login using a recovery code',
        };
    }, [showRecoveryInput]);

    const toggleRecoveryMode = (clearErrors: () => void): void => {
        setShowRecoveryInput(!showRecoveryInput);
        clearErrors();
        setCode('');
    };

    return (
        <HerbascanAuthLayout
            title={authConfigContent.title}
            subtitle={authConfigContent.description}
        >
            <Head title="Two-factor authentication" />

            <ChallengeForm
                {...store.form()}
                resetOnError
                resetOnSuccess={!showRecoveryInput}
            >
                {({ errors, processing, clearErrors }) => (
                    <>
                        {showRecoveryInput ? (
                            <AuthFormGroup>
                                <AuthInput
                                    name="recovery_code"
                                    type="text"
                                    placeholder="Enter recovery code"
                                    autoFocus={showRecoveryInput}
                                    $hasError={!!errors.recovery_code}
                                    required
                                />
                                {errors.recovery_code && (
                                    <AuthFieldError>
                                        {errors.recovery_code}
                                    </AuthFieldError>
                                )}
                            </AuthFormGroup>
                        ) : (
                            <AuthFormGroup>
                                <InputOTP
                                    name="code"
                                    maxLength={OTP_MAX_LENGTH}
                                    value={code}
                                    onChange={(value) => setCode(value)}
                                    disabled={processing}
                                    pattern={REGEXP_ONLY_DIGITS}
                                    containerClassName="justify-center"
                                >
                                    <OTPRow>
                                        {Array.from(
                                            { length: OTP_MAX_LENGTH },
                                            (_, index) => (
                                                <OTPSlot
                                                    key={index}
                                                    index={index}
                                                    hasError={!!errors.code}
                                                />
                                            ),
                                        )}
                                    </OTPRow>
                                </InputOTP>
                                {errors.code && (
                                    <AuthFieldError style={{ textAlign: 'center' }}>
                                        {errors.code}
                                    </AuthFieldError>
                                )}
                            </AuthFormGroup>
                        )}

                        <SubmitButton type="submit" disabled={processing}>
                            Continue
                        </SubmitButton>

                        <AuthBottomText style={{ marginTop: 0 }}>
                            or you can{' '}
                            <LinkButton
                                type="button"
                                onClick={() => toggleRecoveryMode(clearErrors)}
                            >
                                {authConfigContent.toggleText}
                            </LinkButton>
                        </AuthBottomText>
                    </>
                )}
            </ChallengeForm>
        </HerbascanAuthLayout>
    );
}
