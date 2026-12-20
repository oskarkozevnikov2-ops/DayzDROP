/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './admin.html', './script.js'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Manrope', 'Inter', 'system-ui', 'sans-serif'],
        display: ['Montserrat', 'Manrope', 'system-ui', 'sans-serif'],
      },
      colors: {
        background: '#13161b',
        foreground: '#f1f5f9',
        card: '#181c23',
        subtle: '#64748b',
        ring: '#94a3b8',
        primary: {
          DEFAULT: '#f1f5f9',
          foreground: '#0e1014',
          hover: '#cbd5e1',
        },
        secondary: {
          foreground: '#cbd5e1',
        },
        muted: {
          DEFAULT: '#1f242d',
          foreground: '#94a3b8',
        },
        border: {
          DEFAULT: 'rgba(148,163,184,0.18)',
          strong: 'rgba(148,163,184,0.34)',
        },
        accent: {
          DEFAULT: '#272e3a',
          foreground: '#f8fafc',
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
