// ============================================================
// REST client — the ONLY bridge between the React Native / Web app
// (frontend) and the Express API (backend/server.js).
//   Set EXPO_PUBLIC_API_URL in app/.env.local, e.g.
//     EXPO_PUBLIC_API_URL=http://192.168.1.5:4000   (LAN device)
//     EXPO_PUBLIC_API_URL=http://localhost:4000     (web sim)
// ============================================================

import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { NativeModules, Platform } from "react-native";
import { injectWebPreconnect } from "./webScheduling";
import { clearSmsBackgroundJobs } from "./smsBackgroundState";

export const API_URL = (process.env.EXPO_PUBLIC_API_URL || "").replace(/\/+$/, "");
export const isApiConfigured = Boolean(API_URL);
if (API_URL) injectWebPreconnect(API_URL);

type IosSmsBridgeNative = {
  configureAuth(apiBaseUrl: string, authToken: string): Promise<boolean>;
  clearAuth(): Promise<boolean>;
};
const IosSmsBridge = NativeModules.IosSmsBridge as IosSmsBridgeNative | undefined;

function syncIosShortcutAuth(token: string | null) {
  if (Platform.OS !== "ios" || !IosSmsBridge) return;
  if (token && API_URL) void IosSmsBridge.configureAuth(API_URL, token).catch(() => {});
  else void IosSmsBridge.clearAuth().catch(() => {});
}

const TOKEN_KEY = "finsight.api.token";
const WORKSPACE_CACHE_KEY = "finsight.api.workspace.v1";
let tokenCache: string | null | undefined;

export interface SubscriptionPlan {
  id: "free" | "plus" | "pro";
  name: string;
  price: number;
  currency: string;
  interval: string;
  description: string;
  limits: { accounts: number | null; goals: number | null };
  features: string[];
}

export interface SubscriptionRecord {
  user_id?: string;
  plan: SubscriptionPlan["id"];
  status: string;
  billing_cycle: string;
  current_period_end: string | null;
  plan_details?: SubscriptionPlan;
}

export interface SourceCatalogueEntry {
  provider: string;
  label: string;
  desc: string;
  active: boolean;
}

export interface SourceCatalogue {
  brokers: SourceCatalogueEntry[];
  cards: SourceCatalogueEntry[];
}

async function storage() { return AsyncStorage; }

export async function getAuthToken(): Promise<string | null> {
  if (tokenCache !== undefined) return tokenCache;
  if (Platform.OS !== "web") {
    try {
      const secureVal = await SecureStore.getItemAsync(TOKEN_KEY);
      if (secureVal) {
        tokenCache = secureVal;
        syncIosShortcutAuth(tokenCache);
        return tokenCache;
      }
      // Migrate legacy token from AsyncStorage to hardware-backed SecureStore
      const legacy = await AsyncStorage.getItem(TOKEN_KEY);
      if (legacy) {
        await SecureStore.setItemAsync(TOKEN_KEY, legacy);
        await AsyncStorage.removeItem(TOKEN_KEY);
        tokenCache = legacy;
        syncIosShortcutAuth(tokenCache);
        return tokenCache;
      }
      tokenCache = null;
      return null;
    } catch {
      // Fallback to AsyncStorage only if SecureStore is unavailable on a specific runtime
    }
  }
  const s = await storage();
  tokenCache = s ? await s.getItem(TOKEN_KEY) : null;
  if (tokenCache) syncIosShortcutAuth(tokenCache);
  return tokenCache;
}
export async function setAuthToken(token: string | null) {
  tokenCache = token;
  syncIosShortcutAuth(token);
  if (Platform.OS !== "web") {
    try {
      if (token) await SecureStore.setItemAsync(TOKEN_KEY, token);
      else await SecureStore.deleteItemAsync(TOKEN_KEY);
      await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
      return;
    } catch {
      // Fall through to AsyncStorage if SecureStore is unavailable
    }
  }
  const s = await storage();
  if (!s) return;
  if (token) await s.setItem(TOKEN_KEY, token);
  else await s.removeItem(TOKEN_KEY);
}

