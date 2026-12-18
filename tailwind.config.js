/** @type {import('tailwindcss').Config} */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        paper: v('paper'),
        card: v('card'),
        sunk: v('sunk'),
        ink: v('ink'),
        muted: v('muted'),
        line: v('line'),
        accent: v('accent'),
        'accent-ink': v('accent-ink'),
        sage: v('sage'),
        gold: v('gold'),
        ember: v('ember'),
        sky: v('sky'),
        'm-paper': v('m-paper'),
        'm-digital': v('m-digital'),
        'm-audio': v('m-audio'),
        'm-immersive': v('m-immersive'),
      },
      fontFamily: {
        serif: ['Fraunces', 'Georgia', 'serif'],
        sans: ['"Nunito Sans"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      borderRadius: { xl2: '1.25rem' },
      boxShadow: {
        book: '2px 3px 8px rgb(0 0 0 / 0.18), inset 3px 0 0 rgb(255 255 255 / 0.12)',
        card: '0 1px 2px rgb(0 0 0 / 0.06), 0 4px 16px rgb(0 0 0 / 0.05)',
      },
    },
  },
  plugins: [],
};
