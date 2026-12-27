/** Choices that belong to this client alone, kept beside Mokun's other global files. */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { getGlobalConfigDirFromEnv } from "@mokun/core";

export interface Preferences {
  pet: boolean;
}

const file = (): string => path.join(getGlobalConfigDirFromEnv(), "tui.json");

/** A missing or damaged file means nothing was chosen. */
export function readPreferences(): Preferences {
  try {
    const stored = JSON.parse(readFileSync(file(), "utf8")) as Partial<Preferences>;
    return { pet: stored.pet === true };
  } catch {
    return { pet: false };
  }
}

export function writePreferences(preferences: Preferences): void {
  mkdirSync(path.dirname(file()), { recursive: true });
  writeFileSync(file(), `${JSON.stringify(preferences)}\n`, { mode: 0o600 });
}
