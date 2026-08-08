// SPDX-License-Identifier: Apache-2.0
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb, createDbPool } from "./client.js";
import { loadRootEnv } from "./env-loader.js";

loadRootEnv();

function resolveMigrationsFolder(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(currentDir, "../drizzle");
}

async function runMigrations(): Promise<void> {
  const migrationsFolder = resolveMigrationsFolder();
  const pool = createDbPool(process.env.DATABASE_URL);
  const db = createDb(pool);

  try {
    await migrate(db, { migrationsFolder });
    console.info(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: "info",
        service: "db-migrator",
        message: "Migrations applied successfully",
        migrationsFolder,
      }),
    );
  } finally {
    await pool.end();
  }
}

runMigrations().catch((error: unknown) => {
  const errorName = error instanceof Error ? error.name : "MigrationError";
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "error",
      service: "db-migrator",
      message: "Database migration failed",
      errorName,
    }),
  );
  process.exitCode = 1;
});
