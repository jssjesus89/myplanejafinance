type LogLevel = "info" | "warn" | "error";

type LogFields = Record<string, unknown>;

const SENSITIVE_KEYS =
  /password|senha|token|secret|authorization|cookie|cpf|cnpj|card|cartao|conta|agencia|iban|pix|email|e-?mail|nome|name|description|descri|amount|valor|value|balance|saldo|message|mensagem|query|sql|useragent|ip$/i;

function redactValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(redactValue);
  if (typeof value === "object") {
    return redact(value as LogFields);
  }
  return value;
}

function redact(fields: LogFields): LogFields {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [
      key,
      SENSITIVE_KEYS.test(key) ? "[REDACTED]" : redactValue(value),
    ]),
  );
}

function safeErrorFields(error: unknown): LogFields {
  const err = error instanceof Error ? error : new Error(String(error ?? "unknown"));
  const rawCode =
    typeof (error as { code?: unknown } | null)?.code === "string"
      ? (error as { code: string }).code
      : undefined;
  const errorCode = rawCode && /^[A-Z0-9_]{2,32}$/.test(rawCode) ? rawCode : undefined;
  return {
    errorName: /^[A-Za-z0-9_]{1,64}$/.test(err.name) ? err.name : "Error",
    ...(errorCode ? { errorCode } : {}),
  };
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

/**
 * Registra falha sem nunca incluir mensagem crua de erro (que pode carregar
 * query Prisma, valores financeiros ou PII): apenas nome/classe e código seguro.
 */
export function logFailure(
  level: "warn" | "error",
  event: string,
  error: unknown,
  fields: LogFields = {},
) {
  log(level, event, { ...fields, ...safeErrorFields(error) });
}

export function logError(event: string, error: unknown, fields: LogFields = {}) {
  logFailure("error", event, error, fields);
}
