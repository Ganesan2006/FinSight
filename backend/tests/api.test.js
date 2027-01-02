const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const zlib = require("node:zlib");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET = "test-secret-key-that-is-over-32-chars";
process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_SECRET_KEY = "sb_secret_test_only";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ACC_A = "22222222-2222-4222-8222-222222222222";
const ACC_B = "33333333-3333-4333-8333-333333333333";
const DUE_ID = "44444444-4444-4444-8444-444444444444";
const TX_ID = "55555555-5555-4555-8555-555555555555";

const dbCalls = { byId: 0, rpc: [] };
const mockState = {
  dueHasPayments: false,
  goalLimitReached: false,
  syncTxCount: 25,
};

const mockDb = {
  useSupabase: true,
  uid: () => "99999999-9999-4999-8999-999999999999",
  byId: async (table, id) => {
    dbCalls.byId += 1;
    if (table === "users") return { id: USER_ID, email: "a@b.com", full_name: "Alice", auth_token_version: 0 };
    if (table === "accounts" && id === ACC_A) return { id: ACC_A, user_id: USER_ID, currency: "INR", type: "bank" };
    if (table === "accounts" && id === ACC_B) return { id: ACC_B, user_id: USER_ID, currency: "USD", type: "bank" };
    if (table === "dues" && id === DUE_ID) return { id: DUE_ID, user_id: USER_ID, currency: "INR", amount: 500 };
    if (table === "transactions" && id === TX_ID) {
      return {
        id: TX_ID, user_id: USER_ID, account_id: ACC_A, to_account_id: ACC_B,
        type: "transfer", amount: 100, currency: "INR", to_amount: 1.2, to_currency: "USD", exchange_rate: 0.012,
        date: "2026-12-10", category: "Transfer", description: "FX", note: "",
      };
    }
    return null;
  },
  list: async (table) => {
    if (table === "transactions") {
      return Array.from({ length: mockState.syncTxCount }, (_, i) => ({
        id: TX_ID, user_id: USER_ID, account_id: ACC_A, type: "expense", amount: 10 + i, currency: "INR",
        category: "Food", description: `Lunch item ${i} with enough padding to compress`, date: "2026-12-10",
      }));
    }
    return [];
  },
  listImportBatches: async () => [],
  listAuditLogs: async () => [{ id: "aud-1", event_type: "login_success", metadata: {}, created_at: "2026-12-25T10:00:00Z" }],
  listNetWorthSnapshots: async () => [],
  upsertNetWorthSnapshot: async (_userId, row) => ({ id: "nw-1", ...row }),
  upsertProfile: async (userId, patch) => ({ id: userId, ...patch }),
  listDuePaymentsForDue: async () => (mockState.dueHasPayments ? [{ id: "p1", amount: 100 }] : []),
  findProfile: async () => ({ id: USER_ID, full_name: "Alice", email: "a@b.com", phone_number: "+919999999999" }),
  insert: async (table, row) => ({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", ...row, table }),
  update: async (_table, id, patch) => ({ id, ...patch }),
  rpc: async (name, params) => {
    dbCalls.rpc.push({ name, params });
    if (name === "create_limited_goal") {
      if (mockState.goalLimitReached) throw new Error("PLAN_LIMIT_REACHED:3");
      return { id: "gggggggg-gggg-4ggg-8ggg-gggggggggggg", name: params.p_name, currency: params.p_currency };
    }
    if (name === "mutate_financial_transaction") return { id: params.p_transaction_id, ...params.p_row };
    return false;
  },
};

require.cache[require.resolve("../db")] = {
  id: require.resolve("../db"),
  filename: require.resolve("../db"),
  loaded: true,
  exports: mockDb,
};

const app = require("../core/app");
app.use("/api", require("../v1"));

const authToken = jwt.sign({ sub: USER_ID, ver: 0 }, process.env.JWT_SECRET, { expiresIn: "1h" });

async function withServer(fn) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("POST /api/dues succeeds without patch ReferenceError", async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/dues`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ person_name: "Maya", amount: 500, currency: "INR", direction: "i_owe", due_date: "2026-12-30" }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.person_name, "Maya");
  });
});

test("POST /api/goals uses atomic RPC and maps PLAN_LIMIT_REACHED to 403", async () => {
  await withServer(async (baseUrl) => {
    mockState.goalLimitReached = false;
    const ok = await fetch(`${baseUrl}/api/goals`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ name: "Emergency", target_amount: 10000, currency: "INR", target_date: "2027-06-01", priority: "essential" }),
    });
    assert.equal(ok.status, 200);

    mockState.goalLimitReached = true;
    const blocked = await fetch(`${baseUrl}/api/goals`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ name: "Vacation", target_amount: 5000, currency: "INR", target_date: "2027-06-01" }),
    });
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).code, "PLAN_LIMIT_REACHED");
  });
});

test("PUT /api/transactions/:id clears transfer fields when converted to expense", async () => {
  dbCalls.rpc.length = 0;
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/transactions/${TX_ID}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ type: "expense", amount: 120, date: "2026-12-11" }),
    });
    assert.equal(res.status, 200);
    const rpcCall = dbCalls.rpc.find((c) => c.name === "mutate_financial_transaction");
    assert.equal(rpcCall.params.p_row.to_account_id, null);
    assert.equal(rpcCall.params.p_row.to_amount, null);
    assert.equal(rpcCall.params.p_row.to_currency, null);
    assert.equal(rpcCall.params.p_row.exchange_rate, null);
  });
});

test("PUT /api/dues/:id blocks currency change when payments exist", async () => {
  mockState.dueHasPayments = true;
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/dues/${DUE_ID}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ currency: "USD" }),
    });
    assert.equal(res.status, 409);
  });
});

test("Generic /api/connected_sources is disabled and bad UUID returns 400", async () => {
  await withServer(async (baseUrl) => {
    const bypass = await fetch(`${baseUrl}/api/connected_sources`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ kind: "broker", provider: "groww", status: "connected" }),
    });
    assert.equal(bypass.status, 404);

    const badId = await fetch(`${baseUrl}/api/accounts/not-a-uuid`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    assert.equal(badId.status, 400);
  });
});

test("GET /api/auth/me avoids duplicate users lookup and reset confirm keys per token", async () => {
  dbCalls.byId = 0;
  await withServer(async (baseUrl) => {
    const me = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    assert.equal(me.status, 200);
    assert.equal(dbCalls.byId, 1);

    for (let i = 0; i < 6; i += 1) {
      const tok = `token-${i}-`.padEnd(43, "a");
      const res = await fetch(`${baseUrl}/api/auth/password-reset/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": "203.0.113.10" },
        body: JSON.stringify({ token: tok, password: "new-secure-password" }),
      });
      assert.equal(res.status, 400); // not 429 across distinct tokens
    }
  });
});

