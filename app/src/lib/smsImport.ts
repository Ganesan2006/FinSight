import { NativeModules, PermissionsAndroid, Platform } from "react-native";
import * as BackgroundFetch from "expo-background-fetch";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { API_URL, apiPreviewSms, getAuthToken } from "./restClient";
import type { SmsInboxMessage, SmsPreview } from "./restClient";
import { removeSmsBackgroundJob, saveSmsBackgroundJob, SMS_PREVIEW_BACKGROUND_TASK } from "./smsBackgroundState";
import "./smsBackgroundTask";

type SmsBatchResult = {
  messages: SmsInboxMessage[];
  scannedRaw: number;
  hasMore: boolean;
  nextBeforeTimestamp: number | null;
};

type SmsReaderNative = {
  readRecent(limit: number): Promise<SmsInboxMessage[]>;
  readBatch?(
    limit: number,
    beforeTimestamp: number,
    afterTimestamp: number,
    filterTransactions: boolean,
    maxRawScan: number,
  ): Promise<SmsBatchResult>;
};

const SmsReader = NativeModules.SmsReader as SmsReaderNative | undefined;

export interface SmsScanResult extends SmsPreview {
  scannedRaw?: number;
  hasMore?: boolean;
  nextBeforeTimestamp?: number | null;
}

async function prepareLocalSmsNotifications(): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  try {
    await Notifications.setNotificationChannelAsync("sms-import", {
      name: "SMS import updates",
      importance: Notifications.AndroidImportance.DEFAULT,
    });
    const current = await Notifications.getPermissionsAsync();
    const permission = current.granted ? current : await Notifications.requestPermissionsAsync();
    if (!permission.granted) return false;
    // Register Expo BackgroundFetch as secondary backup alongside native WorkManager.
    const status = await BackgroundFetch.getStatusAsync();
    if (status === BackgroundFetch.BackgroundFetchStatus.Available && !(await TaskManager.isTaskRegisteredAsync(SMS_PREVIEW_BACKGROUND_TASK))) {
      await BackgroundFetch.registerTaskAsync(SMS_PREVIEW_BACKGROUND_TASK, {
        minimumInterval: 15 * 60,
        stopOnTerminate: false,
        startOnBoot: true,
      });
    }
    return true;
  } catch (error) {
    console.warn("Could not enable background SMS completion notifications", error);
    return false;
  }
}

export async function previewRecentSms(
  onProgress?: (processed: number, total: number, backgroundNotificationsAvailable?: boolean) => void,
  signal?: AbortSignal,
  options?: { beforeTimestamp?: number },
): Promise<SmsScanResult> {
  if (Platform.OS !== "android") throw new Error("SMS import is available on Android only.");
  if (!SmsReader) throw new Error("The Android SMS module is missing. Rebuild the app with `npx expo run:android`.");
  const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS, {
    title: "Import payment messages",
    message: "Finance Copilot scans recent SMS messages on your device using regex, sends up to 100 matching alerts per batch through your signed-in backend, and never stores raw SMS text in the ledger.",
    buttonPositive: "Allow",
    buttonNegative: "Cancel",
  });
  if (permission !== PermissionsAndroid.RESULTS.GRANTED) throw new Error("SMS read permission was not granted.");
  const backgroundNotificationsAvailable = await prepareLocalSmsNotifications();

  const beforeTs = options?.beforeTimestamp ?? 0;
  let batchMeta: SmsBatchResult;
  if (SmsReader.readBatch) {
    batchMeta = await SmsReader.readBatch(100, beforeTs, 0, true, 2500);
  } else {
    const legacy = await SmsReader.readRecent(100);
    batchMeta = { messages: legacy, scannedRaw: legacy.length, hasMore: false, nextBeforeTimestamp: null };
  }

  if (!batchMeta.messages.length) {
    return {
      scanned: 0,
      duplicates: 0,
      ignored: batchMeta.scannedRaw,
      candidates: [],
      scannedRaw: batchMeta.scannedRaw,
      hasMore: batchMeta.hasMore,
      nextBeforeTimestamp: batchMeta.nextBeforeTimestamp,
    };
  }

  const messages = batchMeta.messages.map((message) => ({
    ...message,
    timezone_offset_minutes: -new Date(message.timestamp).getTimezoneOffset(),
  }));

  let jobId: string | undefined;
  let preserveForBackground = false;
  try {
    const preview = await apiPreviewSms(
      messages,
      (processed, total) => onProgress?.(processed, total, backgroundNotificationsAvailable),
      async (startedJobId) => {
        jobId = startedJobId;
        const token = await getAuthToken();
        await saveSmsBackgroundJob(startedJobId, { apiUrl: API_URL, authToken: token });
      },
      signal,
    );
    return {
      ...preview,
      scannedRaw: batchMeta.scannedRaw,
      hasMore: batchMeta.hasMore,
      nextBeforeTimestamp: batchMeta.nextBeforeTimestamp,
    };
  } catch (error: any) {
    if (jobId && [400, 401, 403, 404].includes(error?.status)) await removeSmsBackgroundJob(jobId);
    else preserveForBackground = Boolean(jobId);
    throw error;
  } finally {
    if (jobId && !preserveForBackground) await removeSmsBackgroundJob(jobId);
  }
}
