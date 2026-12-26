/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './admin.html', './script.js', './js/**/*.js'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Manrope', 'Inter', 'system-ui', 'sans-serif'],
        display: ['Montserrat', 'Manrope', 'system-ui', 'sans-serif'],
      },
      colors: {
        background: 'rgb(var(--bg-rgb) / <alpha-value>)',
        foreground: 'rgb(var(--fg-rgb) / <alpha-value>)',
        card: 'rgb(var(--card-rgb) / <alpha-value>)',
        subtle: 'rgb(var(--subtle-rgb) / <alpha-value>)',
        ring: 'rgb(var(--ring-rgb) / <alpha-value>)',
        primary: {
          DEFAULT: 'rgb(var(--primary-rgb) / <alpha-value>)',
          foreground: 'rgb(var(--primary-fg-rgb) / <alpha-value>)',
          hover: 'rgb(var(--primary-hover-rgb) / <alpha-value>)',
        },
        secondary: {
          foreground: 'rgb(var(--secondary-fg-rgb) / <alpha-value>)',
        },
        muted: {
          DEFAULT: 'rgb(var(--muted-rgb) / <alpha-value>)',
          foreground: 'rgb(var(--muted-fg-rgb) / <alpha-value>)',
        },
        border: {
          DEFAULT: 'var(--border-color)',
          strong: 'var(--border-strong-color)',
        },
        accent: {
          DEFAULT: 'rgb(var(--accent-rgb) / <alpha-value>)',
          foreground: 'rgb(var(--accent-fg-rgb) / <alpha-value>)',
        },
        inverse: {
          DEFAULT: '#0c0b09',
          surface: '#161920',
          foreground: '#f8fafc',
          soft: '#cbd5e1',
          muted: '#94a3b8',
          border: 'rgba(148,163,184,0.16)',
          'border-strong': 'rgba(148,163,184,0.32)',
        },
      },
    },
  },
  plugins: [],
};
