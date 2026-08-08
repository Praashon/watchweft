// SPDX-License-Identifier: Apache-2.0
import fs from "node:fs";
import path from "node:path";

let envLoaded = false;

function findWorkspaceRoot(startDir: string): string {
  let current = path.resolve(startDir);
  for (let depth = 0; depth < 6; depth += 1) {
    if (fs.existsSync(path.join(current, "pnpm-workspace.yaml"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return path.resolve(startDir);
}

/**
 * Loads `<workspaceRoot>/.env` once per process using Node's native loader,
 * which populates only unset keys without overriding explicit environment variables.
 */
export function loadRootEnv(startDir: string = process.cwd()): void {
  if (envLoaded) {
    return;
  }
  envLoaded = true;

  const workspaceRoot = findWorkspaceRoot(startDir);
  const envFilePath = path.join(workspaceRoot, ".env");

  if (fs.existsSync(envFilePath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(envFilePath);
  }
}
