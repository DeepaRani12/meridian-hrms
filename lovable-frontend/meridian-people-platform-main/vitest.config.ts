import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const faceApiNodeEntry = require.resolve("@vladmandic/face-api");
const faceApiBrowserEntry = path.join(path.dirname(faceApiNodeEntry), "face-api.esm.js");

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@vladmandic/face-api": faceApiBrowserEntry,
    },
  },
});
