import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { useAuth } from '../store/auth';
import { RequireAuth, GuestOnly } from '../routes/guards';

vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, api: { post: vi.fn(), get: vi.fn() } };
});

// eslint-disable-next-line import/first
import { api } from '../lib/api';
// eslint-disable-next-line import/first
import Login from '../pages/auth/Login';

const student = { _id: 's1', name: 'Aisha Bello', role: 'student', regNumber: 'CBT/2026/001', mustChangePassword: false };

function renderAt(path, user) {
  useAuth.setState({ user, status: user ? 'authenticated' : 'anonymous', notice: null });
  return render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route element={<GuestOnly />}>
          <Route path="/login" element={<Login />} />
        </Route>
        <Route element={<RequireAuth allowPasswordChange />}>
          <Route path="/change-password" element={<p>Change password page</p>} />
        </Route>
        <Route element={<RequireAuth roles={['student']} />}>
          <Route path="/student" element={<p>Student home</p>} />
        </Route>
        <Route element={<RequireAuth roles={['admin']} />}>
          <Route path="/admin" element={<p>Admin home</p>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.mocked(api.post).mockReset();
});

describe('route guards', () => {
  it('sends visitors who are not logged in to the login page', () => {
    renderAt('/student', null);
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument();
  });

  it('keeps students out of admin pages', () => {
    renderAt('/admin', student);
    expect(screen.getByText('Student home')).toBeInTheDocument();
    expect(screen.queryByText('Admin home')).not.toBeInTheDocument();
  });

  it('forces a password change before anything else', () => {
    renderAt('/student', { ...student, mustChangePassword: true });
    expect(screen.getByText('Change password page')).toBeInTheDocument();
  });

  it('sends a logged-in user away from the login page', () => {
    renderAt('/login', student);
    expect(screen.getByText('Student home')).toBeInTheDocument();
  });
});

describe('<Login />', () => {
  it('shows plain-English errors and does not call the server when fields are empty', async () => {
    const user = userEvent.setup();
    renderAt('/login', null);
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(screen.getByText('Enter your registration number or username.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('labels the password field so it can be found by name', () => {
    renderAt('/login', null);
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
  });

  it('logs in and goes to the right home page', async () => {
    const user = userEvent.setup();
    vi.mocked(api.post).mockResolvedValue({ data: { user: student } });
    renderAt('/login', null);
    await user.type(screen.getByLabelText(/Registration number or username/), 'hmc/2026/001');
    await user.type(screen.getByLabelText('Password'), 'Student@123');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(api.post).toHaveBeenCalledWith('/auth/login', { identifier: 'hmc/2026/001', password: 'Student@123' });
    expect(await screen.findByText('Student home')).toBeInTheDocument();
  });

  it('shows the server message when the password is wrong', async () => {
    const user = userEvent.setup();
    vi.mocked(api.post).mockRejectedValue({
      response: { status: 401, data: { message: 'The registration number or password is not correct. Check and try again.' } },
    });
    renderAt('/login', null);
    await user.type(screen.getByLabelText(/Registration number or username/), 'CBT/2026/001');
    await user.type(screen.getByLabelText('Password'), 'wrong-pass1');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText(/password is not correct/)).toBeInTheDocument();
  });
});
