import React, { FormEvent, ChangeEvent } from "react";
import { useForm, Link } from "@inertiajs/react";
import styled, { createGlobalStyle } from "styled-components";

const GlobalStyle = createGlobalStyle`
  body { 
    margin: 0; 
    background-color: #f7f7f7; 
    font-family: 'Segoe UI', Tahoma, sans-serif; 
  }
`;

const AuthContainer = styled.div`
  display: flex; 
  align-items: center; 
  justify-content: center; 
  min-height: 100vh;
  padding: 1.5rem;
`;

const RegisterCard = styled.div`
  max-width: 480px; 
  width: 100%; 
  background: white; 
  border-radius: 1.5rem;
  padding: 3rem 2rem; 
  box-shadow: 0 10px 25px rgba(0, 0, 0, 0.03); 
  border: 1px solid #eee;
`;

const Header = styled.div`
  text-align: center; 
  margin-bottom: 2rem;
  h1 { 
    color: #4a6741; 
    font-size: 1.75rem; 
    font-weight: 700; 
    margin: 0 0 0.5rem 0; 
  }
  p { 
    color: #888; 
    font-size: 0.85rem; 
    line-height: 1.4; 
    margin: 0; 
  }
`;

const Form = styled.form` 
  display: flex; 
  flex-direction: column; 
  gap: 1.25rem; 
`;

const FormGroup = styled.div` 
  display: flex; 
  flex-direction: column; 
  gap: 0.4rem; 
`;

const Label = styled.label` 
  font-size: 0.65rem; 
  font-weight: 800; 
  color: #a0aab4; 
  text-transform: uppercase; 
  letter-spacing: 0.05em; 
`;

const Input = styled.input`
  width: 100%; 
  padding: 0.9rem 1.1rem; 
  background: #f9f9f9; 
  border: none; 
  border-radius: 0.75rem;
  font-size: 0.9rem; 
  color: #333; 
  box-sizing: border-box;
  &::placeholder { 
    color: #ccc;
  }
  &:focus { 
    outline: 2px solid #4a67411a; 
    background: #f5f5f5; 
  }
`;

const SubmitButton = styled.button`
  width: 100%; 
  padding: 1rem; 
  background: #556b43; 
  color: white; 
  font-weight: 700; 
  border: none; 
  border-radius: 0.75rem; 
  cursor: pointer; 
  margin-top: 0.5rem;
  box-shadow: 0 4px 10px rgba(85, 107, 67, 0.2); 
  transition: all 0.2s;
  &:hover { 
    background: #445635; 
  }
`;

const SwitchText = styled.p`
  text-align: center; 
  margin-top: 2rem; 
  color: #777; 
  font-size: 0.8rem;
  a { 
    color: #4a6741; 
    font-weight: 700; 
    text-decoration: none; 
    &:hover { 
      text-decoration: underline; 
    } 
  }
`;

export default function Register() {
  const { data, setData, post, processing, errors } = useForm({
        name: '',
        email: '',
        password: '',
        password_confirmation: '',
    });
    const submit = (e: FormEvent) => {
        e.preventDefault();
        post('/register');
    };
  return (
    <>
      <GlobalStyle/>
      <AuthContainer>
        <RegisterCard>
          <Header>
            <h1>Create Account</h1>
            <p>Join our community of specimen research</p>
          </Header>

          <Form onSubmit={submit} aria-label="registration-form">
            <FormGroup>
              <Label>Name</Label>
              <Input 
                  type="text" 
                  placeholder="Full Name" 
                  value={data.name}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setData('name', e.target.value)}
                  required 
              />
              {errors.name && <span style={{color: '#e74c3c', fontSize: '0.7rem'}}>{errors.name}</span>}
            </FormGroup>

            <FormGroup>
              <Label>Email Address</Label>
              <Input 
                  type="email" 
                  placeholder="Email Address" 
                  value={data.email}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setData('email', e.target.value)}
                  required 
              />
              {errors.email && <span style={{color: '#e74c3c', fontSize: '0.7rem'}}>{errors.email}</span>}
            </FormGroup>

            <FormGroup>
              <Label>Password</Label>
              <Input 
                  type="password" 
                  placeholder="Password" 
                  value={data.password}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setData('password', e.target.value)}
                  required 
              />
              {errors.password && <span style={{color: '#e74c3c', fontSize: '0.7rem'}}>{errors.password}</span>}
            </FormGroup>

            <FormGroup>
              <Label>Confirm Password</Label>
              <Input 
                  type="password" 
                  placeholder="Re-type Password" 
                  value={data.password_confirmation}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setData('password_confirmation', e.target.value)}
                  required 
              />
            </FormGroup>

            <SubmitButton type="submit" disabled={processing}>
                {processing ? "Registering..." : "Register Now"}
            </SubmitButton>
          </Form>

          <SwitchText>
            Already have account? <Link href="/login">Log In Here</Link>
          </SwitchText>
        </RegisterCard>
      </AuthContainer>
    </>
  );
}