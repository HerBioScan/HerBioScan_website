// register.tsx
import React, { FormEvent, ChangeEvent } from "react";
import { useForm, Link } from "@inertiajs/react";
import styled, { createGlobalStyle } from "styled-components";

const GlobalStyle = createGlobalStyle`
  body {
    margin: 0;
    font-family: 'Segoe UI', Tahoma, sans-serif;s
    background: #eef1eb;
    
    /* Background Image setup stays the same */
    background-image: 
      linear-gradient(rgba(0,0,0,0.25), rgba(0,0,0,0.25)),
      url("/auth_img/fresh.webp");
    background-size: cover;
    background-position: center;
    background-repeat: no-repeat;
    background-attachment: fixed;
  }

  * {
    box-sizing: border-box;
  }
`;

const PageWrapper = styled.div`
  min-height: 100vh;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 2rem;

  /* --- BLUR EFFECT APPLIED HERE --- */
  backdrop-filter: blur(8px); 
  -webkit-backdrop-filter: blur(8px); /* Safari support */
  
  /* Optional: slightly darkens the background under the blur for higher contrast */
  background-color: rgba(0, 0, 0, 0.1); 
`;

const AuthCard = styled.div`
  width: 100%;
  max-width: 1100px;
  
  /* Use min-height instead of fixed height so the registration form fits */
  min-height: 720px; 
  
  background: #f5f6f2;
  border-radius: 24px;
  overflow: hidden;
  display: flex;
  box-shadow: 0 20px 40px rgba(0,0,0,0.08);

  @media (max-width: 900px) {
    flex-direction: column;
    min-height: auto; /* Lets it stack cleanly on mobile devices */
  }
`;


const InfoPanelContainer = styled.div`
  flex: 1;
  background:  ${props => props.theme.secondaryGreen};
  color: white;
  position: relative;
  padding: 4rem 3rem;
  display: flex;
  flex-direction: column;
  justify-content: center;

  @media (max-width: 900px) {
    padding: 2.5rem;
  }
`;

const FormPanelContainer = styled.div`
  flex: 1;
  padding: 4rem;
  display: flex;
  justify-content: center;
  flex-direction: column;
  background: #f5f6f2;

  @media (max-width: 900px) {
    padding: 2.5rem;
  }
`;

const DotPattern = styled.div`
  position: absolute;
  top: 90px;
  right: 60px;
  display: grid;
  grid-template-columns: repeat(6, 10px);
  gap: 10px;

  span {
    width: 6px;
    height: 6px;
    background: rgba(255,255,255,0.7);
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
    width: 100%;       /* Forces image to span full width */
    height: 100%;      /* Forces image to span full height */
    object-fit: cover; /* Crops the image to fill the circle without distorting */
  }
`;

const WebsiteTitle = styled.h1`
  font-size: 2.2rem;
  margin-bottom: 0.5rem;
`;

const WebsiteDescription = styled.p`
  max-width: 400px;
  color: rgba(255,255,255,0.85);
  line-height: 1.7;
`;

const Logo = styled.div`
  font-size: 1.5rem;
  font-weight: 700;
  color: ${props => props.theme.secondaryGreen};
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

const SubmitButton = styled.button`
  margin-top: 1rem;
  padding: 1rem;
  border: none;
  border-radius: 10px;
  background: ${props => props.theme.secondaryGreen};
  color: white;
  font-weight: 700;
  font-size: 1rem;
  cursor: pointer;

  &:hover {
    background: ${props => props.theme.text};
  }
`;

const BottomText = styled.p`
  text-align: center;
  margin-top: 2rem;
  color: #777;

  a {
    color: ${props => props.theme.secondaryGreen};
    font-weight: 700;
    text-decoration: none;
  }
`;

export default function Register() {
  const { data, setData, post, processing, errors } = useForm({
    name: "",
    email: "",
    password: "",
    password_confirmation: "",
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    post("/register");
  };

  return (
    <>
      <GlobalStyle />

      <PageWrapper>
        <AuthCard>

          {/* LEFT SIDE REGISTER FORM */}
          <FormPanelContainer>

            <Logo>🌿  HerbaScan</Logo>

            <FormTitle>Create Account</FormTitle>

            <FormSubtitle>
              Join our herbarium and plant research platform
            </FormSubtitle>

            <Form onSubmit={submit}>

              <FormGroup>
                <Label>Full Name</Label>

                <Input
                  type="text"
                  placeholder="John Doe"
                  value={data.name}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setData("name", e.target.value)
                  }
                />
              </FormGroup>

              <FormGroup>
                <Label>Email Address</Label>

                <Input
                  type="email"
                  placeholder="john@example.com"
                  value={data.email}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setData("email", e.target.value)
                  }
                />
              </FormGroup>

              <FormGroup>
                <Label>Password</Label>

                <Input
                  type="password"
                  placeholder="••••••••"
                  value={data.password}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setData("password", e.target.value)
                  }
                />
              </FormGroup>

              <FormGroup>
                <Label>Confirm Password</Label>

                <Input
                  type="password"
                  placeholder="••••••••"
                  value={data.password_confirmation}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setData("password_confirmation", e.target.value)
                  }
                />
              </FormGroup>

              <SubmitButton type="submit">
                {processing ? "Creating..." : "Create Account"}
              </SubmitButton>

            </Form>

            <BottomText>
              Already have an account?{" "}
              <Link href="/login">Login</Link>
            </BottomText>

          </FormPanelContainer>

          {/* RIGHT SIDE WEBSITE DETAIL */}
          <InfoPanelContainer>

            <DotPattern>
              {Array.from({ length: 24 }).map((_, i) => (
                <span key={i}></span>
              ))}
            </DotPattern>

            <WebsiteTitle>HerbaScan</WebsiteTitle>

            <WebsiteDescription>
              Digitise herbarium sheets, identify plant species,
              manage collections and support specimen-based research
              in one unified platform.
            </WebsiteDescription>

            <Circle>
              <img
                src="/auth_img/fresh.jpg"
                alt="Plant"
              />
            </Circle>

          </InfoPanelContainer>

        </AuthCard>
      </PageWrapper>
    </>
  );
}