/**
 * The OS may withhold another application's data from this process (macOS
 * privacy protection, Snap / Flatpak confinement, Windows sharing locks). One
 * rule for every engine: a browser that is installed stays on the list, and
 * a denied read says what to grant — it never makes the browser vanish.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import {
  isMissingPathError,
  noteSuppressedError,
  unknownErrorCode
} from "../../../utils/unknown-error.js";
import { BrowserCookieImportError } from "./browser-cookie-types.js";

export type PathProbe = "present" | "missing" | "denied";

/** The OS refused the read (as opposed to the path being absent). */
export function isAccessError(error: unknown): boolean {
  const code = unknownErrorCode(error);
  return code === "EPERM" || code === "EACCES";
}

/** Whether `target` exists, telling "the OS will not say" apart from "not there". */
export function probePath(target: string): PathProbe {
  try {
    statSync(target);
    return "present";
  } catch (error) {
    if (isAccessError(error)) return "denied";
    if (!isMissingPathError(error))
      noteSuppressedError("browser-cookie-access.stat", error, "probe");
    return "missing";
  }
}

export type TextRead = { kind: "text"; text: string } | { kind: "missing" } | { kind: "denied" };

export function readTextFile(filePath: string): TextRead {
  try {
    return { kind: "text", text: readFileSync(filePath, "utf8") };
  } catch (error) {
    if (isAccessError(error)) return { kind: "denied" };
    if (!isMissingPathError(error))
      noteSuppressedError("browser-cookie-access.read", error, "probe");
    return { kind: "missing" };
  }
}

/** A macOS app bundle in one of the applications folders (no data of the app is read). */
export function appInstalled(appName: string, applicationDirs: readonly string[]): boolean {
  return applicationDirs.some((dir) => existsSync(path.join(dir, appName)));
}

/** What the user can do about a browser whose data this process may not read. */
export function protectedAccessError(
  browserName: string,
  platform: NodeJS.Platform = process.platform
): BrowserCookieImportError {
  return new BrowserCookieImportError(
    "access_denied",
    platform === "darwin"
      ? `${browserName}'s data is protected by macOS. Allow Mokun under System Settings › Privacy & Security › Full Disk Access (macOS may ask to reopen Mokun), then try again.`
      : `${browserName}'s data is not readable for Mokun (permission denied). Check the permissions of its profile folder, or allow Mokun access to it if ${browserName} is a Snap or Flatpak install.`
  );
}