test("GET /api/sync returns gzip-compressed JSON when accepted", async () => {
  await withServer(async (baseUrl) => {
    const res = await new Promise((resolve, reject) => {
      const req = http.request(`${baseUrl}/api/sync`, {
        headers: { Authorization: `Bearer ${authToken}`, "Accept-Encoding": "gzip" },
      }, (incoming) => {
        const chunks = [];
        incoming.on("data", (c) => chunks.push(c));
        incoming.on("end", () => resolve({ status: incoming.statusCode, headers: incoming.headers, body: Buffer.concat(chunks) }));
      });
      req.on("error", reject);
      req.end();
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers["content-encoding"], "gzip");
    const parsed = JSON.parse(zlib.gunzipSync(res.body).toString("utf8"));
    assert.equal(parsed.transactions.length, 25);
  });
});

test("GET /api/sms/preview/latest and POST /api/sms/dismiss forward and validate payloads", async () => {
  const calls = [];
  const realFetch = global.fetch;
  await withServer(async (baseUrl) => {
    global.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.url;
      if (url.startsWith(baseUrl)) return realFetch(input, init);
      calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(init.body) : null });
      const payload = url.endsWith("/latest")
        ? { job_id: "j1", status: "none", processed: 0, total: 0, result: null, error: null, last_processed_timestamp: null }
        : { dismissed: 1 };
      return new Response(JSON.stringify(payload), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    try {
      const latest = await fetch(`${baseUrl}/api/sms/preview/latest`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      assert.equal(latest.status, 200);
      assert.ok(calls[0].url.endsWith("/api/sms/preview/latest"));

      const invalid = await fetch(`${baseUrl}/api/sms/dismiss`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ fingerprints: ["not-64-hex"] }),
      });
      assert.equal(invalid.status, 400);

      const fp = "a".repeat(64);
      const valid = await fetch(`${baseUrl}/api/sms/dismiss`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ fingerprints: [fp] }),
      });
      assert.equal(valid.status, 200);
      assert.deepEqual(await valid.json(), { dismissed: 1 });
      assert.deepEqual(calls[1].body, { fingerprints: [fp] });
    } finally {
      global.fetch = realFetch;
    }
  });
});

test("account deletion purger suppresses repeated transient DNS errors without crashing", async () => {
  const { purgeDueAccounts } = require("../service/account-deletion.service");
  let attempts = 0;
  mockDb.purgeDueAccounts = async () => {
    attempts += 1;
    if (attempts <= 2) {
      const err = new Error("Supabase unreachable [ENOTFOUND yrqyzbejhihlrsnsonyq.supabase.co]: check DNS/internet connectivity");
      err.isTransientNetwork = true;
      throw err;
    }
    return 0;
  };
  const warnings = [];
  const origWarn = console.warn;
  const origError = console.error;
  const errors = [];
  console.warn = (...args) => warnings.push(args.join(" "));
  console.error = (...args) => errors.push(args.join(" "));
  try {
    assert.equal(await purgeDueAccounts(), false);
    assert.equal(await purgeDueAccounts(), false);
    assert.equal(await purgeDueAccounts(), true);
    assert.equal(errors.length, 0);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /No account deletion was triggered/);
  } finally {
    console.warn = origWarn;
    console.error = origError;
  }
});

