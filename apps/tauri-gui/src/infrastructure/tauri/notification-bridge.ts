/**
 * OS notification adapter over the official Tauri notification plugin
 * (`@tauri-apps/plugin-notification`; the main-webview capability grants
 * only notify + permission checks). Permission is asked once, lazily, on the
 * first delivery; a denial or a plugin failure makes delivery a no-op —
 * notifications are a convenience, never a gate. Callers check the
 * `systemNotifications` capability before using this.
 */

import {
  isPermissionGranted,
  requestPermission,
  sendNotification
} from "@tauri-apps/plugin-notification";
import type { AttentionNotification } from "../../domain/attention-notifications.js";

let permission: Promise<boolean> | null = null;

function ensurePermission(): Promise<boolean> {
  permission ??= (async () => {
    if (await isPermissionGranted()) return true;
    return (await requestPermission()) === "granted";
  })().catch(() => false);
  return permission;
}

export async function deliverSystemNotification(
  notification: AttentionNotification
): Promise<void> {
  if (!(await ensurePermission())) return;
  try {
    sendNotification({ title: notification.title, body: notification.body });
  } catch (error) {
    console.warn("[notifications] delivery failed", error);
  }
}
