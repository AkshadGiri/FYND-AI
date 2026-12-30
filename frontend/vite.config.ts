/// <reference types="vitest" />
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";
import vercel from "./vercel.json" with { type: "json" };

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // the original injects <style> tags, which the Content-Security-Policy blocks
      "react-style-singleton": path.resolve(import.meta.dirname, "src/lib/styleSingleton.ts"),
    },
  },
  // never inline fonts as data: URLs, which the Content-Security-Policy blocks
  build: { assetsInlineLimit: 0 },
  server: { port: 5173, proxy: { "/api": "http://localhost:8000" } },
  // `vite preview` serves the build with the production headers; the browser tests run against it
  preview: {
    port: 4173, strictPort: true,
    headers: Object.fromEntries(vercel.headers[0].headers.map((h) => [h.key, h.value])),
    proxy: { "/api": process.env.E2E_API ?? "http://localhost:8000" },
  },
  test: {
    environment: "jsdom", include: ["src/**/*.test.{ts,tsx}"], globals: true, setupFiles: ["./src/test-setup.ts"],
    // bundle Radix as the build does, so the alias above applies in tests too
    server: { deps: { inline: [/@radix-ui/, /react-remove-scroll/] } },
    alias: [
      { find: /^(react-remove-scroll(?:-bar)?)$/, replacement: "$1/dist/es2015/index.js" },
    ],
  },
});
