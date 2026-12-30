const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        border: "var(--border)",
        "border-strong": "var(--border-strong)",
        background: token("background"),
        sidebar: token("sidebar"),
        card: token("card"),
        elevated: token("elevated"),
        foreground: token("foreground"),
        muted: { DEFAULT: token("muted"), foreground: token("muted-foreground") },
        primary: { DEFAULT: token("primary"), foreground: token("primary-foreground") },
        brand: { DEFAULT: token("brand"), alt: token("brand-alt") },
        action: { from: token("action-from"), to: token("action-to") },
        good: token("good"),
        warn: token("warn"),
        bad: token("bad"),
      },
      fontFamily: {
        sans: ["Geist Variable", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono Variable", "ui-monospace", "monospace"],
      },
      fontSize: {
        page: ["1.375rem", { lineHeight: "1.75rem", letterSpacing: "-0.02em", fontWeight: "600" }],
        section: ["0.9375rem", { lineHeight: "1.375rem", letterSpacing: "-0.01em", fontWeight: "600" }],
        metric: ["1.75rem", { lineHeight: "2.125rem", letterSpacing: "-0.03em", fontWeight: "600" }],
        meta: ["0.75rem", { lineHeight: "1.125rem" }],
      },
      borderRadius: { xl: "14px", lg: "10px", md: "8px", sm: "5px" },
      boxShadow: { panel: "0 24px 64px -16px rgb(0 0 0 / 0.65)", action: "0 6px 20px -8px rgb(var(--brand) / 0.7), inset 0 1px 0 rgb(255 255 255 / 0.14)" },
      transitionDuration: { DEFAULT: "140ms" },
      keyframes: {
        "fade-in": { from: { opacity: "0" } },
        "fade-out": { to: { opacity: "0" } },
        rise: { from: { opacity: "0", transform: "translateY(6px)" } },
        pop: { from: { opacity: "0", transform: "scale(0.97)" } },
        "in-right": { from: { transform: "translateX(100%)" } },
        "out-right": { to: { transform: "translateX(100%)" } },
        "in-left": { from: { transform: "translateX(-100%)" } },
        "out-left": { to: { transform: "translateX(-100%)" } },
        draw: { from: { strokeDashoffset: "1" }, to: { strokeDashoffset: "0" } },
      },
      animation: {
        "fade-in": "fade-in 160ms ease-out",
        "fade-out": "fade-out 120ms ease-in forwards",
        rise: "rise 220ms ease-out",
        pop: "pop 140ms ease-out",
        "in-right": "in-right 220ms cubic-bezier(.2,.8,.2,1)",
        "out-right": "out-right 160ms ease-in forwards",
        "in-left": "in-left 220ms cubic-bezier(.2,.8,.2,1)",
        "out-left": "out-left 160ms ease-in forwards",
        draw: "draw 900ms 200ms ease-out both",
      },
    },
  },
  plugins: [],
};
