/**
 * First-run onboarding state that outlives the view: the completed version
 * (client-local, like the other shell preferences), the launch-time decision
 * whether to show it, and the request channel that lets the command palette
 * and the app menu reopen it from anywhere. Completing and skipping store the
 * same version.
 */

import { isRecord } from "../domain/is-record.js";
import { defaultStorage, readJson, removeKey, writeJson, type StorageLike } from "./storage.js";

/** Bumped when onboarding gains a step existing users should see once. */
export const ONBOARDING_VERSION = 1;

const VERSION_KEY = "mokun.onboardingCompletedVersion";

/** `auto`: show once per version; `force`: always (flags); `off`: never (tests, captures). */
export type OnboardingMode = "auto" | "force" | "off";

export function readOnboardingCompletedVersion(
  storage: StorageLike | null = defaultStorage()
): number {
  const value = readJson<unknown>(storage, VERSION_KEY);
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function persistOnboardingCompleted(storage: StorageLike | null = defaultStorage()): void {
  writeJson(storage, VERSION_KEY, ONBOARDING_VERSION);
}

export function onboardingDue(
  mode: OnboardingMode,
  storage: StorageLike | null = defaultStorage()
): boolean {
  if (mode === "force") return true;
  return mode === "auto" && readOnboardingCompletedVersion(storage) < ONBOARDING_VERSION;
}

const RETURN_WINDOW_KEY = "mokun.onboardingReturnWindow";

/** Where the window goes back to when onboarding gives it up: logical size and position, and its state. */
export interface ReturnWindow {
  width: number;
  height: number;
  x: number;
  y: number;
  maximized: boolean;
  fullscreen: boolean;
}

function isReturnWindow(value: unknown): value is ReturnWindow {
  if (!isRecord(value)) return false;
  const numbers = [value.width, value.height, value.x, value.y];
  return (
    numbers.every((entry) => typeof entry === "number" && Number.isFinite(entry)) &&
    (value.width as number) > 0 &&
    (value.height as number) > 0 &&
    typeof value.maximized === "boolean" &&
    typeof value.fullscreen === "boolean"
  );
}

/** The window state a fixed onboarding window still owes back, if any. */
export function readReturnWindow(
  storage: StorageLike | null = defaultStorage()
): ReturnWindow | null {
  const value = readJson<unknown>(storage, RETURN_WINDOW_KEY);
  return isReturnWindow(value) ? value : null;
}

/**
 * Called as onboarding fixes the window. The window-state plugin saves the fixed size when the
 * app quits mid-onboarding, so the next launch's "current" window is that size: a record kept
 * from before wins over `current`, and the record stays until onboarding gives the window back.
 */
export function rememberReturnWindow(
  current: ReturnWindow,
  storage: StorageLike | null = defaultStorage()
): ReturnWindow {
  const kept = readReturnWindow(storage);
  if (kept) return kept;
  writeJson(storage, RETURN_WINDOW_KEY, current);
  return current;
}

export function forgetReturnWindow(storage: StorageLike | null = defaultStorage()): void {
  removeKey(storage, RETURN_WINDOW_KEY);
}

/** `?onboarding=1` on the dev URL, or a launch flag the native shell reported. */
export function onboardingModeFor(search: string, nativeFlag: boolean): OnboardingMode {
  const value = new URLSearchParams(search).get("onboarding");
  return nativeFlag || (value !== null && value !== "0" && value !== "false") ? "force" : "auto";
}

type Listener = () => void;
const listeners = new Set<Listener>();
let requests = 0;

/** Ask the root to show onboarding again (palette command, app menu). */
export function requestOnboarding(): void {
  requests += 1;
  for (const listener of [...listeners]) listener();
}

export function subscribeOnboardingRequests(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function onboardingRequestCount(): number {
  return requests;
}

let open = false;

/** Onboarding covers the window: the app underneath takes no commands or shortcuts. */
export function setOnboardingOpen(value: boolean): void {
  open = value;
}

export function isOnboardingOpen(): boolean {
  return open;
}
