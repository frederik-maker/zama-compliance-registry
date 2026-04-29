/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        mono: [
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Consolas",
          "Liberation Mono",
          "monospace",
        ],
        sans: [
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Helvetica Neue",
          "sans-serif",
        ],
      },
      colors: {
        // Greyscale (light)
        canvas: "#FAFAFA",
        surface: "#FFFFFF",
        line: "#E5E7EB",
        line2: "#D1D5DB",
        muted: "#6B7280",
        ink: {
          50: "#F9FAFB",
          100: "#F3F4F6",
          200: "#E5E7EB",
          300: "#D1D5DB",
          400: "#9CA3AF",
          500: "#6B7280",
          600: "#4B5563",
          700: "#374151",
          800: "#1F2937",
          900: "#111827",
          950: "#030712",
        },
        // Brand
        verified: { DEFAULT: "#059669", soft: "#D1FAE5", deep: "#047857" },
        encrypted: { DEFAULT: "#7C3AED", soft: "#EDE9FE", deep: "#6D28D9" },
        accent: { DEFAULT: "#059669", soft: "#D1FAE5", deep: "#047857" },
        warn: { DEFAULT: "#D97706", soft: "#FEF3C7", deep: "#B45309" },
        bad: { DEFAULT: "#DC2626", soft: "#FEE2E2", deep: "#B91C1C" },
        good: { DEFAULT: "#059669", soft: "#D1FAE5" },
      },
      borderRadius: {
        DEFAULT: "0.5rem",
      },
    },
  },
  plugins: [],
};
