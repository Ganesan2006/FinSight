import { NativeModules, PermissionsAndroid, Platform } from "react-native";
import * as BackgroundFetch from "expo-background-fetch";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { apiPreviewSms } from "./restClient";
import type { SmsInboxMessage, SmsPreview } from "./restClient";
import { removeSmsBackgroundJob, saveSmsBackgroundJob, SMS_PREVIEW_BACKGROUND_TASK } from "./smsBackgroundState";
import "./smsBackgroundTask";

type SmsReaderNative = { readRecent(limit: number): Promise<SmsInboxMessage[]> };
const SmsReader = NativeModules.SmsReader as SmsReaderNative | undefined;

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
    const status = await BackgroundFetch.getStatusAsync();
    if (status !== BackgroundFetch.BackgroundFetchStatus.Available) return false;
    if (!(await TaskManager.isTaskRegisteredAsync(SMS_PREVIEW_BACKGROUND_TASK))) {
      await BackgroundFetch.registerTaskAsync(SMS_PREVIEW_BACKGROUND_TASK, {
        minimumInterval: 15 * 60,
        stopOnTerminate: false,
        startOnBoot: true,
      });
    }
    return await TaskManager.isTaskRegisteredAsync(SMS_PREVIEW_BACKGROUND_TASK);
  } catch (error) {
    // Keep the scan usable if local notifications or OS background scheduling are unavailable.
    console.warn("Could not enable background SMS completion notifications", error);
    return false;
  }
}

export async function previewRecentSms(onProgress?: (processed: number, total: number, backgroundNotificationsAvailable?: boolean) => void): Promise<SmsPreview> {
  if (Platform.OS !== "android") throw new Error("SMS import is available on Android only.");
  if (!SmsReader) throw new Error("The Android SMS module is missing. Rebuild the app with `npx expo run:android`.");
  const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS, {
    title: "Import payment messages",
    message: "Finance Copilot reads up to 100 recent SMS messages. Regex filters likely completed transactions before parsing. Message text is sent through your signed-in backend and is not saved in the ledger.",
    buttonPositive: "Allow",
    buttonNegative: "Cancel",
  });
  if (permission !== PermissionsAndroid.RESULTS.GRANTED) throw new Error("SMS read permission was not granted.");
  const backgroundNotificationsAvailable = await prepareLocalSmsNotifications();

  const messages = (await SmsReader.readRecent(100)).map((message) => ({
    ...message,
    timezone_offset_minutes: -new Date(message.timestamp).getTimezoneOffset(),
  }));
  let jobId: string | undefined;
  let preserveForBackground = false;
  try {
    return await apiPreviewSms(messages, (processed, total) => onProgress?.(processed, total, backgroundNotificationsAvailable), async (startedJobId) => {
      jobId = startedJobId;
      await saveSmsBackgroundJob(startedJobId);
    });
  } catch (error: any) {
    if (jobId && [400, 401, 403, 404].includes(error?.status)) await removeSmsBackgroundJob(jobId);
    else preserveForBackground = Boolean(jobId);
    throw error;
  } finally {
    // Successful foreground completion removes its monitor; timed-out/transient jobs stay
    // registered so Android can finish polling and post a local notification later.
    if (jobId && !preserveForBackground) await removeSmsBackgroundJob(jobId);
  }
}
