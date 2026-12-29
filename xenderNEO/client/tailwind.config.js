/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: { 950: '#141226', 900: '#1C1933', 800: '#252142', 700: '#312C54', 600: '#413B6B' },
        neo: { blue: '#3730A3', bright: '#4F46E5', deep: '#312E81', sky: '#EEF0FB' },
        violet: { muted: '#6D5CAE' },
        ivory: { 50: '#FAF9F6', 100: '#F4F3EF', 200: '#E6E4DD' },
        success: '#16A34A',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};
