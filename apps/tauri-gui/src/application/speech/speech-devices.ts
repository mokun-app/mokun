/**
 * The audio devices the user picked for talk mode (client-local, like the Mac's dictation
 * input). `null` = the system default. The webview lists devices (`listAudioDevices`); the
 * choice is kept here so a session starts on it again.
 */

import { defaultStorage, type StorageLike } from "../storage.js";

export const INPUT_DEVICE_KEY = "mokun.speech.inputDevice";
export const OUTPUT_DEVICE_KEY = "mokun.speech.outputDevice";

export function readDevicePreference(
  key: string,
  storage: StorageLike | null = defaultStorage()
): string | null {
  const value = storage?.getItem(key);
  return value ? value : null;
}

export function writeDevicePreference(
  key: string,
  deviceId: string | null,
  storage: StorageLike | null = defaultStorage()
): void {
  if (!storage) return;
  if (deviceId) storage.setItem(key, deviceId);
  else storage.removeItem(key);
}
