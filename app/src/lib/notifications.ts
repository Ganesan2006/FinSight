import { Platform } from "react-native";
import * as Notifications from "expo-notifications";

export interface BillReminderItem {
  id: string;
  name: string;
  amount: number;
  currency: string;
  date: string;
  status: string;
  reminderDays?: number;
}

export async function getNotificationPermissionStatus(): Promise<"granted" | "denied" | "undetermined" | "web"> {
  if (Platform.OS === "web") return "web";
  try {
    const current = await Notifications.getPermissionsAsync();
    return current.granted ? "granted" : current.canAskAgain ? "undetermined" : "denied";
  } catch {
    return "denied";
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("bill-reminders", {
        name: "Upcoming bill reminders",
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    const res = await Notifications.requestPermissionsAsync();
    return Boolean(res.granted);
  } catch {
    return false;
  }
}

/**
 * Schedules local reminders for upcoming unpaid bills only when notification permission
 * has already been granted by the user. Never forces permission prompts automatically.
 */
export async function syncLocalBillReminders(bills: BillReminderItem[]): Promise<number> {
  if (Platform.OS === "web") return 0;
  try {
    const perms = await Notifications.getPermissionsAsync();
    if (!perms.granted) return 0;

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("bill-reminders", {
        name: "Upcoming bill reminders",
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }

    const existing = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      existing
        .filter((item) => String(item.identifier || "").startsWith("bill-rem-"))
        .map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier).catch(() => {})),
    );

    const nowMs = Date.now();
    let scheduledCount = 0;
    for (const bill of bills) {
      if (String(bill.status || "").toLowerCase() === "paid" || !bill.date) continue;
      const dueMs = new Date(`${bill.date}T09:00:00`).getTime();
      if (Number.isNaN(dueMs)) continue;
      const leadDays = Math.max(0, Number(bill.reminderDays ?? 3));
      const fireMs = dueMs - leadDays * 86400000;
      if (fireMs <= nowMs + 60000) continue;

      await Notifications.scheduleNotificationAsync({
        identifier: `bill-rem-${bill.id}-${bill.date}`,
        content: {
          title: `Upcoming bill: ${bill.name}`,
          body: `${bill.currency} ${bill.amount.toLocaleString("en-IN")} is due on ${bill.date}.`,
          data: { billId: bill.id },
        },
        trigger: new Date(fireMs),
      });
      scheduledCount += 1;
    }
    return scheduledCount;
  } catch {
    return 0;
  }
}
