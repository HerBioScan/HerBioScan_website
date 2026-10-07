import { Head, Link, useForm } from '@inertiajs/react';
import { Eye, EyeOff } from 'lucide-react';
import type { ChangeEvent, FormEvent } from 'react';
import { useState } from 'react';
import styled from 'styled-components';
import HerbascanAuthLayout, {
    AuthBottomText,
    AuthFieldError,
    AuthForm,
    AuthFormGroup,
    AuthInput,
    AuthPasswordWrapper,
    AuthToggleButton,
} from '@/layouts/auth/herbascan-auth-layout';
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
};

export default function ResetPassword({ token, email }: Props) {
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
        <HerbascanAuthLayout
            title="Reset your password"
            subtitle="Choose a new password for your account"
        >
            <Head title="Reset password" />

            <AuthForm onSubmit={submit}>
                <AuthFormGroup>
                    <FormLabel>Email Address</FormLabel>
                    <AuthInput type="email" value={data.email} readOnly />
                    {errors.email && <AuthFieldError>{errors.email}</AuthFieldError>}
                </AuthFormGroup>

                <AuthFormGroup>
                    <FormLabel>New Password</FormLabel>
                    <AuthPasswordWrapper>
                        <AuthInput
                            type={showPassword ? 'text' : 'password'}
                            placeholder="Create a strong password"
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
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                        </AuthToggleButton>
                    </AuthPasswordWrapper>
                    {data.password.length > 0 && !allMet && (
                        <RequirementsList>
                            <Requirement $met={reqs.minLength}>
                                At least 8 characters
                            </Requirement>
                            <Requirement $met={reqs.hasUpper}>
                                At least one uppercase letter
                            </Requirement>
                            <Requirement $met={reqs.hasLower}>
                                At least one lowercase letter
                            </Requirement>
                            <Requirement $met={reqs.hasNumber}>
                                At least one number
                            </Requirement>
                            <Requirement $met={reqs.hasSymbol}>
                                At least one special character (e.g. ! @ # $ % ^
                                &amp; * _ - + = ?)
                            </Requirement>
                        </RequirementsList>
                    )}
                    {errors.password && (
                        <AuthFieldError>{errors.password}</AuthFieldError>
                    )}
                </AuthFormGroup>

                <AuthFormGroup>
                    <FormLabel>Confirm Password</FormLabel>
                    <AuthPasswordWrapper>
                        <AuthInput
                            type={showConfirmPassword ? 'text' : 'password'}
                            placeholder="Re-enter password"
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
                                showConfirmPassword ? 'Hide password' : 'Show password'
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
                    {processing ? 'Resetting...' : 'Reset Password'}
                </SubmitButton>
            </AuthForm>

            <AuthBottomText>
                Remember your password? <Link href="/login">Back to Login</Link>
            </AuthBottomText>
        </HerbascanAuthLayout>
    );
}
