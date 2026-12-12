import AsyncStorage from "@react-native-async-storage/async-storage";
import * as BackgroundFetch from "expo-background-fetch";
import * as TaskManager from "expo-task-manager";

const SMS_BACKGROUND_JOBS_KEY = "finsight.sms.background-jobs.v1";
const SMS_PENDING_REVIEW_KEY = "finsight.sms.pending-review.v1";
export const SMS_PREVIEW_BACKGROUND_TASK = "finsight-sms-preview-status";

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

export async function saveSmsBackgroundJob(jobId: string): Promise<void> {
  const jobs = await getSmsBackgroundJobs();
  if (!jobs.some((job) => job.jobId === jobId)) {
    jobs.push({ jobId, createdAt: Date.now() });
    await AsyncStorage.setItem(SMS_BACKGROUND_JOBS_KEY, JSON.stringify(jobs));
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
}

export async function clearSmsBackgroundJobs(): Promise<void> {
  await AsyncStorage.removeItem(SMS_BACKGROUND_JOBS_KEY);
  await AsyncStorage.removeItem(SMS_PENDING_REVIEW_KEY);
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
