import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    // Integration tests hit the dev Supabase project; they run only via `npm run test:integration`.
    exclude: ["tests/integration/**", "**/node_modules/**"],
    environment: "node",
    setupFiles: ["tests/setup.ts"],
  },
});
