// login.tsx
import React, { FormEvent, ChangeEvent } from 'react';
import { useForm, Link } from '@inertiajs/react';
import styled, { createGlobalStyle } from 'styled-components';

const GlobalStyle = createGlobalStyle`
  body {
    margin: 0;
    font-family: 'Segoe UI', Tahoma, sans-serif;
    background: #eef1eb;
  }

  * {
    box-sizing: border-box;
  }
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
    background: #f5f6f2;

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

const FormTitle = styled.h2`
    font-size: 2.5rem;
    margin-bottom: 0.5rem;
    color: #222;
`;

const FormSubtitle = styled.p`
    color: #888;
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
    color: #888;
    font-weight: 600;
`;

const Input = styled.input`
    padding: 1rem 1.1rem;
    border: none;
    border-radius: 10px;
    background: white;
    font-size: 0.95rem;

    &:focus {
        outline: 2px solid rgba(103, 152, 77, 0.25);
    }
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
        transform: translateY(-3px);
    }
`;

const BottomText = styled.p`
    text-align: center;
    margin-top: 2rem;
    color: #777;

    a {
        color: ${(props) => props.theme.secondaryGreen};
        font-weight: 700;
        text-decoration: underline;
    }
`;

export default function Login() {
    const { data, setData, post, errors } = useForm({
        email: '',
        password: '',
    });

    const submit = (e: FormEvent) => {
        e.preventDefault();
        post('/login');
    };

    return (
        <>
            <GlobalStyle />

            <PageWrapper>
                {/* LEFT SIDE WEBSITE DETAIL */}
                <InfoPanelContainer>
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

                        <Form onSubmit={submit}>
                            <FormGroup>
                                <Label>Email Address</Label>

                                <Input
                                    type="email"
                                    placeholder="john@example.com"
                                    value={data.email}
                                    onChange={(
                                        e: ChangeEvent<HTMLInputElement>,
                                    ) => setData('email', e.target.value)}
                                />

                                {errors.email && (
                                    <span
                                        style={{
                                            color: 'red',
                                            fontSize: '0.8rem',
                                        }}
                                    >
                                        {errors.email}
                                    </span>
                                )}
                            </FormGroup>

                            <FormGroup>
                                <Label>Password</Label>

                                <Input
                                    type="password"
                                    placeholder="Enter password"
                                    value={data.password}
                                    onChange={(
                                        e: ChangeEvent<HTMLInputElement>,
                                    ) => setData('password', e.target.value)}
                                />

                                {errors.password && (
                                    <span
                                        style={{
                                            color: 'red',
                                            fontSize: '0.8rem',
                                        }}
                                    >
                                        {errors.password}
                                    </span>
                                )}
                            </FormGroup>

                            <ForgotPassword>
                                <a href="#">Forgot Password?</a>
                            </ForgotPassword>

                            <SubmitButton type="submit">Login</SubmitButton>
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
