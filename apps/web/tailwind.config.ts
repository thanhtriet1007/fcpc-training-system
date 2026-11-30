import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: "#090a0f",
        secondary: "#38bdf8",
        dimWhite: "#a1a1aa",
        dimBlue: "rgba(56, 189, 248, 0.1)",
      },
      fontFamily: {
        poppins: ["var(--font-jakarta)", "sans-serif"],
        sans: ["var(--font-jakarta)", "-apple-system", "BlinkMacSystemFont", "sans-serif"],
        mono: ["var(--font-mono-code)", "Consolas", "Menlo", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
