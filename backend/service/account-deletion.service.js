const db = require("../db");

const BASE_INTERVAL_MS = 60_000;
const MAX_BACKOFF_MS = 300_000;

let consecutiveTransientFailures = 0;

function isTransientConnectivityError(error) {
  return Boolean(
    error?.isTransientNetwork
    || /Supabase unreachable|fetch failed|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|ECONNRESET/i.test(error?.message || ""),
  );
}

async function purgeDueAccounts() {
  try {
    const deleted = await db.purgeDueAccounts();
    if (consecutiveTransientFailures > 0) {
      console.info("[account-deletion] background cleanup check reconnected to Supabase.");
      consecutiveTransientFailures = 0;
    }
    if (deleted) console.log(`[account-deletion] purged ${deleted} expired account(s)`);
    return true;
  } catch (error) {
    if (isTransientConnectivityError(error)) {
      consecutiveTransientFailures += 1;
      if (consecutiveTransientFailures === 1) {
        console.warn(
          `[account-deletion] background cleanup check skipped (${error.message}). No account deletion was triggered; retrying with backoff.`,
        );
      }
      return false;
    }
    consecutiveTransientFailures = 0;
    console.error("[account-deletion] purge failed:", error.message);
    return true;
  }
}

function startAccountDeletionPurger() {
  let stopped = false;
  let timer = null;

  const scheduleNext = (delayMs) => {
    if (stopped) return;
    timer = setTimeout(async () => {
      if (stopped) return;
      const ok = await purgeDueAccounts();
      const nextDelay = ok
        ? BASE_INTERVAL_MS
        : Math.min(MAX_BACKOFF_MS, BASE_INTERVAL_MS * (2 ** Math.min(consecutiveTransientFailures - 1, 3)));
      scheduleNext(nextDelay);
    }, delayMs);
    timer.unref?.();
  };

  void purgeDueAccounts().then((ok) => {
    const nextDelay = ok ? BASE_INTERVAL_MS : Math.min(MAX_BACKOFF_MS, BASE_INTERVAL_MS);
    scheduleNext(nextDelay);
  });

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}

module.exports = { startAccountDeletionPurger, purgeDueAccounts };
