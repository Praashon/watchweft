// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from "drizzle-kit";
import { loadRootEnv } from "./src/env-loader.js";

loadRootEnv();

export default defineConfig({
  schema: "./src/schema/index.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "",
  },
  strict: true,
  verbose: true,
});
