// SPDX-License-Identifier: Apache-2.0
import js from "@eslint/js";
import nextVitals from "eslint-config-next/core-web-vitals";
import tseslint from "typescript-eslint";

const scopedNextVitals = nextVitals.map((config) => {
  if (config.ignores && !config.rules && !config.plugins && !config.languageOptions) {
    return config;
  }
  return {
    ...config,
    files: ["apps/web/**/*.{ts,tsx,js,jsx,mjs}"],
    settings: {
      ...config.settings,
      next: {
        rootDir: "apps/web/",
      },
    },
  };
});

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/dist/**",
      "**/coverage/**",
      "**/drizzle/**",
      "apps/web/next-env.d.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...scopedNextVitals,
  {
    files: ["**/*.{ts,tsx,mts,mjs}"],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
        },
      ],
    },
  },
);