async function request<T = any>(path: string, options: { method?: string; body?: any; priority?: "high" | "auto" | "low" } = {}): Promise<T> {
  if (!isApiConfigured) throw new Error("API URL is not configured (EXPO_PUBLIC_API_URL).");
  let res: Response;
  try {
    const token = await getAuthToken();
    const fetchInit: RequestInit & { priority?: "high" | "auto" | "low" } = {
      method: options.method || "GET",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      ...(options.priority ? { priority: options.priority } : {}),
    };
    res = await fetch(`${API_URL}${path}`, fetchInit);
  } catch (error) {
    const reason = error instanceof Error && error.message ? ` (${error.message})` : "";
    throw new Error(`Cannot connect to the FinSight backend at ${API_URL || "(not configured)"}${reason}. Check your internet connection and verify EXPO_PUBLIC_API_URL.`);
  }
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* non-json error page */ }
  if (!res.ok) {
    const error: any = new Error((json && json.error) || `Server error ${res.status}`);
    error.status = res.status;
    error.code = json?.code;
    error.retryAfterSeconds = Number(res.headers.get("retry-after")) || undefined;
    throw error;
  }
  return json as T;
}

// ---------- health ----------
export const apiHealth = () => request<{ ok: boolean; storage: string; time: string }>("/api/health");
export const apiHealthSms = () => request<{ ok: boolean; service: string }>("/api/health/sms");

// ---------- auth ----------
export interface AuthUser { id: string; fullName: string; email: string; phone: string }
export async function apiRegister(fullName: string, phone: string, email: string, password: string, currency = "INR") {
  const json = await request<{ token?: string; user?: AuthUser; verificationRequired?: boolean }>("/api/auth/register", { method: "POST", body: { fullName, phone, email, password, currency } });
  if (json.token) {
    await AsyncStorage.removeItem(WORKSPACE_CACHE_KEY);
    await clearSmsBackgroundJobs();
    await setAuthToken(json.token);
  }
  return { user: json.user, verificationRequired: Boolean(json.verificationRequired) };
}
export async function apiLogin(email: string, password: string) {
  const json = await request<{ token: string; user: AuthUser }>("/api/auth/login", { method: "POST", body: { email, password } });
  await AsyncStorage.removeItem(WORKSPACE_CACHE_KEY);
  await clearSmsBackgroundJobs();
  await setAuthToken(json.token);
  return json.user;
}
export const apiRequestPasswordReset = (email: string) =>
  request<{ ok: boolean }>("/api/auth/password-reset/request", { method: "POST", body: { email } });
export const apiResendVerification = (email: string) =>
  request<{ ok: boolean }>("/api/auth/verification/resend", { method: "POST", body: { email } });
export async function apiMe() {
  return request<AuthUser | null>("/api/auth/me");
}
export async function apiLogout() {
  await setAuthToken(null);
  await AsyncStorage.removeItem(WORKSPACE_CACHE_KEY);
  await clearSmsBackgroundJobs();
}
export async function apiDeleteAccount() {
  const result = await request<{ ok: boolean; deletionScheduledAt: string; recoveryDays: number }>("/api/account", { method: "DELETE" });
  await clearSmsBackgroundJobs();
  await setAuthToken(null);
  await AsyncStorage.removeItem(WORKSPACE_CACHE_KEY);
  return result;
}
export const apiCancelAccountDeletion = () =>
  request<{ ok: boolean }>("/api/account-deletion/cancel", { method: "POST" });

