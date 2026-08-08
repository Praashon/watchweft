// SPDX-License-Identifier: Apache-2.0
import { loadRootEnv } from "../packages/db/src/env-loader.js";
import { validatePlatformEnv } from "./env-schema.js";

loadRootEnv();

const result = validatePlatformEnv(process.env);

if (!result.ok) {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "error",
      service: "verify-env",
      message: "Environment validation failed",
      invalidKeys: result.invalidKeys,
    }),
  );
  process.exitCode = 1;
} else {
  console.info(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "info",
      service: "verify-env",
      message: "Environment configuration valid",
      nodeEnv: result.env?.NODE_ENV,
    }),
  );
}
