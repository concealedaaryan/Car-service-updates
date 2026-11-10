export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  future: {
    // hover styles only where a pointer actually hovers — no sticky :hover on touch
    hoverOnlyWhenSupported: true,
  },
  theme: {
    extend: {
      fontFamily: {
        // The world's face: a workshop grotesque with real weight range.
        sans: ['Archivo', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        // Data: plates, times, counts — tabular, so a number never reflows.
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
      colors: {
        // Structure
        bench: '#edf0f5',
        ink: '#0b1220',
        'ink-2': '#4a5468',
        // The colour deck — each hue does a job. Deep for labels and actions,
        // tint for the zone band it belongs to.
        deck: {
          teal: '#0f766e',
          'teal-tint': '#e4f3f0',
          blue: '#1d4ed8',
          'blue-tint': '#e8eefc',
          amber: '#b45309',
          'amber-tint': '#fbf0e0',
          emerald: '#047857',
          'emerald-tint': '#e6f4ec',
          rose: '#be123c',
          'rose-tint': '#fbe9ee',
        },
        wa: {
          bubble: '#d9fdd3',
          chat: '#efeae2',
        },
      },
    },
  },
  plugins: [],
};
