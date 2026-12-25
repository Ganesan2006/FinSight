// ============================================================
// Data access layer for the REST API.
// All application data is stored in Supabase PostgreSQL. There is no
// local JSON fallback: missing configuration is a startup error.
// ============================================================
const crypto = require("crypto");

const SUPABASE_URL = process.env.SUPABASE_URL || "";
const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY; // elevated server key only — never ship this in the app
const useSupabase = Boolean(SUPABASE_URL && SUPABASE_KEY);
if (!useSupabase) throw new Error("Supabase is required. Set SUPABASE_URL and SUPABASE_SECRET_KEY in backend/.env; local JSON storage is disabled.");
if (SUPABASE_KEY.startsWith("sb_publishable_")) {
  throw new Error("backend/.env has a Supabase publishable key. Set SUPABASE_SECRET_KEY to the project's server-only sb_secret_ key (or use the legacy service_role key).");
}
if (SUPABASE_KEY.split(".").length === 3) {
  const claims = require("jsonwebtoken").decode(SUPABASE_KEY);
  if (claims?.role && claims.role !== "service_role") {
    throw new Error("backend/.env has a low-privilege Supabase key. Set SUPABASE_SECRET_KEY to the server-only key (or use the legacy service_role key).");
  }
}
const { createClient } = require("@supabase/supabase-js");

const TRANSIENT_FETCH_CODES = new Set([
  "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "EAI_AGAIN",
  "ENOTFOUND", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET", "UND_ERR_HEADERS_TIMEOUT",
]);

function extractFetchFailureInfo(error) {
  const cause = error?.cause;
  const code = cause?.code || error?.code || "";
  const hostname = cause?.hostname || "";
  const detail = cause?.message || error?.message || "fetch failed";
  const isNetwork =
    TRANSIENT_FETCH_CODES.has(code)
    || /fetch failed|network|enotfound|eai_again|etimedout|econnrefused|econnreset/i.test(`${error?.message || ""} ${detail}`);
  return { isNetwork, code, hostname, detail };
}

async function resilientSupabaseFetch(input, init) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await fetch(input, init);
    } catch (error) {
      lastError = error;
      const { isNetwork, code } = extractFetchFailureInfo(error);
      const canRetry =
        attempt === 0
        && isNetwork
        && ["ECONNRESET", "ETIMEDOUT", "EPIPE", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET"].includes(code);
      if (!canRetry) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  const info = extractFetchFailureInfo(lastError);
  if (info.isNetwork) {
    const label = info.code || "NETWORK_ERROR";
    const hostPart = info.hostname ? ` (${info.hostname})` : "";
    const wrapped = new Error(`Supabase unreachable [${label}${hostPart}]: check DNS/internet connectivity`);
    wrapped.code = info.code || "SUPABASE_UNREACHABLE";
    wrapped.isTransientNetwork = true;
    wrapped.cause = lastError;
    throw wrapped;
  }
  throw lastError;
}

function makeDbError(pgError) {
  const rawMessage = pgError?.message || String(pgError || "Database error");
  const details = pgError?.details ? ` (${pgError.details})` : "";
  const isTransientNetwork =
    /Supabase unreachable|fetch failed|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|ECONNRESET/i.test(`${rawMessage} ${details}`);
  const err = new Error(isTransientNetwork && !rawMessage.includes("Supabase unreachable")
    ? `Supabase unreachable: ${rawMessage}${details}`
    : rawMessage);
  err.isTransientNetwork = isTransientNetwork;
  return err;
}

const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false },
  global: { fetch: resilientSupabaseFetch },
});
const uid = () => crypto.randomUUID();

