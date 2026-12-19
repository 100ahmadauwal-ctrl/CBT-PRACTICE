import { create } from 'zustand';

/** The signed-in user. `status` is "loading" until the first /auth/me answer arrives. */
export const useAuth = create((set) => ({
  user: null,
  status: 'loading',
  notice: null,
  setUser: (user) => set({ user, status: user ? 'authenticated' : 'anonymous' }),
  clear: (notice = null) => set({ user: null, status: 'anonymous', notice }),
  clearNotice: () => set({ notice: null }),
}));

export const homePathFor = (user) => {
  if (!user) return '/login';
  if (user.mustChangePassword) return '/change-password';
  return { admin: '/admin', staff: '/staff', student: '/student' }[user.role] || '/login';
};