// ---------- workspace sync ----------
export interface SyncPayload {
  profile: any;
  accounts: any[];
  transactions: any[];
  dues: any[];
  investments: any[];
  goals: any[];
  bills: any[];
  categories: any[];
  budgets: any[];
  duePayments: any[];
  billPayments: any[];
  billOccurrences: any[];
  invTx: any[];
  goalContributions: any[];
  connectedSources: any[];
  reconciliations?: any[];
  exchangeRates?: any[];
  importBatches?: any[];
  netWorthSnapshots?: any[];
  storage: string;
  offline?: boolean;
}
export async function apiSync() {
  try {
    const payload = await request<SyncPayload>("/api/sync");
    payload.offline = false;
    await AsyncStorage.setItem(WORKSPACE_CACHE_KEY, JSON.stringify(payload));
    return payload;
  } catch (error) {
    if ((error as any)?.status && Number((error as any).status) < 500) throw error;
    const cached = await AsyncStorage.getItem(WORKSPACE_CACHE_KEY);
    if (!cached) throw error;
    try { return { ...(JSON.parse(cached) as SyncPayload), offline: true, storage: "cached-read-only" }; }
    catch { throw error; }
  }
}
export async function apiCachedWorkspace() {
  const cached = await AsyncStorage.getItem(WORKSPACE_CACHE_KEY);
  if (!cached) return null;
  try { return { ...(JSON.parse(cached) as SyncPayload), offline: true, storage: "cached-read-only" }; }
  catch { return null; }
}

