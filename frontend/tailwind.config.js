/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        /* ── Elevated Cyber-Glass palette (TB-0, spec §2) ── */
        void: 'rgb(var(--void) / <alpha-value>)',
        glass: 'rgb(var(--glass-rgb) / <alpha-value>)',
        border: 'rgb(var(--border) / <alpha-value>)',
        signal: 'rgb(var(--signal) / <alpha-value>)',
        scan: 'rgb(var(--scan) / <alpha-value>)',
        alert: 'rgb(var(--alert) / <alpha-value>)',
        amber: 'rgb(var(--amber) / <alpha-value>)',
        text: {
          DEFAULT: 'rgb(var(--text) / <alpha-value>)',
          muted: 'rgb(var(--text-muted) / <alpha-value>)',
        },
        dark: {
          bg: 'rgb(var(--bg-primary) / <alpha-value>)',
          surface: 'rgb(var(--bg-card) / <alpha-value>)',
          border: 'rgb(var(--border) / <alpha-value>)',
          hover: 'rgb(var(--bg-card-hover) / <alpha-value>)',
          text: {
            primary: 'rgb(var(--text-primary) / <alpha-value>)',
            secondary: 'rgb(var(--text-secondary) / <alpha-value>)',
            muted: 'rgb(var(--text-muted) / <alpha-value>)',
          },
          accent: {
            blue: 'rgb(var(--accent-alt) / <alpha-value>)',
            green: 'rgb(var(--accent) / <alpha-value>)',
            red: 'rgb(var(--danger) / <alpha-value>)',
            yellow: 'rgb(var(--warning) / <alpha-value>)',
            purple: 'rgb(var(--purple) / <alpha-value>)',
          },
        },
      },
      fontFamily: {
        display: [
          'Chakra Petch',
          'JetBrains Mono',
          'system-ui',
          'sans-serif',
        ],
        sans: [
          'Inter',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Roboto',
          'sans-serif',
        ],
        mono: [
          'JetBrains Mono',
          'Fira Code',
          'Consolas',
          'Monaco',
          'Courier New',
          'monospace',
        ],
      },
      borderRadius: {
        panel: '16px',
        input: '12px',
        pill: '999px',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'spin-slow': 'spin 2s linear infinite',
        'grid-pulse': 'gridScroll 8s linear infinite',
        /* ── Signature motion (spec §3) — disabled via prefers-reduced-motion ── */
        radar: 'radar 8s linear infinite',
        ignite: 'ignite 600ms cubic-bezier(.2,.8,.2,1)',
        shimmer: 'shimmer 1.6s linear infinite',
        'panel-in': 'panel-in 400ms cubic-bezier(.2,.8,.2,1)',
      },
      keyframes: {
        gridScroll: {
          from: { backgroundPosition: '0 0, 0 0' },
          to: { backgroundPosition: '0 60px, 60px 0' },
        },
        radar: {
          from: { transform: 'rotate(0deg)' },
          to: { transform: 'rotate(360deg)' },
        },
        ignite: {
          '0%': {
            transform: 'scale(1)',
            boxShadow: '0 0 0 0 rgb(var(--scan) / 0.55)',
          },
          '50%': {
            transform: 'scale(1.18)',
            boxShadow: '0 0 14px 4px rgb(var(--scan) / 0.45)',
          },
          '100%': {
            transform: 'scale(1)',
            boxShadow: '0 0 0 0 rgb(var(--scan) / 0)',
          },
        },
        shimmer: {
          from: { backgroundPosition: '-150% 0' },
          to: { backgroundPosition: '150% 0' },
        },
        'panel-in': {
          from: { opacity: '0', transform: 'translateY(16px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
    },
  },
  plugins: [],
};
