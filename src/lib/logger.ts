type LogLevel = "info" | "warn" | "error";

type LogFields = Record<string, unknown>;

const SENSITIVE_KEYS = /password|senha|token|secret|authorization|cookie|cpf|cnpj|card|conta|agencia|iban|pix/i;

function redact(fields: LogFields): LogFields {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [
      key,
      SENSITIVE_KEYS.test(key) ? "[REDACTED]" : value,
    ]),
  );
}

/**
 * Log estruturado em JSON, sem dados sensíveis. Pronto para ser consumido por
 * Vercel Logs, Datadog, Better Stack ou um coletor OpenTelemetry.
 */
export function log(level: LogLevel, event: string, fields: LogFields = {}) {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    ...redact(fields),
  };
  const line = JSON.stringify(payload);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}

export function logInfo(event: string, fields?: LogFields) {
  log("info", event, fields);
}

export function logWarn(event: string, fields?: LogFields) {
  log("warn", event, fields);
}

export function logError(event: string, error: unknown, fields: LogFields = {}) {
  const err = error instanceof Error ? error : new Error(String(error));
  log("error", event, {
    ...fields,
    errorName: err.name,
    errorMessage: err.message,
    stack: process.env.NODE_ENV === "production" ? undefined : err.stack,
  });
}
