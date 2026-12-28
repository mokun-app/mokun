/** The settings behind Shell & security for one level, and what the page says about them. */

import type { DesktopPlatform } from "./capabilities.js";
import { isRecord } from "./is-record.js";
import type { OsSandboxStatusView } from "./settings-extras.js";
import { uiText } from "../i18n/ui-text.js";

/**
 * Whose settings a page shows: the app's, the open code project's, or a chat project's. One runtime runs
 * the commands of every chat project in one sandbox, so a chat project shows the app's switches.
 */
export type ShellSecurityLevel = "app" | "code" | "chat";

export type SandboxMode = "prefer" | "require" | "off";
export type ProjectFilesAccess = "workspace-write" | "read-only";
export type WriteReviewMode = "off" | "risky" | "all";

/** Under their wire keys, so an edit is its own patch. */
export interface ShellSettings {
  shellAutoApprove: boolean;
  shellOsSandboxMode: SandboxMode;
  shellSandboxFullNetwork: boolean;
  shellSandboxLocalServers: boolean;
  shellSandboxDockerAccess: boolean;
  shellSandboxFilesystem: ProjectFilesAccess;
  npmIgnoreScripts: boolean;
  writeReviewMode: WriteReviewMode;
}

const DEFAULTS: ShellSettings = {
  shellAutoApprove: false,
  shellOsSandboxMode: "prefer",
  shellSandboxFullNetwork: false,
  shellSandboxLocalServers: true,
  shellSandboxDockerAccess: false,
  shellSandboxFilesystem: "workspace-write",
  npmIgnoreScripts: true,
  writeReviewMode: "off"
};

const CHOICES: Readonly<Record<string, readonly string[]>> = {
  shellOsSandboxMode: ["prefer", "require", "off"],
  shellSandboxFilesystem: ["workspace-write", "read-only"],
  writeReviewMode: ["off", "risky", "all"]
};

/** A missing or unknown value reads as the default. */
export function readShellSettings(record: Record<string, unknown>): ShellSettings {
  const read = Object.entries(DEFAULTS).map(([key, fallback]) => {
    const value = record[key];
    const known =
      typeof fallback === "boolean"
        ? typeof value === "boolean"
        : typeof value === "string" && CHOICES[key]?.includes(value) === true;
    return [key, known ? value : fallback];
  });
  return Object.fromEntries(read) as ShellSettings;
}

export interface SandboxStatusLine {
  text: string;
  tone: "good" | "neutral" | "warning";
}

/**
 * The line under the Sandbox row: what the mode means on this computer, right now. Null until the
 * runtime has said whether it can sandbox.
 */
export function sandboxStatusLine(
  settings: Pick<ShellSettings, "shellOsSandboxMode" | "shellAutoApprove">,
  status: Pick<OsSandboxStatusView, "ready"> | null
): SandboxStatusLine | null {
  const asks = !settings.shellAutoApprove;
  if (settings.shellOsSandboxMode === "off") {
    return {
      text: uiText(
        asks ? "shellSecurity.status.fullAccessAsks" : "shellSecurity.status.fullAccess"
      ),
      tone: "warning"
    };
  }
  if (!status) return null;
  if (status.ready) return { text: uiText("shellSecurity.sandbox.active"), tone: "good" };
  if (settings.shellOsSandboxMode === "require") {
    return { text: uiText("shellSecurity.status.unavailableRefuses"), tone: "warning" };
  }
  return {
    text: uiText(
      asks ? "shellSecurity.status.unavailableAsks" : "shellSecurity.status.unavailableFullAccess"
    ),
    tone: "warning"
  };
}

/** What the app forces, whatever is stored: this desktop app may run commands only inside the sandbox. */
export function effectiveShellSettings(
  settings: ShellSettings,
  sandboxRequired: boolean
): ShellSettings {
  return sandboxRequired ? { ...settings, shellOsSandboxMode: "require" } : settings;
}

export function sandboxInfo(platform: DesktopPlatform): string {
  if (platform === "macos") return uiText("settings.project.shell.sandboxNoteMacos");
  return uiText(
    platform === "windows"
      ? "settings.project.shell.sandboxNoteWindows"
      : "settings.project.shell.sandboxNoteLinux"
  );
}

/** The registries and the services of this computer a sandbox leaves reachable differ per OS. */
export function internetAccessInfo(platform: DesktopPlatform): string {
  if (platform === "macos") return uiText("shellSecurity.internet.infoMacos");
  return uiText(
    platform === "windows"
      ? "shellSecurity.internet.infoWindows"
      : "shellSecurity.internet.infoLinux"
  );
}

/** Null on Windows, whose sandbox has no Docker access to give. */
export function dockerInfo(platform: DesktopPlatform): string | null {
  if (platform === "windows") return null;
  return uiText(
    platform === "macos" ? "shellSecurity.docker.infoMacos" : "shellSecurity.docker.infoLinux"
  );
}

/** A project that decides some of the shell switches itself, and what it decided. */
export interface ProjectShellOverrides {
  name: string;
  workspaceRoot: string;
  summary: string;
}

const SANDBOX_SUMMARY: Readonly<Record<SandboxMode, string>> = {
  off: uiText("shellSecurity.overrides.sandboxOff"),
  prefer: uiText("shellSecurity.overrides.sandboxPrefer"),
  require: uiText("shellSecurity.overrides.sandboxRequire")
};

function overridesSummary(switches: Record<string, unknown>): string {
  const mode = Object.entries(SANDBOX_SUMMARY).find(([id]) => id === switches.shellOsSandboxMode);
  const flag = (key: string, on: string, off: string): string | undefined =>
    typeof switches[key] === "boolean" ? (switches[key] ? on : off) : undefined;
  return [
    mode?.[1],
    flag(
      "shellSandboxFullNetwork",
      uiText("shellSecurity.overrides.internetOn"),
      uiText("shellSecurity.overrides.internetOff")
    ),
    flag(
      "shellSandboxLocalServers",
      uiText("shellSecurity.overrides.serversOn"),
      uiText("shellSecurity.overrides.serversOff")
    ),
    flag(
      "shellAutoApprove",
      uiText("shellSecurity.overrides.runsAll"),
      uiText("shellSecurity.overrides.asks")
    )
  ]
    .filter((part) => part !== undefined)
    .join(" · ");
}

/** The projects of a `listProjectOverrides` answer that differ in a shell switch. */
export function readProjectShellOverrides(value: unknown): ProjectShellOverrides[] {
  const rows = isRecord(value) && Array.isArray(value.projects) ? value.projects : [];
  return rows.flatMap((row) => {
    if (!isRecord(row) || !isRecord(row.switches)) return [];
    if (typeof row.name !== "string" || typeof row.workspaceRoot !== "string") return [];
    const summary = overridesSummary(row.switches);
    return summary ? [{ name: row.name, workspaceRoot: row.workspaceRoot, summary }] : [];
  });
}
