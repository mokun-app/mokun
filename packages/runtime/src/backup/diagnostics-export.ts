/**
 * "Export diagnostics": one zip with an allowlisted runtime log window, host
 * facts and a settings summary, safe to attach to a public issue (what stays
 * in is decided in `diagnostic-redaction.ts`). Nothing in the bundle is read
 * from a provider or the network.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { getGlobalConfigDirFromEnv, isPathInsideOrSame } from "@mokun/core";

import { zipDirectory } from "./mokun-backup.js";
import { ReplayRedactor } from "../utils/redaction.js";
import { loadGlobalProviderSettings } from "../settings/global-provider-settings.js";
import { unknownErrorCode } from "../utils/unknown-error.js";
import {
  projectSettingsForDiagnostics,
  redactDiagnosticText,
  renderPublicTimeline
} from "../support/diagnostic-redaction.js";
import { readLogTimeline } from "../support/log-timeline.js";
import { collectSystemInfo } from "../support/system-info.js";
import { makeHostStagingDir } from "../platform/host-staging.js";

/**
 * Milliseconds in an hour.
 * @provenance derived
 */
const HOUR_MS = 60 * 60 * 1000;
/**
 * Hours of log timeline an export covers unless the caller asks for another window.
 * @provenance design
 */
export const DEFAULT_DIAGNOSTICS_WINDOW_HOURS = 24;

export interface DiagnosticsEnvironment {
  platform?: NodeJS.Platform;
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
}

export interface ExportDiagnosticsInput extends DiagnosticsEnvironment {
  outDir: string;
  sinceHours?: number;
  /** Defaults to `MOKUN_LOG_DIR`, else `<global config dir>/logs`. */
  logDir?: string;
  now?: Date;
  /** The build identity of the running app (resolved by the CLI, which owns the bundle manifest). */
  buildHash?: string;
}

function resolveConfigDir(environment: Required<DiagnosticsEnvironment>): string {
  return getGlobalConfigDirFromEnv({
    platform: environment.platform,
    homeDir: environment.homeDir,
    env: environment.env
  });
}

/** Where the runtime writes `runtime.log`: the app's `MOKUN_LOG_DIR`, else the global config dir. */
export function resolveDiagnosticsLogDir(environment: DiagnosticsEnvironment = {}): string {
  const resolved = withDefaults(environment);
  return resolved.env.MOKUN_LOG_DIR || path.join(resolveConfigDir(resolved), "logs");
}

function withDefaults(environment: DiagnosticsEnvironment): Required<DiagnosticsEnvironment> {
  return {
    platform: environment.platform ?? process.platform,
    homeDir: environment.homeDir ?? os.homedir(),
    env: environment.env ?? process.env
  };
}

function stampForFilename(date: Date): string {
  return date
    .toISOString()
    .replace(/\.\d+Z$/, "Z")
    .replace(/[-:]/g, "");
}

function settingsSnapshot(configDir: string): string {
  return projectSettingsForDiagnostics({ ...loadGlobalProviderSettings(configDir) });
}

function readme(input: {
  now: Date;
  sinceMs: number;
  entries: number;
  logFiles: string[];
}): string {
  return [
    "Mokun diagnostics",
    `Created: ${input.now.toISOString()}`,
    `Log window: ${new Date(input.sinceMs).toISOString()} .. ${input.now.toISOString()}`,
    "",
    "This file is made to be attached to a public bug report. It holds technical",
    "facts only, so a developer can see what the app was doing and on what kind",
    "of machine.",
    "",
    "What is inside",
    `  timeline.log   one line per log entry (${input.entries} from ${input.logFiles.join(", ") || "no log files"}):`,
    "                 time, process id, module name, a few status words, error codes,",
    "                 and numbers such as durations, sizes and counts",
    "  system.json    OS and version, CPU model and core count, memory, load,",
    "                 Node versions, Mokun build id",
    "  settings.json  numbers and on/off switches, the chosen provider type and",
    "                 model ids, and whether an endpoint is local or remote",
    "",
    "What is NOT inside",
    "  your chats, prompts or answers; file and folder names or paths; the text of",
    "  documents; memories; tool inputs or results; web addresses; account or",
    "  user names; API keys or tokens; your personal instructions or profile.",
    "  Log lines are cut down to the parts listed above; the rest of each line",
    "  is dropped, not hidden.",
    "",
    "Safe to share publicly, but have a look first. Open timeline.log and",
    "settings.json in any text editor. If anything looks personal to you, delete",
    "that line or send the file privately to hello@mokun.app instead.",
    ""
  ].join("\n");
}

async function zipOrExplain(stagingDir: string, zipPath: string): Promise<void> {
  try {
    await zipDirectory(stagingDir, zipPath);
  } catch (error) {
    if (unknownErrorCode(error) === "ENOENT") {
      throw new Error("The `zip` command is not installed; it is needed to build the bundle");
    }
    throw error;
  }
}

/** Writes `mokun-diagnostics-<timestamp>.zip` into `outDir` and returns its path. */
export async function exportDiagnosticsBundle(input: ExportDiagnosticsInput): Promise<string> {
  const environment = withDefaults(input);
  const now = input.now ?? new Date();
  const sinceHours = input.sinceHours ?? DEFAULT_DIAGNOSTICS_WINDOW_HOURS;
  if (!Number.isFinite(sinceHours) || sinceHours <= 0) {
    throw new Error("sinceHours must be a positive number");
  }
  const logDir = path.resolve(input.logDir ?? resolveDiagnosticsLogDir(environment));
  const outDir = path.resolve(input.outDir);
  if (isPathInsideOrSame(logDir, outDir)) {
    throw new Error("The diagnostics bundle must be written outside the log folder");
  }
  const sinceMs = now.getTime() - sinceHours * HOUR_MS;
  const timeline = await readLogTimeline({ logDir, sinceMs, now: now.getTime() });

  const redactor = new ReplayRedactor();
  const redact = (text: string): string =>
    redactDiagnosticText(text, { homeDir: environment.homeDir, redactor });
  const system = collectSystemInfo({
    env: environment.env,
    now,
    ...(input.buildHash ? { buildHash: input.buildHash } : {})
  });
  const files: Array<[string, string]> = [
    ["timeline.log", redact(renderPublicTimeline(timeline.groups))],
    ["system.json", redact(`${JSON.stringify(system, null, 2)}\n`)],
    ["settings.json", redact(settingsSnapshot(resolveConfigDir(environment)))],
    [
      "README.txt",
      readme({
        now,
        sinceMs,
        entries: timeline.groups.length,
        logFiles: timeline.files
      })
    ]
  ];

  await mkdir(outDir, { recursive: true });
  const zipPath = path.join(outDir, `mokun-diagnostics-${stampForFilename(now)}.zip`);
  const stagingDir = await makeHostStagingDir("mokun-diagnostics-");
  try {
    for (const [name, content] of files) await writeFile(path.join(stagingDir, name), content);
    await zipOrExplain(stagingDir, zipPath);
    return zipPath;
  } finally {
    await rm(stagingDir, { recursive: true, force: true });
  }
}
