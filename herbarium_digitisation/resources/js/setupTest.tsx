import '@testing-library/jest-dom/vitest';
import React from 'react'; // Add this import
import { vi } from 'vitest';

// We mock Inertia so the test doesn't try to actually contact a server
vi.mock('@inertiajs/react', () => ({
  useForm: () => ({
    data: { name: '', email: '', password: '', password_confirmation: '' },
    setData: vi.fn(),
    post: vi.fn(),
    processing: false,
    errors: {},
    reset: vi.fn(),
  }),
  // These tags are why you need the .tsx extension
  Link: ({ children, href, ...props }: any) => <a href={href} {...props}>{children}</a>,
  Head: ({ children }: any) => <>{children}</>,
  usePage: () => ({
    props: {
      auth: { user: null },
      errors: {},
    },
  }),
}));

// Mock matchMedia for UI components
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation(query => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(), 
    removeListener: vi.fn(), 
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});