/// <reference types="vitest" />
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // the original injects <style> tags, which the Content-Security-Policy blocks
      "react-style-singleton": path.resolve(import.meta.dirname, "src/lib/styleSingleton.ts"),
    },
  },
  server: { port: 5173, proxy: { "/api": "http://localhost:8000" } },
  test: {
    environment: "jsdom", globals: true, setupFiles: ["./src/test-setup.ts"],
    // bundle Radix as the build does, so the alias above applies in tests too
    server: { deps: { inline: [/@radix-ui/, /react-remove-scroll/] } },
    alias: [
      { find: /^(react-remove-scroll(?:-bar)?)$/, replacement: "$1/dist/es2015/index.js" },
    ],
  },
});
