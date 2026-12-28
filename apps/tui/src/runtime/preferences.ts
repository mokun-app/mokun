/** Choices that belong to this client alone, kept beside Mokun's other global files. */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { getGlobalConfigDirFromEnv } from "@mokun/core";

export interface Preferences {
  pet: boolean;
  sidebar: boolean;
  /** Bell and terminal notification; which events count is the runtime's `notificationLevel`. */
  notify: boolean;
}

const DEFAULTS: Preferences = { pet: false, sidebar: true, notify: true };

const file = (): string => path.join(getGlobalConfigDirFromEnv(), "tui.json");

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

/** A missing or damaged file means nothing was chosen. */
export function readPreferences(): Preferences {
  try {
    const stored = JSON.parse(readFileSync(file(), "utf8")) as Record<string, unknown>;
    return {
      pet: flag(stored.pet, DEFAULTS.pet),
      sidebar: flag(stored.sidebar, DEFAULTS.sidebar),
      notify: flag(stored.notify, DEFAULTS.notify)
    };
  } catch {
    return DEFAULTS;
  }
}

/** Read again first, so that a second terminal's choice of another setting stays. */
export function writePreferences(change: Partial<Preferences>): void {
  mkdirSync(path.dirname(file()), { recursive: true });
  const next = { ...readPreferences(), ...change };
  writeFileSync(file(), `${JSON.stringify(next)}\n`, { mode: 0o600 });
}