test("sanitizeServerError hides internal schema details and preserves domain errors", () => {
  const { sanitizeServerError } = require("../core/errors");
  const origErr = console.error;
  console.error = () => {};
  try {
    const leaked = sanitizeServerError(new Error('column profiles.theme does not exist'));
    assert.equal(leaked, "An unexpected server error occurred. Please try again.");
    const domain = sanitizeServerError(new Error("Enter an amount greater than zero."));
    assert.equal(domain, "Enter an amount greater than zero.");
  } finally {
    console.error = origErr;
  }
});

test("POST /api/auth/logout-all increments token version and GET /api/security/audit-logs returns logs", async () => {
  await withServer(async (baseUrl) => {
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout-all`, {
      method: "POST",
      headers: { Authorization: `Bearer ${authToken}` },
    });
    assert.equal(logoutRes.status, 200);
    assert.deepEqual(await logoutRes.json(), { ok: true });

    const logsRes = await fetch(`${baseUrl}/api/security/audit-logs`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    assert.equal(logsRes.status, 200);
    const logs = await logsRes.json();
    assert.equal(logs.length, 1);
    assert.equal(logs[0].event_type, "login_success");
  });
});

test("POST /api/backup/export and POST /api/backup/restore support passphrase encryption & checksum verification", async () => {
  await withServer(async (baseUrl) => {
    const expRes = await fetch(`${baseUrl}/api/backup/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ passphrase: "strong-test-passphrase" }),
    });
    assert.equal(expRes.status, 200);
    const envelope = await expRes.json();
    assert.equal(envelope.encrypted, true);
    assert.equal(typeof envelope.checksum, "string");

    // Wrong passphrase rejected
    const badRes = await fetch(`${baseUrl}/api/backup/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ backup: envelope, passphrase: "wrong-password", confirm: false }),
    });
    assert.equal(badRes.status, 400);

    // Valid passphrase preview succeeds cleanly
    const previewRes = await fetch(`${baseUrl}/api/backup/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ backup: envelope, passphrase: "strong-test-passphrase", confirm: false }),
    });
    assert.equal(previewRes.status, 200);
    const preview = await previewRes.json();
    assert.equal(preview.preview, true);

    // Tampered checksum rejected
    const tampered = { ...envelope, checksum: "0".repeat(64) };
    const tamperRes = await fetch(`${baseUrl}/api/backup/restore`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ backup: tampered, passphrase: "strong-test-passphrase", confirm: false }),
    });
    assert.equal(tamperRes.status, 400);
  });
});

test("POST /api/transactions/check-duplicate and POST /api/net-worth/snapshots validate and return results", async () => {
  await withServer(async (baseUrl) => {
    const dupRes = await fetch(`${baseUrl}/api/transactions/check-duplicate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ amount: 12, type: "expense", date: "2026-12-10", description: "Lunch" }),
    });
    assert.equal(dupRes.status, 200);
    const dupJson = await dupRes.json();
    assert.ok(Array.isArray(dupJson.potentialDuplicates));
    assert.ok(dupJson.potentialDuplicates.length >= 1);

    const snapRes = await fetch(`${baseUrl}/api/net-worth/snapshots`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ snapshot_date: "2026-12-25", currency: "INR", total_assets: 100000, total_liabilities: 20000, net_worth: 80000 }),
    });
    assert.equal(snapRes.status, 200);
  });
});

test("POST /api/auth/register signs in immediately without email verification and verification routes are removed", async () => {
  const savedFindUserByEmail = mockDb.findUserByEmail;
  const savedCreateUser = mockDb.createUser;
  const savedSaveSubscription = mockDb.saveSubscription;
  let createdRow = null;

  mockDb.findUserByEmail = async (email) => (email === "new@example.com" ? createdRow : null);
  mockDb.createUser = async (row) => {
    createdRow = { id: "77777777-7777-4777-8777-777777777777", ...row, email_verified_at: null };
    return createdRow;
  };
  mockDb.saveSubscription = async (userId, patch) => ({ user_id: userId, ...patch });

  try {
    await withServer(async (baseUrl) => {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: "New User",
          phone: "+919876543210",
          email: "new@example.com",
          password: "strong-password-123",
          currency: "INR",
        }),
      });
      assert.equal(regRes.status, 201);
      const regBody = await regRes.json();
      assert.equal(typeof regBody.token, "string");
      assert.equal(regBody.verificationRequired, undefined);
      assert.equal(regBody.user.email, "new@example.com");
      assert.equal(createdRow.email_verification_token_hash, undefined);
      assert.equal(createdRow.email_verification_expires_at, undefined);

      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "new@example.com", password: "strong-password-123" }),
      });
      assert.equal(loginRes.status, 200);
      assert.equal(typeof (await loginRes.json()).token, "string");

      const resendRes = await fetch(`${baseUrl}/api/auth/verification/resend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "new@example.com" }),
      });
      assert.equal(resendRes.status, 404);

      const verifyRes = await fetch(`${baseUrl}/api/auth/verify-email?token=${"a".repeat(43)}`);
      assert.equal(verifyRes.status, 404);
    });
  } finally {
    mockDb.findUserByEmail = savedFindUserByEmail;
    mockDb.createUser = savedCreateUser;
    mockDb.saveSubscription = savedSaveSubscription;
  }
});
