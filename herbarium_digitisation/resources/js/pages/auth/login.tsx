// login.tsx
import React, { FormEvent, ChangeEvent, useState } from 'react';
import { useForm, Link, usePage } from '@inertiajs/react';
import styled, { createGlobalStyle } from 'styled-components';
import { Eye, EyeOff } from 'lucide-react';
import { suggestedDomain } from '@/lib/emailUtils';

const GlobalStyle = createGlobalStyle`
  body {
    margin: 0;
    font-family: 'Segoe UI', Tahoma, sans-serif;
  }
  * { box-sizing: border-box; }
`;

const PageWrapper = styled.div`
    min-height: 100vh;
    display: flex;
`;

const InfoPanelContainer = styled.div`
    flex: 2;
    min-height: 100vh;
    background: ${(props) => props.theme.secondaryGreen};
    color: white;
    position: relative;
    padding: 4rem 3rem;
    display: flex;
    flex-direction: column;
    justify-content: center;

    @media (max-width: 900px) {
        display: none;
    }
`;

const FormPanelContainer = styled.div`
    flex: 3;
    min-height: 100vh;
    padding: 4rem;
    display: flex;
    justify-content: center;
    align-items: center;
    flex-direction: column;
    background: ${(props) => props.theme.background};

    @media (max-width: 900px) {
        padding: 2.5rem;
    }
`;

const FormInner = styled.div`
    width: 100%;
    max-width: 480px;
`;

const DotPattern = styled.div`
    position: absolute;
    top: 30px;
    left: 60px;
    display: grid;
    grid-template-columns: repeat(6, 10px);
    gap: 10px;

    span {
        width: 6px;
        height: 6px;
        background: rgba(255, 255, 255, 0.7);
        border-radius: 50%;
    }
`;

const Circle = styled.div`
    width: 360px;
    height: 360px;
    border-radius: 50%;
    background: #f3f3f3;
    margin-top: 3rem;
    align-self: center;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;

    img {
        width: 100%;
        object-fit: contain;
    }

    @media (max-width: 900px) {
        width: 250px;
        height: 250px;
    }
`;

const WebsiteTitle = styled.h1`
    font-size: 2.2rem;
    margin-bottom: 0.5rem;
`;

const WebsiteDescription = styled.p`
    max-width: 400px;
    color: rgba(255, 255, 255, 0.85);
    line-height: 1.7;
`;

const Logo = styled.div`
    font-size: 1.5rem;
    font-weight: 700;
    color: ${(props) => props.theme.secondaryGreen};
    margin-bottom: 2rem;
`;

const LeftPanelLogos = styled.div`
    position: absolute;
    top: 2rem;
    right: 2.5rem;
    display: flex;
    align-items: center;
    gap: 1.5rem;

    img {
        height: 55px;
        object-fit: contain;
    }
`;

const FormTitle = styled.h2`
    font-size: 2.5rem;
    margin-bottom: 0.5rem;
    color: ${(props) => props.theme.text};
`;

const FormSubtitle = styled.p`
    color: ${(props) => props.theme.mutedText};
    margin-bottom: 2rem;
`;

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

const Label = styled.label`
    font-size: 0.85rem;
    color: ${(props) => props.theme.mutedText};
    font-weight: 600;
`;

const Input = styled.input<{ $hasError?: boolean }>`
    padding: 1rem 1.1rem;
    border: 1.5px solid
        ${(props) => (props.$hasError ? '#dc3545' : 'transparent')};
    border-radius: 10px;
    background: ${(props) => props.theme.cardBg};
    color: ${(props) => props.theme.text};
    font-size: 0.95rem;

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
    font-size: 0.8rem;
`;

const PasswordWrapper = styled.div`
    position: relative;
    display: flex;
    align-items: center;
`;

const ToggleButton = styled.button`
    position: absolute;
    right: 1rem;
    background: none;
    border: none;
    cursor: pointer;
    padding: 0;
    color: ${(props) => props.theme.mutedText};
    display: flex;
    align-items: center;
`;

const ForgotPassword = styled.div`
    text-align: right;

    a {
        text-decoration: none;
        color: ${(props) => props.theme.secondaryGreen};
        font-size: 0.9rem;
        font-weight: 600;
    }
`;

const SubmitButton = styled.button`
    margin-top: 1rem;
    padding: 1rem;
    border: none;
    border-radius: 10px;
    background: ${(props) => props.theme.secondaryGreen};
    color: white;
    font-weight: 700;
    font-size: 1rem;
    cursor: pointer;
    transition: 0.2s;

    &:hover {
        background: ${(props) => props.theme.accent};
    }

    &:disabled {
        opacity: 0.6;
        cursor: not-allowed;
        transform: none;
    }
`;

const BottomText = styled.p`
    text-align: center;
    margin-top: 2rem;
    color: ${(props) => props.theme.mutedText};

    a {
        color: ${(props) => props.theme.secondaryGreen};
        font-weight: 700;
        text-decoration: underline;
    }
`;

const SuccessBanner = styled.div`
    background: #d1e7dd;
    border: 1px solid #a3cfbb;
    border-radius: 8px;
    padding: 0.75rem 1rem;
    margin-bottom: 0.5rem;
    font-size: 0.9rem;
    color: #0a3622;
`;

