const REDACT_KEYS = /key|secret|token|password|authorization/i;

function sanitize(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = REDACT_KEYS.test(k) ? "[REDACTED]" : v;
  }
  return out;
}

export const logger = {
  info(event: string, meta?: Record<string, unknown>) {
    console.info(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: "info",
        service: "framewise",
        event,
        ...(meta ? sanitize(meta) : {})
      })
    );
  },
  warn(event: string, meta?: Record<string, unknown>) {
    console.warn(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: "warn",
        service: "framewise",
        event,
        ...(meta ? sanitize(meta) : {})
      })
    );
  },
  error(event: string, meta?: Record<string, unknown>) {
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: "error",
        service: "framewise",
        event,
        ...(meta ? sanitize(meta) : {})
      })
    );
  }
};