// ---------- generic helpers ----------
async function list(table, userId) {
  const { data, error } = await sb.from(table).select("*").eq("user_id", userId).order("created_at", { ascending: true });
  if (error) throw makeDbError(error);
  return data || [];
}
async function listTransactionPage(userId, filters = {}) {
  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 40));
  let query = sb.from("transactions").select("*", { count: "exact" }).eq("user_id", userId)
    .order("date", { ascending: false }).order("created_at", { ascending: false });
  if (filters.startDate) query = query.gte("date", filters.startDate);
  if (filters.endDate) query = query.lte("date", filters.endDate);
  if (filters.type) query = query.eq("type", filters.type);
  if (filters.category) query = query.eq("category", filters.category);
  if (filters.source) query = query.eq("source", filters.source);
  if (filters.status) query = query.eq("status", filters.status);
  if (filters.merchant) query = query.ilike("merchant", `%${String(filters.merchant).trim().slice(0, 80)}%`);
  if (filters.tag) query = query.contains("tags", [String(filters.tag).trim().slice(0, 40)]);
  const ors = [];
  if (filters.accountId) ors.push(`or(account_id.eq.${filters.accountId},to_account_id.eq.${filters.accountId})`);
  if (filters.search) {
    const safe = String(filters.search).replace(/[\\%_,().'\"\[\]]/g, " ").trim().slice(0, 80);
    if (safe) ors.push(`or(description.ilike.%${safe}%,category.ilike.%${safe}%,merchant.ilike.%${safe}%)`);
  }
  if (ors.length === 1) query = query.or(ors[0].slice(3, -1));
  else if (ors.length > 1) query = query.or(`and(${ors.join(",")})`);
  const from = (page - 1) * limit;
  const { data, error, count } = await query.range(from, from + limit - 1);
  if (error) throw makeDbError(error);
  return { data: data || [], total: count || 0, page, limit };
}
async function insert(table, row) {
  const full = { id: row.id || uid(), ...row };
  const { data, error } = await sb.from(table).insert(full).select("*").single();
  if (error) throw makeDbError(error);
  return data;
}
async function upsert(table, row, onConflict) {
  const { data, error } = await sb.from(table).upsert(row, { onConflict }).select("*").single();
  if (error) throw makeDbError(error);
  return data;
}
async function update(table, id, patch) {
  const { data, error } = await sb.from(table).update(patch).eq("id", id).select("*").single();
  if (error) throw makeDbError(error);
  return data;
}
async function remove(table, id) {
  const { error } = await sb.from(table).delete().eq("id", id);
  if (error) throw makeDbError(error);
  return true;
}
async function byId(table, id) {
  const { data, error } = await sb.from(table).select("*").eq("id", id).maybeSingle();
  if (error) throw makeDbError(error);
  return data;
}
async function rpc(name, params) {
  const { data, error } = await sb.rpc(name, params);
  if (error) throw makeDbError(error);
  return data;
}

// ---------- users (custom SQL auth — no supabase.auth) ----------
async function findUserByEmail(email) {
  const { data, error } = await sb.from("users").select("*").eq("email", email.toLowerCase()).maybeSingle();
  if (error) throw makeDbError(error);
  return data;
}
async function findUserByToken(column, tokenHash) {
  if (!["email_verification_token_hash", "password_reset_token_hash"].includes(column)) throw new Error("Invalid token lookup");
  const { data, error } = await sb.from("users").select("*").eq(column, tokenHash).maybeSingle();
  if (error) throw makeDbError(error);
  return data;
}
async function listImportBatches(userId) {
  const { data, error } = await sb.from("import_batches").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(20);
  if (error) throw makeDbError(error);
  return data || [];
}
async function listDuePaymentsForDue(userId, dueId) {
  const { data, error } = await sb.from("due_payments").select("id,amount").eq("user_id", userId).eq("due_id", dueId);
  if (error) throw makeDbError(error);
  return data || [];
}
async function getPreviousBudgetCarryIn(userId, category, currency, previousStart, previousEnd) {
  const { data: prior, error: budgetError } = await sb.from("budgets")
    .select("rollover_enabled,carry_in,amount")
    .eq("user_id", userId).eq("category", category).eq("currency", currency).eq("period_start", previousStart)
    .maybeSingle();
  if (budgetError) throw makeDbError(budgetError);
  if (!prior?.rollover_enabled) return 0;

  const [{ data: txs, error: txErr }, { data: payments, error: payErr }, { data: bills, error: billErr }] = await Promise.all([
    sb.from("transactions").select("amount").eq("user_id", userId).eq("type", "expense").eq("category", category).eq("currency", currency).neq("status", "pending").gte("date", previousStart).lt("date", previousEnd),
    sb.from("bill_payments").select("bill_id,amount").eq("user_id", userId).is("transaction_id", null).eq("currency", currency).gte("date", previousStart).lt("date", previousEnd),
    sb.from("bills").select("id").eq("user_id", userId).eq("category", category),
  ]);
  if (txErr) throw makeDbError(txErr);
  if (payErr) throw makeDbError(payErr);
  if (billErr) throw makeDbError(billErr);

  const matchingBills = new Set((bills || []).map((b) => b.id));
  const txSpend = (txs || []).reduce((sum, item) => sum + Number(item.amount), 0);
  const billSpend = (payments || []).filter((p) => matchingBills.has(p.bill_id)).reduce((sum, p) => sum + Number(p.amount), 0);
  return Number(prior.carry_in || 0) + Number(prior.amount) - (txSpend + billSpend);
}
async function purgeDueAccounts(now = new Date().toISOString()) {
  const { data, error } = await sb
    .from("users")
    .select("id")
    .not("deletion_scheduled_at", "is", null)
    .lte("deletion_scheduled_at", now);
  if (error) throw makeDbError(error);
  let deleted = 0;
  for (const user of data || []) {
    const result = await sb.from("users").delete().eq("id", user.id);
    if (result.error) throw makeDbError(result.error);
    deleted++;
  }
  return deleted;
}
async function createUser(row) { return insert("users", row); }
async function getSubscription(userId) {
  const defaults = { user_id: userId, plan: "free", status: "active", billing_cycle: "monthly", current_period_end: null };
  const { data, error } = await sb.from("subscriptions").select("*").eq("user_id", userId).maybeSingle();
  if (error) throw makeDbError(error);
  return data || defaults;
}
async function saveSubscription(userId, patch) {
  const existing = await getSubscription(userId);
  const updated = { ...existing, ...patch, user_id: userId, updated_at: new Date().toISOString() };
  const { data, error } = await sb.from("subscriptions").upsert(updated, { onConflict: "user_id" }).select("*").single();
  if (error) throw makeDbError(error);
  return data;
}
async function findProfile(userId) {
  const { data, error } = await sb.from("profiles").select("*").eq("id", userId).maybeSingle();
  if (error) throw makeDbError(error);
  return data;
}
const OPTIONAL_PROFILE_COLS = [
  "theme",
  "onboarding_completed",
  "ai_assistant_enabled",
  "biometric_lock_enabled",
  "privacy_hide_balances",
  "monthly_income_currency",
];

async function upsertProfile(userId, patch) {
  const existing = await findProfile(userId);
  const tryWrite = async (payload) => (existing ? update("profiles", userId, payload) : insert("profiles", { id: userId, ...payload }));
  try {
    return await tryWrite(patch);
  } catch (err) {
    const msg = String(err?.message || "");
    if (!/column|schema cache/i.test(msg)) throw err;
    const safePatch = { ...patch };
    let stripped = false;
    for (const col of OPTIONAL_PROFILE_COLS) {
      if (Object.prototype.hasOwnProperty.call(safePatch, col) && msg.includes(col)) {
        delete safePatch[col];
        stripped = true;
      }
    }
    if (!stripped) {
      for (const col of OPTIONAL_PROFILE_COLS) delete safePatch[col];
    }
    console.warn("[db] profiles optional column fallback triggered; run latest Supabase migrations:", msg);
    if (existing && Object.keys(safePatch).length === 0) return existing;
    return tryWrite(safePatch);
  }
}

async function listSafeOptional(table, userId, orderCol = "created_at", ascending = false, limit = 100) {
  try {
    const { data, error } = await sb.from(table).select("*").eq("user_id", userId).order(orderCol, { ascending }).limit(limit);
    if (error) {
      if (/relation .* does not exist|schema cache/i.test(error.message || "")) return [];
      throw makeDbError(error);
    }
    return data || [];
  } catch {
    return [];
  }
}

async function listAuditLogs(userId, limit = 50) {
  return listSafeOptional("security_audit_logs", userId, "created_at", false, limit);
}

async function listNetWorthSnapshots(userId) {
  return listSafeOptional("net_worth_snapshots", userId, "snapshot_date", true, 365);
}

async function upsertNetWorthSnapshot(userId, snapshot) {
  return upsert("net_worth_snapshots", { user_id: userId, ...snapshot }, "user_id,snapshot_date");
}

module.exports = {
  useSupabase, uid,
  list, listTransactionPage, insert, upsert, update, remove, byId, rpc,
  findUserByEmail, findUserByToken, createUser, findProfile, upsertProfile, getSubscription, saveSubscription, purgeDueAccounts,
  listImportBatches, listDuePaymentsForDue, getPreviousBudgetCarryIn,
  listSafeOptional, listAuditLogs, listNetWorthSnapshots, upsertNetWorthSnapshot,
};
