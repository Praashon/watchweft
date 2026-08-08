// SPDX-License-Identifier: Apache-2.0
export type LogLevel = "info" | "warn" | "error";

const SENSITIVE_KEY_FRAGMENTS = [
  "password",
  "secret",
  "token",
  "authorization",
  "cookie",
  "database_url",
  "databaseurl",
  "webhook",
  "apikey",
  "api_key",
  "privatekey",
  "private_key",
  "masterkey",
  "master_key",
];

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase();
  return SENSITIVE_KEY_FRAGMENTS.some((fragment) => normalized.includes(fragment));
}

export function sanitizeLogValue(value: unknown, depth = 0): unknown {
  if (depth > 5) {
    return "[MAX_DEPTH]";
  }

  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeLogValue(item, depth + 1));
  }

  if (typeof value === "object") {
    const sanitized: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (isSensitiveKey(key)) {
        sanitized[key] = "[REDACTED]";
      } else {
        sanitized[key] = sanitizeLogValue(entry, depth + 1);
      }
    }
    return sanitized;
  }

  return String(value);
}

export interface LogRecord {
  timestamp: string;
  level: LogLevel;
  service: "worker";
  message: string;
  correlationId?: string;
  meta?: Record<string, unknown>;
}

export interface Logger {
  info(message: string, meta?: Record<string, unknown>, correlationId?: string): void;
  warn(message: string, meta?: Record<string, unknown>, correlationId?: string): void;
  error(message: string, meta?: Record<string, unknown>, correlationId?: string): void;
}

export function formatLogLine(
  level: LogLevel,
  message: string,
  meta?: Record<string, unknown>,
  correlationId?: string,
): string {
  const record: LogRecord = {
    timestamp: new Date().toISOString(),
    level,
    service: "worker",
    message,
  };

  if (correlationId) {
    record.correlationId = correlationId;
  }

  if (meta && Object.keys(meta).length > 0) {
    record.meta = sanitizeLogValue(meta) as Record<string, unknown>;
  }

  return JSON.stringify(record);
}

export function createWorkerLogger(
  sink: (line: string, level: LogLevel) => void = (line, level) => {
    if (level === "error") {
      console.error(line);
    } else if (level === "warn") {
      console.warn(line);
    } else {
      console.info(line);
    }
  },
): Logger {
  return {
    info(message, meta, correlationId) {
      sink(formatLogLine("info", message, meta, correlationId), "info");
    },
    warn(message, meta, correlationId) {
      sink(formatLogLine("warn", message, meta, correlationId), "warn");
    },
    error(message, meta, correlationId) {
      sink(formatLogLine("error", message, meta, correlationId), "error");
    },
  };
}
