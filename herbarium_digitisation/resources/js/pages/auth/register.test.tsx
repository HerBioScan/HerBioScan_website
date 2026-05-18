import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Register from './register'; // Adjust path as needed
import { useForm } from '@inertiajs/react';

// Mock useForm again locally if you want to inspect call arguments
vi.mock('@inertiajs/react', async () => {
    const actual = await vi.importActual('@inertiajs/react');
    return {
        ...actual,
        useForm: vi.fn(),
        Link: ({ children, href }: any) => <a href={href}>{children}</a>,
    };
});

describe('Register Page', () => {
    const mockPost = vi.fn();
    const mockSetData = vi.fn();

    // Reset mocks before each test
    beforeEach(() => {
        (useForm as any).mockReturnValue({
            data: { name: '', email: '', password: '', password_confirmation: '' },
            setData: mockSetData,
            post: mockPost,
            processing: false,
            errors: {},
        });
    });

    it('renders the registration form correctly', () => {
        render(<Register />);
        
        expect(screen.getByText(/Create Account/i)).toBeInTheDocument();
        expect(screen.getByPlaceholderText(/Full Name/i)).toBeInTheDocument();
        expect(screen.getByPlaceholderText(/Email Address/i)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Register Now/i })).toBeInTheDocument();
    });

    it('calls setData when user types in the input fields', () => {
        render(<Register />);
        
        const nameInput = screen.getByPlaceholderText(/Full Name/i);
        fireEvent.change(nameInput, { target: { value: 'John Doe' } });
        
        expect(mockSetData).toHaveBeenCalledWith('name', 'John Doe');
    });

    it('submits the form data to the correct route', () => {
        render(<Register />);
        
        // Find the form instead of the button
        const form = screen.getByRole('form'); // You'll need to add aria-label="form" to your styled Form component for this to work
        // OR find the button and fire the submit event on it
        const submitButton = screen.getByRole('button', { name: /Register Now/i });
        
        fireEvent.submit(submitButton); // Use fireEvent.submit instead of fireEvent.click

        expect(mockPost).toHaveBeenCalledWith('/register');
    });

    it('shows error messages if they exist in Inertia props', () => {
        // Force useForm to return an error
        (useForm as any).mockReturnValue({
            data: {},
            setData: vi.fn(),
            post: vi.fn(),
            processing: false,
            errors: { email: 'The email is already taken.' },
        });

        render(<Register />);
        expect(screen.getByText('The email is already taken.')).toBeInTheDocument();
    });

    it('disables the submit button when processing', () => {
        (useForm as any).mockReturnValue({
            data: {},
            setData: vi.fn(),
            post: vi.fn(),
            processing: true,
            errors: {},
        });

        render(<Register />);
        const button = screen.getByRole('button');
        expect(button).toBeDisabled();
        expect(screen.getByText(/Registering.../i)).toBeInTheDocument();
    });
});