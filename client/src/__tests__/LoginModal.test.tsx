import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LoginModal } from '../components/LoginModal';
import * as api from '../api';

vi.mock('../api', () => ({
  loginUser: vi.fn(),
  registerUser: vi.fn(),
}));

describe('LoginModal GA4 events', () => {
  const auth = { token: 'token', user: { id: 'user-1', username: 'reader' } };

  beforeEach(() => {
    vi.clearAllMocks();
    window.gtag = vi.fn();
    (api.loginUser as Mock).mockResolvedValue(auth);
    (api.registerUser as Mock).mockResolvedValue(auth);
  });

  afterEach(() => {
    delete window.gtag;
  });

  const fillIn = async (user: ReturnType<typeof userEvent.setup>) => {
    // The modal focuses Username shortly after opening; wait so it can't steal focus mid-typing
    await waitFor(() => expect(screen.getByLabelText('Username')).toHaveFocus());
    await user.type(screen.getByLabelText('Username'), 'reader');
    await user.type(screen.getByLabelText('Password'), 'secret123');
  };

  it('reports a log-in', async () => {
    const user = userEvent.setup();
    const onAuthSuccess = vi.fn();
    render(<LoginModal isOpen onClose={vi.fn()} onAuthSuccess={onAuthSuccess} />);

    await fillIn(user);
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    await waitFor(() => expect(onAuthSuccess).toHaveBeenCalledWith('token', 'reader'));
    expect(window.gtag).toHaveBeenCalledWith('event', 'login', { method: 'password' });
  });

  it('reports a sign-up', async () => {
    const user = userEvent.setup();
    const onAuthSuccess = vi.fn();
    render(<LoginModal isOpen onClose={vi.fn()} onAuthSuccess={onAuthSuccess} />);

    await user.click(screen.getByRole('button', { name: 'Need an account? Register' }));
    await fillIn(user);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => expect(onAuthSuccess).toHaveBeenCalledWith('token', 'reader'));
    expect(window.gtag).toHaveBeenCalledWith('event', 'sign_up', { method: 'password' });
  });

  it('reports nothing when log-in fails', async () => {
    const user = userEvent.setup();
    (api.loginUser as Mock).mockRejectedValue(new Error('Invalid credentials'));
    render(<LoginModal isOpen onClose={vi.fn()} onAuthSuccess={vi.fn()} />);

    await fillIn(user);
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    await waitFor(() => expect(screen.getByText('Invalid credentials')).toBeInTheDocument());
    expect(window.gtag).not.toHaveBeenCalled();
  });
});
