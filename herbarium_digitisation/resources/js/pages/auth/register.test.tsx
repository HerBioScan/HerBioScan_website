import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Register from './register';
import { useForm } from '@inertiajs/react';
import { I18nProvider } from '@/lib/i18n';

const renderPage = () =>
    render(
        <I18nProvider>
            <Register />
        </I18nProvider>,
    );

// The language switcher reads Inertia page props, which aren't available here.
vi.mock('@/components/language-switcher', () => ({
    LanguageSwitcher: () => null,
}));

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

    beforeEach(() => {
        mockPost.mockReset();
        mockSetData.mockReset();
        (useForm as any).mockReturnValue({
            data: { email: '' },
            setData: mockSetData,
            post: mockPost,
            processing: false,
            errors: {},
        });
    });

    it('renders an email-only access request form', () => {
        renderPage();

        expect(screen.getByPlaceholderText('john@example.com')).toBeInTheDocument();
        expect(screen.queryByPlaceholderText('John Doe')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Request Access/i })).toBeInTheDocument();
    });

    it('calls setData when the user types an email', () => {
        renderPage();

        fireEvent.change(screen.getByPlaceholderText('john@example.com'), {
            target: { value: 'jane@example.com' },
        });

        expect(mockSetData).toHaveBeenCalledWith('email', 'jane@example.com');
    });

    it('submits the request to /register', () => {
        renderPage();

        fireEvent.submit(screen.getByRole('form'));

        expect(mockPost).toHaveBeenCalledWith('/register', expect.objectContaining({ onSuccess: expect.any(Function) }));
    });

    it('shows the "request sent" panel after a successful submit', () => {
        mockPost.mockImplementation((_url: string, options: { onSuccess: () => void }) => options.onSuccess());
        renderPage();

        fireEvent.submit(screen.getByRole('form'));

        expect(screen.getByText(/Request sent/i)).toBeInTheDocument();
        expect(screen.queryByRole('form')).not.toBeInTheDocument();
    });

    it('shows error messages returned by the server', () => {
        (useForm as any).mockReturnValue({
            data: { email: '' },
            setData: vi.fn(),
            post: vi.fn(),
            processing: false,
            errors: { email: 'This email is already registered or has a pending request.' },
        });

        renderPage();
        expect(screen.getByText('This email is already registered or has a pending request.')).toBeInTheDocument();
    });

    it('disables the submit button while sending', () => {
        (useForm as any).mockReturnValue({
            data: { email: '' },
            setData: vi.fn(),
            post: vi.fn(),
            processing: true,
            errors: {},
        });

        renderPage();
        const button = screen.getByRole('button', { name: /Sending/i });
        expect(button).toBeDisabled();
    });
});
