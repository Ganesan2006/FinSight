import AsyncStorage from "@react-native-async-storage/async-storage";
import { NativeModules, Platform } from "react-native";
import * as BackgroundFetch from "expo-background-fetch";
import * as TaskManager from "expo-task-manager";

const SMS_BACKGROUND_JOBS_KEY = "finsight.sms.background-jobs.v1";
const SMS_PENDING_REVIEW_KEY = "finsight.sms.pending-review.v1";
const SMS_LAST_TIMESTAMP_KEY = "finsight.sms.last-timestamp.v1";
export const SMS_PREVIEW_BACKGROUND_TASK = "finsight-sms-preview-status";

type SmsReaderBackgroundNative = {
  scheduleJobMonitor?(jobId: string, apiBaseUrl: string, authToken: string): Promise<boolean>;
  cancelJobMonitor?(jobId: string): Promise<boolean>;
  cancelAllJobMonitors?(): Promise<boolean>;
  consumeCompletedReviews?(): Promise<string>;
};

type IosSmsBridgeNative = {
  clearAuth?(): Promise<boolean>;
  consumePendingShortcutMessages?(): Promise<string>;
  getActiveShortcutJobIds?(): Promise<string[]>;
  removeShortcutJobId?(jobId: string): Promise<boolean>;
};

const SmsReaderNative = NativeModules.SmsReader as SmsReaderBackgroundNative | undefined;
const IosSmsBridge = NativeModules.IosSmsBridge as IosSmsBridgeNative | undefined;

export interface SmsBackgroundJob { jobId: string; createdAt: number }

export async function getSmsBackgroundJobs(): Promise<SmsBackgroundJob[]> {
  try {
    const value = await AsyncStorage.getItem(SMS_BACKGROUND_JOBS_KEY);
    const parsed = value ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item?.jobId === "string") : [];
  } catch {
    return [];
  }
}

export async function saveSmsBackgroundJob(
  jobId: string,
  auth?: { apiUrl: string; authToken: string | null },
): Promise<void> {
  const jobs = await getSmsBackgroundJobs();
  if (!jobs.some((job) => job.jobId === jobId)) {
    jobs.push({ jobId, createdAt: Date.now() });
    await AsyncStorage.setItem(SMS_BACKGROUND_JOBS_KEY, JSON.stringify(jobs));
  }
  if (Platform.OS === "android" && auth?.apiUrl && auth.authToken && SmsReaderNative?.scheduleJobMonitor) {
    try {
      await SmsReaderNative.scheduleJobMonitor(jobId, auth.apiUrl, auth.authToken);
    } catch { /* Fallback to foreground/BackgroundFetch if WorkManager enqueue fails. */ }
  }
}

export async function removeSmsBackgroundJob(jobId: string): Promise<void> {
  const jobs = await getSmsBackgroundJobs();
  const remaining = jobs.filter((job) => job.jobId !== jobId);
  if (remaining.length) await AsyncStorage.setItem(SMS_BACKGROUND_JOBS_KEY, JSON.stringify(remaining));
  else {
    await AsyncStorage.removeItem(SMS_BACKGROUND_JOBS_KEY);
    try {
      if (await TaskManager.isTaskRegisteredAsync(SMS_PREVIEW_BACKGROUND_TASK)) {
        await BackgroundFetch.unregisterTaskAsync(SMS_PREVIEW_BACKGROUND_TASK);
      }
    } catch { /* Notification cleanup must not block a completed SMS import. */ }
  }
  if (Platform.OS === "android") await SmsReaderNative?.cancelJobMonitor?.(jobId).catch(() => {});
  if (Platform.OS === "ios") await IosSmsBridge?.removeShortcutJobId?.(jobId).catch(() => {});
}

export async function clearSmsBackgroundJobs(): Promise<void> {
  await AsyncStorage.removeItem(SMS_BACKGROUND_JOBS_KEY);
  await AsyncStorage.removeItem(SMS_PENDING_REVIEW_KEY);
  await AsyncStorage.removeItem(SMS_LAST_TIMESTAMP_KEY);
  if (Platform.OS === "android") await SmsReaderNative?.cancelAllJobMonitors?.().catch(() => {});
  if (Platform.OS === "ios") await IosSmsBridge?.clearAuth?.().catch(() => {});
  try {
    if (await TaskManager.isTaskRegisteredAsync(SMS_PREVIEW_BACKGROUND_TASK)) {
      await BackgroundFetch.unregisterTaskAsync(SMS_PREVIEW_BACKGROUND_TASK);
    }
  } catch { /* Auth cleanup should succeed even if task cleanup fails. */ }
}

export async function saveSmsPendingReview(value: { jobId: string; result: unknown }): Promise<void> {
  await AsyncStorage.setItem(SMS_PENDING_REVIEW_KEY, JSON.stringify(value));
}

export async function getSmsPendingReview(): Promise<{ jobId: string; result: unknown } | null> {
  try {
    const value = await AsyncStorage.getItem(SMS_PENDING_REVIEW_KEY);
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

export async function clearSmsPendingReview(): Promise<void> {
  await AsyncStorage.removeItem(SMS_PENDING_REVIEW_KEY);
}

export async function getSmsLastTimestamp(): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(SMS_LAST_TIMESTAMP_KEY);
    const num = Number(raw || 0);
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

export async function saveSmsLastTimestamp(timestampMs: number): Promise<void> {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return;
  const current = await getSmsLastTimestamp();
  if (timestampMs > current) {
    await AsyncStorage.setItem(SMS_LAST_TIMESTAMP_KEY, String(Math.floor(timestampMs)));
  }
}

export async function consumeAndroidCompletedReviews(): Promise<Array<{ jobId: string; status: string; result?: unknown; error?: string | null }>> {
  if (Platform.OS !== "android" || !SmsReaderNative?.consumeCompletedReviews) return [];
  try {
    const raw = await SmsReaderNative.consumeCompletedReviews();
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function consumeIosShortcutMessages<T = unknown>(): Promise<T[]> {
  if (Platform.OS !== "ios" || !IosSmsBridge?.consumePendingShortcutMessages) return [];
  try {
    const raw = await IosSmsBridge.consumePendingShortcutMessages();
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function getIosShortcutJobIds(): Promise<string[]> {
  if (Platform.OS !== "ios" || !IosSmsBridge?.getActiveShortcutJobIds) return [];
  try {
    const ids = await IosSmsBridge.getActiveShortcutJobIds();
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string" && id.length > 0) : [];
  } catch {
    return [];
  }
}
