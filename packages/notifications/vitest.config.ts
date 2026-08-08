// SPDX-License-Identifier: Apache-2.0
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@watchweft/core": path.resolve(currentDir, "../core/src/index.ts"),
      "@watchweft/db": path.resolve(currentDir, "../db/src/index.ts"),
      "@watchweft/security": path.resolve(currentDir, "../security/src/index.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["src/__tests__/**/*.test.ts"],
  },
});