const WarningBanner = styled.div`
    background: #fff3cd;
    border: 1px solid #ffc107;
    border-radius: 8px;
    padding: 0.75rem 1rem;
    margin-bottom: 0.5rem;
    font-size: 0.9rem;
    color: #856404;
`;

export default function Login() {
    const { data, setData, post, processing, errors } = useForm({
        email: '',
        password: '',
    });

    const [showPassword, setShowPassword] = useState(false);
    const [emailError, setEmailError] = useState<string | null>(null);
    const { flash } = usePage<{ flash: { success?: string } }>().props;
    const sessionExpired =
        new URLSearchParams(window.location.search).get('expired') === '1';

    const validateEmailDomain = (email: string) => {
        const atIdx = email.lastIndexOf('@');
        if (atIdx < 1 || !email.slice(atIdx + 1).includes('.')) {
            setEmailError(null);
            return;
        }
        const domain = email.slice(atIdx + 1);
        const suggestion = suggestedDomain(domain);
        setEmailError(suggestion ? `Did you mean @${suggestion}?` : null);
    };

    const submit = (e: FormEvent) => {
        e.preventDefault();
        if (emailError) return;
        post('/login');
    };

    return (
        <>
            <GlobalStyle />

            <PageWrapper>
                {/* LEFT SIDE PANEL */}
                <InfoPanelContainer>
                    <LeftPanelLogos>
                        <img src="/Swinburne1.png" alt="HerbaScan logo" />
                        <img src="/NeuonAi1.png" alt="Neuon AI logo" />
                    </LeftPanelLogos>
                    <DotPattern>
                        {Array.from({ length: 24 }).map((_, i) => (
                            <span key={i}></span>
                        ))}
                    </DotPattern>

                    <WebsiteTitle>Welcome to HerbaScan</WebsiteTitle>

                    <WebsiteDescription>
                        One stop platform for herbarium sheet digitisation,
                        plant species identification and specimen research.
                    </WebsiteDescription>

                    <Circle>
                        <img src="/auth_img/herbarium.avif" alt="Plant" />
                    </Circle>
                </InfoPanelContainer>

                {/* RIGHT SIDE LOGIN FORM */}
                <FormPanelContainer>
                    <FormInner>
                        <Logo>🌿 HerbaScan</Logo>

                        <FormTitle>Login to your account</FormTitle>

                        <FormSubtitle>
                            Enter your credentials to continue
                        </FormSubtitle>

                        {flash?.success && (
                            <SuccessBanner>{flash.success}</SuccessBanner>
                        )}
                        {sessionExpired && (
                            <WarningBanner>
                                Your session has expired. Please sign in again.
                            </WarningBanner>
                        )}

                        <Form onSubmit={submit}>
                            <FormGroup>
                                <Label>Email Address</Label>
                                <Input
                                    type="email"
                                    placeholder="john@example.com"
                                    maxLength={254}
                                    value={data.email}
                                    $hasError={!!errors.email || !!emailError}
                                    onChange={(
                                        e: ChangeEvent<HTMLInputElement>,
                                    ) => {
                                        setData('email', e.target.value);
                                        if (emailError)
                                            validateEmailDomain(e.target.value);
                                    }}
                                    onBlur={() =>
                                        validateEmailDomain(data.email)
                                    }
                                />
                                {(emailError || errors.email) && (
                                    <FieldError>
                                        {emailError ?? errors.email}
                                    </FieldError>
                                )}
                            </FormGroup>

                            <FormGroup>
                                <Label>Password</Label>
                                <PasswordWrapper>
                                    <Input
                                        type={
                                            showPassword ? 'text' : 'password'
                                        }
                                        placeholder="Enter password"
                                        maxLength={72}
                                        value={data.password}
                                        $hasError={!!errors.password}
                                        style={{
                                            flex: 1,
                                            paddingRight: '3rem',
                                        }}
                                        onChange={(
                                            e: ChangeEvent<HTMLInputElement>,
                                        ) =>
                                            setData('password', e.target.value)
                                        }
                                    />
                                    <ToggleButton
                                        type="button"
                                        onClick={() =>
                                            setShowPassword((v) => !v)
                                        }
                                        aria-label={
                                            showPassword
                                                ? 'Hide password'
                                                : 'Show password'
                                        }
                                    >
                                        {showPassword ? (
                                            <EyeOff size={18} />
                                        ) : (
                                            <Eye size={18} />
                                        )}
                                    </ToggleButton>
                                </PasswordWrapper>
                                {errors.password && (
                                    <FieldError>{errors.password}</FieldError>
                                )}
                            </FormGroup>

                            {/* <ForgotPassword>
                                <a href="#">Forgot Password?</a>
                            </ForgotPassword> */}

                            <SubmitButton type="submit" disabled={processing}>
                                {processing ? 'Signing in...' : 'Login'}
                            </SubmitButton>
                        </Form>

                        <BottomText>
                            Don't have an account?{' '}
                            <Link href="/register">Create Account</Link>
                        </BottomText>
                    </FormInner>
                </FormPanelContainer>
            </PageWrapper>
        </>
    );
}
