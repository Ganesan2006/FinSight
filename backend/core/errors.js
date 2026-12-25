// Safe error sanitization so internal database / schema details never leak to API clients.
function sanitizeServerError(err, fallback = "An unexpected server error occurred. Please try again.") {
  const msg = String(err?.message || "");
  if (!msg) return fallback;
  if (err?.isTransientNetwork || /Supabase unreachable/i.test(msg)) {
    return "Database temporarily unreachable. Please check your connection and retry.";
  }
  if (/PLAN_LIMIT_REACHED/i.test(msg)) return msg;
  // Pass through explicit business-logic/domain exceptions raised intentionally by our RPCs
  if (/^(Enter |Choose |Payment |This bill |Goal |Account |Amount |Transaction |Invalid |More than one )/i.test(msg)) {
    return msg;
  }
  // Hide raw SQL / Postgres / PostgREST internals (column names, constraints, stack hints)
  if (/column |relation |constraint |schema cache|pg_|violates|syntax error|permission denied|duplicate key/i.test(msg)) {
    console.error("[sanitized-db-error]", msg);
    return fallback;
  }
  return msg.length > 220 ? fallback : msg;
}

module.exports = { sanitizeServerError };