export interface TransactionPageFilters {
  page: number; limit?: number; startDate?: string; endDate?: string; type?: string; category?: string;
  source?: string; status?: string; tag?: string; merchant?: string; accountId?: string; search?: string;
}
export interface TransactionPage { data: any[]; total: number; page: number; limit: number; hasMore: boolean }
export const apiTransactionPage = (filters: TransactionPageFilters, options?: { priority?: "high" | "auto" | "low" }) => {
  const query = Object.entries(filters).filter(([, value]) => value !== undefined && value !== "")
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`).join("&");
  return request<TransactionPage>(`/api/transactions/page?${query}`, { priority: options?.priority });
};
export const apiPrefetchTransactionPage = () => apiTransactionPage({ page: 1, limit: 40 }, { priority: "low" });
export const apiPrefetchSubscriptionPlans = () => request<SubscriptionPlan[]>("/api/subscription/plans", { priority: "low" });

export interface SmsInboxMessage { id: string; sender: string; body: string; timestamp: number; timezone_offset_minutes?: number }
export interface SmsCandidate { fingerprint: string; amount: number; currency: string; type: "income" | "expense"; category: string; description: string; date: string; institution_name?: string; account_mask?: string; instrument_type?: "bank" | "credit" | "cash"; account_id?: string | null }
export interface SmsPreview { scanned: number; duplicates: number; ignored: number; retryable?: number; errors?: string[]; candidates: SmsCandidate[] }
export interface SmsPreviewJob { job_id: string; status: "queued" | "running" | "completed" | "failed"; processed: number; total: number; result?: SmsPreview | null; error?: string | null }
export interface LatestSmsPreviewJob { job_id: string | null; status: "queued" | "running" | "completed" | "failed" | "none"; processed: number; total: number; result?: SmsPreview | null; error?: string | null; last_processed_timestamp?: number | null }
export interface SmsImportSummary { imported: number; duplicates: number; created_accounts: Array<{ id: string; name: string; currency: string }>; errors: Array<{ fingerprint: string; error: string }>; historyWarning?: string }
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export async function apiPreviewSms(
  messages: SmsInboxMessage[],
  onProgress?: (processed: number, total: number, backgroundNotificationsAvailable?: boolean) => void,
  onJobStarted?: (jobId: string) => Promise<void> | void,
  signal?: AbortSignal,
): Promise<SmsPreview> {
  const job = await request<Pick<SmsPreviewJob, "job_id" | "status" | "total">>("/api/sms/preview", { method: "POST", body: { messages } });
  await onJobStarted?.(job.job_id);
  onProgress?.(0, job.total);
  return apiWaitForSmsPreview(job.job_id, job.total, onProgress, signal, job.status === "completed" ? 0 : 1500);
}

export function apiGetSmsPreviewJob(jobId: string): Promise<SmsPreviewJob> {
  return request<SmsPreviewJob>(`/api/sms/preview/${encodeURIComponent(jobId)}`);
}

export function apiRetrySmsPreviewJob(jobId: string): Promise<{ job_id: string; status: string }> {
  return request<{ job_id: string; status: string }>(`/api/sms/preview/${encodeURIComponent(jobId)}/retry`, { method: "POST" });
}

export function apiGetLatestSmsPreview(): Promise<LatestSmsPreviewJob> {
  return request<LatestSmsPreviewJob>("/api/sms/preview/latest");
}

export function apiDismissSmsCandidates(fingerprints: string[]): Promise<{ dismissed: number }> {
  return request<{ dismissed: number }>("/api/sms/dismiss", { method: "POST", body: { fingerprints } });
}

function abortError() {
  return Object.assign(new Error("Polling aborted"), { name: "AbortError" });
}

export async function apiWaitForSmsPreview(
  jobId: string,
  total: number,
  onProgress?: (processed: number, total: number, backgroundNotificationsAvailable?: boolean) => void,
  signal?: AbortSignal,
  initialDelayMs = 800,
): Promise<SmsPreview> {
  const deadline = Date.now() + 15 * 60 * 1000;
  let pollDelay = initialDelayMs;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw abortError();
    if (pollDelay > 0) await sleep(pollDelay);
    if (signal?.aborted) throw abortError();
    let status: SmsPreviewJob;
    try {
      status = await apiGetSmsPreviewJob(jobId);
    } catch (error: any) {
      const statusCode = error?.status;
      if ([400, 401, 403, 404].includes(statusCode)) throw error;
      pollDelay = Math.min(15000, Math.max(error?.retryAfterSeconds ? error.retryAfterSeconds * 1000 : 0, Math.max(1500, pollDelay) * 2));
      onProgress?.(0, total);
      continue;
    }
    pollDelay = 1200;
    onProgress?.(status.processed, status.total);
    if (status.status === "failed") throw new Error(status.error || "SMS preview failed. Please try again.");
    if (status.status === "completed") {
      if (!status.result) throw new Error("SMS preview completed without a result. Please try again.");
      return status.result;
    }
  }
  throw new Error("SMS parsing is still running but taking longer than 15 minutes. Open the app shortly to view persisted results.");
}
export const apiCommitSms = (transactions: SmsCandidate[]) =>
  request<SmsImportSummary>("/api/sms/commit", { method: "POST", body: { transactions } });

export interface CsvTransaction {
  fingerprint: string;
  row_number?: number;
  account_id: string;
  to_account_id?: string;
  amount: number;
  currency: string;
  to_amount?: number;
  to_currency?: string;
  exchange_rate?: number;
  type: "income" | "expense" | "transfer";
  category: string;
  description: string;
  note?: string;
  date: string;
}
export interface CsvImportSummary {
  imported: number;
  duplicates: number;
  errors: Array<{ row: number; error: string }>;
  historyWarning?: string;
}
export async function apiImportTransactions(transactions: CsvTransaction[], fileName?: string): Promise<CsvImportSummary> {
  let imported = 0;
  let duplicates = 0;
  const errors: Array<{ row: number; error: string }> = [];
  let historyWarning: string | undefined;

  // Backend accepts up to 500 transactions per request
  for (let i = 0; i < transactions.length; i += 500) {
    const chunk = transactions.slice(i, i + 500);
    const res = await request<CsvImportSummary>("/api/transactions/import", {
      method: "POST",
      body: { transactions: chunk, ...(fileName ? { file_name: fileName } : {}) },
    });
    imported += Number(res.imported || 0);
    duplicates += Number(res.duplicates || 0);
    if (Array.isArray(res.errors)) errors.push(...res.errors);
    if (res.historyWarning) historyWarning = res.historyWarning;
  }
  return { imported, duplicates, errors, historyWarning };
}

// ---------- generic entity helpers ----------
export const apiCreate = (entity: string, body: any) => request(`/api/${entity}`, { method: "POST", body });
export const apiUpdate = (entity: string, id: string, patch: any) => request(`/api/${entity}/${id}`, { method: "PUT", body: patch });
export const apiDelete = (entity: string, id: string) => request(`/api/${entity}/${id}`, { method: "DELETE" });
export const apiList = (entity: string) => request<any[]>(`/api/${entity}`);
export const apiPayBill = (id: string, input: { due_date: string; amount: number; paid_on: string; create_expense: boolean; idempotency_key: string }) =>
  request(`/api/bills/${id}/pay`, { method: "POST", body: input });
export const apiRecordInvestmentTransaction = (id: string, input: { type: string; amount: number; currency: string; date: string; note?: string }) =>
  request(`/api/investments/${id}/transactions`, { method: "POST", body: input });
export const apiSkipBill = (id: string, due_date: string) => request(`/api/bills/${id}/skip`, { method: "POST", body: { due_date } });
export const apiReconcileAccount = (id: string, actual_balance: number, note: string) =>
  request(`/api/accounts/${id}/reconcile`, { method: "POST", body: { actual_balance, note } });

// ---------- profile ----------
export const apiUpdateProfile = (patch: {
  fullName?: string;
  currency?: string;
  monthlyIncome?: number;
  monthlyIncomeCurrency?: string;
  theme?: "dark" | "light";
  onboardingCompleted?: boolean;
  aiAssistantEnabled?: boolean;
  biometricLockEnabled?: boolean;
  privacyHideBalances?: boolean;
}) => request("/api/profile", { method: "PUT", body: patch });

export const apiLogoutAllDevices = () => request<{ ok: boolean }>("/api/auth/logout-all", { method: "POST" });
export const apiAuditLogs = () => request<Array<{ id: string; event_type: string; metadata: any; created_at: string }>>("/api/security/audit-logs");
export const apiCheckDuplicateTransaction = (input: { amount: number; type: string; date: string; account_id?: string; description?: string }) =>
  request<{ potentialDuplicates: any[] }>("/api/transactions/check-duplicate", { method: "POST", body: input });
export const apiSaveNetWorthSnapshot = (input: { snapshot_date: string; currency: string; total_assets: number; total_liabilities: number; net_worth: number; breakdown?: any }) =>
  request("/api/net-worth/snapshots", { method: "POST", body: input });

// ---------- AI Financial Assistant & Backup/Restore ----------
export interface AiAssistantResponse {
  intent: string;
  answer: string;
  facts: Array<{ label: string; value: string }>;
  currency: string;
  generatedAt: string;
  source: string;
}
export interface AiParsedTransaction {
  type: "expense" | "income" | "transfer";
  amount: number;
  currency: string;
  merchant: string;
  description: string;
  category: string;
  accountId: string | null;
  accountName: string | null;
  date: string;
  tags: string[];
  confidence: "high" | "partial";
}
export const apiAiAssistant = (question: string) =>
  request<AiAssistantResponse>("/api/ai/assistant", { method: "POST", body: { question } });
export const apiAiParseTransaction = (text: string) =>
  request<{ suggestion: AiParsedTransaction; requiresConfirmation: boolean }>("/api/ai/parse-transaction", { method: "POST", body: { text } });

export const apiBackupExport = (passphrase = "") =>
  request<any>("/api/backup/export", { method: "POST", body: { passphrase } });
export const apiBackupRestore = (backup: any, passphrase = "", confirm = false) =>
  request<any>("/api/backup/restore", { method: "POST", body: { backup, passphrase, confirm } });

export const apiSourceCatalogue = () => request<SourceCatalogue>("/api/sources/catalogue");
export const apiConnectSource = (kind: "broker" | "card", provider: string, label?: string, apiKey?: string) =>
  request<{ ok: boolean; row: any; importResult: any }>("/api/sources/connect", { method: "POST", body: { kind, provider, label, apiKey } });
export const apiDisconnectSource = (id: string) =>
  request<{ ok: boolean }>(`/api/sources/${encodeURIComponent(id)}`, { method: "DELETE" });

export const apiSubscriptionPlans = () => request<SubscriptionPlan[]>("/api/subscription/plans");
export const apiGetSubscription = () => request<SubscriptionRecord>("/api/subscription");
export const apiSetSubscription = (plan: SubscriptionPlan["id"]) => request<SubscriptionRecord>("/api/subscription", { method: "PUT", body: { plan } });

export const apiContributeGoal = (id: string, amount: number, note = "", date?: string) =>
  request(`/api/goals/${id}/contribute`, { method: "POST", body: { amount, note, ...(date ? { date } : {}) } });
