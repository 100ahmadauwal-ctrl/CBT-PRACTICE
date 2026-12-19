const v = (name) => `rgb(var(${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: v('--brand'), hover: v('--brand-hover'), soft: v('--brand-soft'), text: v('--brand-text') },
        page: v('--page'),
        surface: v('--surface'),
        subtle: v('--subtle'),
        line: { DEFAULT: v('--line'), strong: v('--line-strong') },
        ink: { DEFAULT: v('--ink'), muted: v('--muted') },
        success: { DEFAULT: v('--success'), soft: v('--success-soft') },
        danger: { DEFAULT: v('--danger'), soft: v('--danger-soft') },
        warning: { DEFAULT: v('--warning'), soft: v('--warning-soft') },
        info: { DEFAULT: v('--info'), soft: v('--info-soft') },
      },
      fontFamily: {
        sans: ['"Source Sans 3"', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Arial', 'sans-serif'],
      },
      borderRadius: { DEFAULT: '4px', md: '6px' },
      fontSize: { base: ['1rem', '1.6'] },
      maxWidth: { content: '76rem' },
    },
  },
  plugins: [],
};
