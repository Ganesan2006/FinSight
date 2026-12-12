import * as BackgroundFetch from "expo-background-fetch";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";
import { apiGetSmsPreviewJob } from "./restClient";
import { getSmsBackgroundJobs, removeSmsBackgroundJob, saveSmsPendingReview, SMS_PREVIEW_BACKGROUND_TASK } from "./smsBackgroundState";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

TaskManager.defineTask(SMS_PREVIEW_BACKGROUND_TASK, async ({ error }) => {
  if (error) return BackgroundFetch.BackgroundFetchResult.Failed;
  const jobs = await getSmsBackgroundJobs();
  if (!jobs.length) return BackgroundFetch.BackgroundFetchResult.NoData;

  let completedAny = false;
  let failedAny = false;
  for (const job of jobs) {
    try {
      const state = await apiGetSmsPreviewJob(job.jobId);
      if (state.status !== "completed" && state.status !== "failed") continue;
      if (state.result) await saveSmsPendingReview({ jobId: job.jobId, result: state.result });

      try {
        const permission = await Notifications.getPermissionsAsync();
        if (permission.granted) {
          const retryable = state.result?.retryable || 0;
          const candidates = state.result?.candidates.length || 0;
          await Notifications.scheduleNotificationAsync({
            content: {
              title: state.status === "completed" ? "SMS scan complete" : "SMS scan needs attention",
              body: state.status === "failed"
                ? "Open Finance Copilot to check the scan and retry."
                : `${candidates} transaction${candidates === 1 ? "" : "s"} ready for review${retryable ? ` · ${retryable} need retry` : ""}. Open Settings → Data & privacy to review.`,
              data: { type: "sms_import_complete", job_id: job.jobId },
              ...(Platform.OS === "android" ? { channelId: "sms-import" } : {}),
            },
            trigger: null,
          });
        }
      } catch {
        // A notification permission or platform notification error must not keep a completed job queued forever.
      }
      await removeSmsBackgroundJob(job.jobId);
      completedAny = true;
    } catch (taskError: any) {
      if ([401, 403, 404].includes(taskError?.status)) {
        await removeSmsBackgroundJob(job.jobId);
      } else {
        failedAny = true;
      }
    }
  }

  if (failedAny) return BackgroundFetch.BackgroundFetchResult.Failed;
  return completedAny ? BackgroundFetch.BackgroundFetchResult.NewData : BackgroundFetch.BackgroundFetchResult.NoData;
});
