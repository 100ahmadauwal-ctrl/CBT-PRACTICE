import { create } from 'zustand';

const initialTheme = () => (document.documentElement.classList.contains('dark') ? 'dark' : 'light');

export const useTheme = create((set, get) => ({
  theme: typeof document !== 'undefined' ? initialTheme() : 'light',
  toggle: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    document.documentElement.classList.toggle('dark', next === 'dark');
    try {
      localStorage.setItem('cbt-theme', next);
    } catch (e) {
      /* private mode */
    }
    set({ theme: next });
  },
}));

let nextId = 1;

/** Toast messages. Use toast.success / toast.error / toast.info from anywhere. */
export const useToasts = create((set) => ({
  toasts: [],
  push: (t) => {
    const id = nextId++;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, ...t }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })), t.duration || 5000);
    return id;
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),
}));

export const toast = {
  success: (message) => useToasts.getState().push({ type: 'success', message }),
  error: (message) => useToasts.getState().push({ type: 'error', message, duration: 7000 }),
  info: (message) => useToasts.getState().push({ type: 'info', message }),
};
