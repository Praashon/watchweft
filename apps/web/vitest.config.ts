// SPDX-License-Identifier: Apache-2.0
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(currentDir, "./src"),
      "@watchweft/adapters": path.resolve(currentDir, "../../packages/adapters/src/index.ts"),
      "@watchweft/core": path.resolve(currentDir, "../../packages/core/src/index.ts"),
      "@watchweft/db": path.resolve(currentDir, "../../packages/db/src/index.ts"),
      "@watchweft/notifications": path.resolve(
        currentDir,
        "../../packages/notifications/src/index.ts",
      ),
      "@watchweft/security/preview-client": path.resolve(
        currentDir,
        "../../packages/security/src/preview/postmessage.ts",
      ),
      "@watchweft/security": path.resolve(currentDir, "../../packages/security/src/index.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["src/__tests__/**/*.test.ts"],
    testTimeout: 15000,
  },
});
