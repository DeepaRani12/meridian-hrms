import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);

const faceApiNodeEntry = require.resolve("@vladmandic/face-api");

const faceApiBrowserEntry = path.join(
  path.dirname(faceApiNodeEntry),
  "face-api.esm.js"
);

export default defineConfig({
  vite: {
    resolve: {
      alias: {
        "@vladmandic/face-api": faceApiBrowserEntry,
      },
    },
  },

  tanstackStart: {
    spa: {
      enabled: true,
    },
  },
});
