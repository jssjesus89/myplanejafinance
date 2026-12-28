import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/app/**/*.{ts,tsx}",
    "./src/lib/**/*.{ts,tsx}",
  ],
  theme: {
    container: {
      center: true,
      padding: "1.5rem",
      screens: { "2xl": "1400px" },
    },
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
        },
        "money-in": {
          DEFAULT: "#047857",
          bg: "#ecfdf5",
          border: "#a7f3d0",
          dark: "#34d399",
          print: "#065f46",
        },
        "money-out": {
          DEFAULT: "#be123c",
          bg: "#fff1f2",
          border: "#fecdd3",
          dark: "#fb7185",
          print: "#991b1b",
        },
        "money-transfer": {
          DEFAULT: "#1d4ed8",
          bg: "#eff6ff",
          border: "#bfdbfe",
          dark: "#60a5fa",
          print: "#1e40af",
        },
        "money-neutral": {
          DEFAULT: "#475569",
          bg: "#f8fafc",
          border: "#e2e8f0",
          dark: "#94a3b8",
          print: "#334155",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      boxShadow: {
        soft: "0 1px 2px 0 rgb(0 0 0 / 0.04), 0 8px 24px -12px rgb(0 0 0 / 0.12)",
        glow: "0 0 0 1px hsl(var(--primary) / 0.15), 0 20px 50px -20px hsl(var(--primary) / 0.35)",
        bento:
          "0 1px 2px 0 rgb(15 23 42 / 0.04), 0 18px 40px -24px rgb(15 23 42 / 0.22), inset 0 1px 0 0 rgb(255 255 255 / 0.5)",
        "bento-dark":
          "0 1px 2px 0 rgb(0 0 0 / 0.3), 0 22px 48px -26px rgb(0 0 0 / 0.65), inset 0 1px 0 0 rgb(255 255 255 / 0.06)",
      },
      keyframes: {
        "fade-in": {
          from: { opacity: "0", transform: "translateY(6px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "drawer-in": {
          from: { opacity: "0", transform: "translateX(28px)" },
          to: { opacity: "1", transform: "translateX(0)" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
      },
      animation: {
        "fade-in": "fade-in .35s ease-out both",
        "drawer-in": "drawer-in .24s ease-out both",
        shimmer: "shimmer 2s linear infinite",
      },
    },
  },
  plugins: [],
};

export default config;
