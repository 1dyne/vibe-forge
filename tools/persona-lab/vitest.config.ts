import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// 실험실만의 작은 테스트. 저장소의 `npm test`(tests/**)와 따로 돈다:
//   npx vitest run -c tools/persona-lab/vitest.config.ts
export default defineConfig({
  test: { root: fileURLToPath(new URL(".", import.meta.url)), environment: "node", include: ["tests/**/*.test.ts"] }
});
