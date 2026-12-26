/**
 * The pinned srt-win library and broker executable: how they are loaded and
 * found, and the test seam for both.
 */
import path from "node:path";
import type { ProfileExclusionModules } from "./windows-secret-exclusions.js";
import { type KeptGrantOptions, grantKeptSync } from "./windows-kept-grant.js";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { noteSuppressedError } from "../utils/unknown-error.js";

type SrtModule = typeof import("@anthropic-ai/sandbox-runtime");
type SrtWinUtils =
  typeof import("@anthropic-ai/sandbox-runtime/dist/sandbox/windows-sandbox-utils.js");

export interface WindowsSandboxModules {
  srt: Pick<
    SrtModule,
    | "SandboxManager"
    | "checkWindowsDependenciesAsync"
    | "getWindowsSandboxUserStatusAsync"
    | "installWindowsSandboxAsync"
    | "expandWindowsFsPaths"
    | "parseWindowsBinShell"
  > &
    ProfileExclusionModules;
  /** Sync wrapper behind `SandboxManager.wrapWithSandboxArgv` (not re-exported by the package index). */
  wrapCommandWithSandboxWindows: SrtWinUtils["wrapCommandWithSandboxWindows"];
  /** Kept write grant, as `initialize()` makes it (not re-exported by the package index). */
  grantKept: SrtWinUtils["grantWindowsAclPersistent"];
  /** The same grant for a sync spawn site. */
  grantKeptSync: (options: KeptGrantOptions) => void;
}

/** `argv[1]` sentinel the library prepends for multicall embedders; the standalone exe strips it. */
const SRT_WIN_DISPATCH = "--srt-win";

let modulesOverride: WindowsSandboxModules | null = null;
let modulesPromise: Promise<WindowsSandboxModules> | null = null;

/** Swap the library for a fake one (null restores the real import). */
export function setWindowsSandboxLibrary(modules: WindowsSandboxModules | null): void {
  modulesOverride = modules;
  modulesPromise = null;
}

export function loadModules(): Promise<WindowsSandboxModules> {
  if (modulesOverride) return Promise.resolve(modulesOverride);
  modulesPromise ??= Promise.all([
    import("@anthropic-ai/sandbox-runtime"),
    import("@anthropic-ai/sandbox-runtime/dist/sandbox/windows-sandbox-utils.js")
  ]).then(([srt, utils]) => ({
    srt,
    wrapCommandWithSandboxWindows: utils.wrapCommandWithSandboxWindows,
    grantKept: utils.grantWindowsAclPersistent,
    grantKeptSync
  }));
  return modulesPromise;
}

/**
 * The srt-win broker: `MOKUN_SRT_WIN`, else the exe vendored in the pinned
 * package (`vendor/srt-win/<arch>/srt-win.exe`). The package ships inside the
 * app install, outside every workspace grant, so a sandboxed process cannot
 * replace the broker it is launched by.
 */
export function resolveSrtWinExecutable(): string | null {
  const fromEnv = (process.env.MOKUN_SRT_WIN ?? "").trim();
  if (fromEnv) return existsSync(fromEnv) ? fromEnv : null;
  try {
    const main = createRequire(import.meta.url).resolve("@anthropic-ai/sandbox-runtime");
    const arch = process.arch === "arm64" ? "arm64" : "x64";
    const vendored = path.join(path.dirname(main), "..", "vendor", "srt-win", arch, "srt-win.exe");
    return existsSync(vendored) ? vendored : null;
  } catch (error) {
    noteSuppressedError("windows-sandbox-library.resolveSrtWinExecutable", error, "probe");
    return null;
  }
}

export function firstLine(text: string): string {
  return text.split("\n", 1)[0] ?? text;
}

export function srtWinSpawn(exe: string): { exe: string; prependArgs: readonly string[] } {
  return { exe, prependArgs: [SRT_WIN_DISPATCH] };
}
