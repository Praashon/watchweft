// SPDX-License-Identifier: Apache-2.0
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { z } from "zod";
import * as schema from "./schema/index.js";

export type WatchWeftSchema = typeof schema;
export type WatchWeftDb = NodePgDatabase<WatchWeftSchema>;

export const DatabaseConfigSchema = z.object({
  databaseUrl: z
    .string()
    .trim()
    .min(1, "DATABASE_URL is required")
    .refine(
      (value) => value.startsWith("postgresql://") || value.startsWith("postgres://"),
      "DATABASE_URL must use postgresql:// or postgres://",
    ),
  maxConnections: z.coerce.number().int().min(1).max(100).default(10),
  connectionTimeoutMs: z.coerce.number().int().min(500).max(30000).default(5000),
  idleTimeoutMs: z.coerce.number().int().min(1000).max(300000).default(30000),
});

export type DatabaseConfig = z.infer<typeof DatabaseConfigSchema>;

export interface QueryablePool {
  query(text: string): Promise<unknown>;
  end(): Promise<void>;
}

export type DatabaseReadinessResult =
  | { ok: true; latencyMs: number }
  | { ok: false; errorCode: "DATABASE_NOT_CONFIGURED" | "DATABASE_UNAVAILABLE" };

export function parseDatabaseConfig(
  rawUrl: string | undefined = process.env.DATABASE_URL,
): DatabaseConfig {
  const result = DatabaseConfigSchema.safeParse({
    databaseUrl: rawUrl,
  });

  if (!result.success) {
    const issueSummary = result.error.issues.map((issue) => issue.message).join("; ");
    // Do not include raw connection strings in error messages.
    throw new Error(`Invalid database configuration: ${issueSummary}`);
  }

  return result.data;
}

export function createDbPool(rawUrl?: string): Pool {
  const config = parseDatabaseConfig(rawUrl);
  return new Pool({
    connectionString: config.databaseUrl,
    max: config.maxConnections,
    connectionTimeoutMillis: config.connectionTimeoutMs,
    idleTimeoutMillis: config.idleTimeoutMs,
  });
}

export function createDb(pool: Pool): WatchWeftDb {
  return drizzle(pool, { schema });
}

let sharedPool: Pool | null = null;
let sharedDb: WatchWeftDb | null = null;

export function getSharedPool(): Pool {
  if (!sharedPool) {
    sharedPool = createDbPool();
  }
  return sharedPool;
}

export function getDb(): WatchWeftDb {
  if (!sharedDb) {
    sharedDb = createDb(getSharedPool());
  }
  return sharedDb;
}

export async function closeDb(): Promise<void> {
  if (sharedPool) {
    const poolToClose = sharedPool;
    sharedPool = null;
    sharedDb = null;
    await poolToClose.end();
  }
}

export async function checkDatabaseReadiness(
  pool?: QueryablePool,
  timeoutMs = 2000,
): Promise<DatabaseReadinessResult> {
  let targetPool: QueryablePool;
  if (pool) {
    targetPool = pool;
  } else {
    try {
      targetPool = getSharedPool();
    } catch {
      return { ok: false, errorCode: "DATABASE_NOT_CONFIGURED" };
    }
  }

  const startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    await Promise.race([
      targetPool.query("SELECT 1"),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error("Database readiness timeout"));
        }, timeoutMs);
      }),
    ]);

    return {
      ok: true,
      latencyMs: Math.max(0, Date.now() - startedAt),
    };
  } catch {
    return {
      ok: false,
      errorCode: "DATABASE_UNAVAILABLE",
    };
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}
