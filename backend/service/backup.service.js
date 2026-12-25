const crypto = require("crypto");
const db = require("../db");

const BACKUP_VERSION = 2;
const PBKDF2_ITERATIONS = 120000;

function canonicalChecksum(data) {
  const json = JSON.stringify(data);
  return crypto.createHash("sha256").update(json).digest("hex");
}

function encryptPayload(plaintextJson, passphrase) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(String(passphrase), salt, PBKDF2_ITERATIONS, 32, "sha256");
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintextJson, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    encrypted: true,
    kdf: "PBKDF2-SHA256",
    iterations: PBKDF2_ITERATIONS,
    cipher: "AES-256-GCM",
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ciphertext: encrypted.toString("base64"),
  };
}

function decryptPayload(envelope, passphrase) {
  if (!passphrase || typeof passphrase !== "string") {
    const err = new Error("Enter the backup passphrase to decrypt this backup.");
    err.status = 400;
    throw err;
  }
  try {
    const salt = Buffer.from(String(envelope.salt || ""), "base64");
    const iv = Buffer.from(String(envelope.iv || ""), "base64");
    const tag = Buffer.from(String(envelope.tag || ""), "base64");
    const ciphertext = Buffer.from(String(envelope.ciphertext || ""), "base64");
    const iterations = Number(envelope.iterations) || PBKDF2_ITERATIONS;
    const key = crypto.pbkdf2Sync(passphrase, salt, iterations, 32, "sha256");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    return JSON.parse(decrypted);
  } catch {
    const err = new Error("Incorrect passphrase or corrupted encrypted backup.");
    err.status = 400;
    throw err;
  }
}

async function exportBackupPayload(userId, passphrase = "") {
  const [profile, accounts, categories, transactions, dues, duePayments, investments, invTx, goals, goalContributions, bills, billPayments, budgets, exchangeRates, netWorthSnapshots] = await Promise.all([
    db.findProfile(userId),
    db.list("accounts", userId),
    db.list("categories", userId),
    db.list("transactions", userId),
    db.list("dues", userId),
    db.list("due_payments", userId),
    db.list("investments", userId),
    db.list("investment_transactions", userId),
    db.list("goals", userId),
    db.list("goal_contributions", userId),
    db.list("bills", userId),
    db.list("bill_payments", userId),
    db.list("budgets", userId),
    db.list("exchange_rates", userId),
    db.listNetWorthSnapshots(userId),
  ]);

  const data = {
    profile: profile ? {
      full_name: profile.full_name,
      currency: profile.currency,
      theme: profile.theme,
      monthly_income: profile.monthly_income,
      monthly_income_currency: profile.monthly_income_currency,
    } : null,
    accounts,
    categories,
    transactions,
    dues,
    duePayments,
    investments,
    invTx,
    goals,
    goalContributions,
    bills,
    billPayments,
    budgets,
    exchangeRates,
    netWorthSnapshots,
  };

  const exportedAt = new Date().toISOString();
  const checksum = canonicalChecksum(data);
  const envelope = {
    app: "FinSight",
    version: BACKUP_VERSION,
    exported_at: exportedAt,
    checksum,
  };

  const cleanPassphrase = String(passphrase || "").trim();
  if (cleanPassphrase) {
    if (cleanPassphrase.length < 6) {
      const err = new Error("Passphrase must be at least 6 characters.");
      err.status = 400;
      throw err;
    }
    return {
      ...envelope,
      ...encryptPayload(JSON.stringify(data), cleanPassphrase),
    };
  }

  return {
    ...envelope,
    encrypted: false,
    data,
  };
}

