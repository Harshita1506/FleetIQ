import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/context/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-jakarta)", "system-ui", "-apple-system", "sans-serif"],
        mono: ["var(--font-jetbrains-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        surface: {
          canvas: "#050505",
          panel: "#0B0B0B",
          elevated: "#141414",
          inset: "#080808",
        },
        brand: {
          50: "#FFF5EB",
          300: "#FFB15C",
          400: "#FF8A24",
          500: "#F47716",
          600: "#D9620B",
        },
        semantic: {
          orange: "#F47716",
          emerald: "#10B981",
          cyan: "#06B6D4",
          sky: "#38BDF8",
          amber: "#F59E0B",
          rose: "#F43F5E",
        },
      },
    },
  },
  plugins: [],
};

export default config;
