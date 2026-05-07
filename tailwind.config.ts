import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        background: "#09090b",
        foreground: "#f4f4f5",
        panel: "#111113",
        line: "#27272a",
        accent: "#38bdf8"
      },
      boxShadow: {
        ambient: "0 0 0 1px rgba(255,255,255,0.04), 0 24px 80px rgba(0,0,0,0.45)"
      },
      backgroundImage: {
        "hero-glow":
          "radial-gradient(circle at top, rgba(59,130,246,0.18), transparent 28%), radial-gradient(circle at right, rgba(14,165,233,0.12), transparent 24%)"
      }
    }
  },
  plugins: []
};

export default config;
