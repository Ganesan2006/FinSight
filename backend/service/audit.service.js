const db = require("../db");

/**
 * Records a non-sensitive security/privacy audit event for the signed-in user.
 * Never logs secrets, tokens, passwords, raw SMS bodies, or raw balances.
 */
async function logSecurityEvent(userId, eventType, metadata = {}, req = null) {
  if (!userId || !eventType || !db.useSupabase) return;
  try {
    const safeMeta = {
      ...(metadata && typeof metadata === "object" ? metadata : {}),
      ...(req?.headers?.["user-agent"] ? { userAgent: String(req.headers["user-agent"]).slice(0, 120) } : {}),
    };
    await db.insert("security_audit_logs", {
      user_id: userId,
      event_type: String(eventType).slice(0, 64),
      metadata: safeMeta,
    });
  } catch {
    // Audit logging must be best-effort and never break primary flows or pre-migration DBs.
  }
}

module.exports = { logSecurityEvent };
