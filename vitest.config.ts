import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@dalgeurak/wiring-lint": fileURLToPath(new URL("packages/wiring-lint/src/index.ts", import.meta.url)),
      "@dalgeurak/print-check": fileURLToPath(new URL("packages/print-check/src/index.ts", import.meta.url)),
      "@dalgeurak/tolerance": fileURLToPath(new URL("packages/tolerance/src/index.ts", import.meta.url))
    }
  },
  test: {
    root,
    environment: "node",
    include: ["tests/**/*.test.ts"]
  }
});