async function restoreBackupPayload(userId, rawEnvelope, passphrase = "", confirmRestore = false) {
  if (!rawEnvelope || typeof rawEnvelope !== "object") {
    const err = new Error("Invalid backup file format.");
    err.status = 400;
    throw err;
  }

  let data = rawEnvelope.data;
  if (rawEnvelope.encrypted) {
    data = decryptPayload(rawEnvelope, passphrase);
  }
  if (!data || typeof data !== "object") {
    const err = new Error("Backup contains no workspace data.");
    err.status = 400;
    throw err;
  }
  if (rawEnvelope.checksum) {
    const expected = canonicalChecksum(data);
    if (expected !== rawEnvelope.checksum) {
      const err = new Error("Backup integrity check failed. The file may be corrupted or modified.");
      err.status = 400;
      throw err;
    }
  }

  const accounts = Array.isArray(data.accounts) ? data.accounts : [];
  const categories = Array.isArray(data.categories) ? data.categories : [];
  const transactions = Array.isArray(data.transactions) ? data.transactions : [];
  const exchangeRates = Array.isArray(data.exchangeRates) ? data.exchangeRates : [];
  const dues = Array.isArray(data.dues) ? data.dues : [];
  const goals = Array.isArray(data.goals) ? data.goals : [];
  const bills = Array.isArray(data.bills) ? data.bills : [];
  const investments = Array.isArray(data.investments) ? data.investments : [];

  if (!confirmRestore) {
    return {
      preview: true,
      verified: Boolean(rawEnvelope.checksum),
      exportedAt: rawEnvelope.exported_at || null,
      counts: {
        accounts: accounts.length,
        transactions: transactions.length,
        categories: categories.length,
        dues: dues.length,
        goals: goals.length,
        bills: bills.length,
        investments: investments.length,
        exchangeRates: exchangeRates.length,
      },
    };
  }

  const [existingAccounts, existingCategories, existingTransactions, existingRates] = await Promise.all([
    db.list("accounts", userId),
    db.list("categories", userId),
    db.list("transactions", userId),
    db.list("exchange_rates", userId),
  ]);

  const accountIdMap = new Map();
  let accountsAdded = 0;
  for (const acc of accounts) {
    const name = String(acc?.name || "").trim().slice(0, 100);
    const type = ["bank", "cash", "credit"].includes(acc?.type) ? acc.type : "bank";
    const currency = /^[A-Z]{3}$/.test(String(acc?.currency || "").toUpperCase()) ? String(acc.currency).toUpperCase() : "INR";
    if (!name) continue;
    const match = existingAccounts.find(
      (e) => e.name.toLowerCase() === name.toLowerCase() && e.type === type && e.currency === currency && (e.account_mask || "") === (acc.account_mask || ""),
    );
    if (match) {
      if (acc.id) accountIdMap.set(acc.id, match.id);
      continue;
    }
    const created = await db.insert("accounts", {
      user_id: userId,
      name,
      type,
      balance: Number.isFinite(Number(acc.balance)) ? Number(acc.balance) : 0,
      currency,
      institution_name: acc.institution_name ? String(acc.institution_name).slice(0, 100) : null,
      account_mask: acc.account_mask && /^\d{4}$/.test(String(acc.account_mask)) ? String(acc.account_mask) : null,
    });
    existingAccounts.push(created);
    if (acc.id) accountIdMap.set(acc.id, created.id);
    accountsAdded += 1;
  }

  let categoriesAdded = 0;
  for (const cat of categories) {
    const name = String(cat?.name || "").trim().slice(0, 80);
    const type = ["expense", "income"].includes(cat?.type) ? cat.type : "expense";
    if (!name) continue;
    if (existingCategories.some((c) => c.name.toLowerCase() === name.toLowerCase() && c.type === type)) continue;
    const created = await db.insert("categories", {
      user_id: userId,
      name,
      type,
      budget_limit: Number(cat.budget_limit || 0) >= 0 ? Number(cat.budget_limit || 0) : 0,
    });
    existingCategories.push(created);
    categoriesAdded += 1;
  }

  let ratesAdded = 0;
  for (const r of exchangeRates) {
    const from = String(r?.from_currency || "").toUpperCase();
    const to = String(r?.to_currency || "").toUpperCase();
    const rate = Number(r?.rate);
    const eff = String(r?.effective_on || "").slice(0, 10);
    if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to) || from === to || !(rate > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(eff)) continue;
    if (existingRates.some((er) => er.from_currency === from && er.to_currency === to && String(er.effective_on).slice(0, 10) === eff)) continue;
    const created = await db.upsert("exchange_rates", { user_id: userId, from_currency: from, to_currency: to, rate, effective_on: eff }, "user_id,from_currency,to_currency,effective_on");
    existingRates.push(created);
    ratesAdded += 1;
  }

  const txSignature = (t) => `${t.account_id}|${t.type}|${Number(t.amount).toFixed(2)}|${String(t.date).slice(0, 10)}|${String(t.description || "").trim().toLowerCase()}`;
  const existingTxSigs = new Set(existingTransactions.map(txSignature));
  let transactionsAdded = 0;
  let duplicatesSkipped = 0;

  for (const tx of transactions) {
    const mappedAccountId = accountIdMap.get(tx.account_id) || (existingAccounts.some((a) => a.id === tx.account_id) ? tx.account_id : null);
    if (!mappedAccountId) continue;
    const mappedToAccountId = tx.type === "transfer" ? (accountIdMap.get(tx.to_account_id) || (existingAccounts.some((a) => a.id === tx.to_account_id) ? tx.to_account_id : null)) : null;
    if (tx.type === "transfer" && (!mappedToAccountId || mappedToAccountId === mappedAccountId)) continue;
    const amount = Number(tx.amount);
    const date = String(tx.date || "").slice(0, 10);
    if (!(amount > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !["income", "expense", "transfer"].includes(tx.type)) continue;

    const sig = txSignature({ account_id: mappedAccountId, type: tx.type, amount, date, description: tx.description });
    if (existingTxSigs.has(sig)) {
      duplicatesSkipped += 1;
      continue;
    }
    const fp = crypto.createHash("sha256").update(`${userId}:${sig}:${tx.id || ""}`).digest("hex");
    const targetAcc = mappedToAccountId ? existingAccounts.find((a) => a.id === mappedToAccountId) : null;
    const sourceAcc = existingAccounts.find((a) => a.id === mappedAccountId);
    if (!sourceAcc) continue;
    try {
      const inserted = await db.rpc("commit_csv_transaction_v2", {
        p_user_id: userId,
        p_fingerprint: fp,
        p_account_id: mappedAccountId,
        p_to_account_id: mappedToAccountId,
        p_amount: amount,
        p_currency: sourceAcc.currency,
        p_to_amount: tx.type === "transfer" ? Number(tx.to_amount || amount) : null,
        p_to_currency: targetAcc ? targetAcc.currency : null,
        p_exchange_rate: tx.type === "transfer" && targetAcc && targetAcc.currency !== sourceAcc.currency ? Number(tx.exchange_rate || 1) : null,
        p_type: tx.type,
        p_category: String(tx.category || "Other").slice(0, 100),
        p_description: String(tx.description || "Restored transaction").slice(0, 200),
        p_note: String(tx.note || "").slice(0, 1000),
        p_date: date,
      });
      if (inserted) {
        transactionsAdded += 1;
        existingTxSigs.add(sig);
      } else {
        duplicatesSkipped += 1;
      }
    } catch {
      duplicatesSkipped += 1;
    }
  }

  return {
    preview: false,
    verified: Boolean(rawEnvelope.checksum),
    accountsAdded,
    categoriesAdded,
    ratesAdded,
    transactionsAdded,
    duplicatesSkipped,
  };
}

module.exports = { exportBackupPayload, restoreBackupPayload };
