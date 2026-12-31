/**
 * First-use download of Playwright Chromium when the app ships none (dev
 * sidecar, damaged install): `playwright install chromium` into the browsers
 * folder `ensure-browsers.ts` resolves, one attempt at a time per process,
 * progress on every waiting tool call's live line, and a failure that says
 * why and where. Failures surface as infrastructure soft-skip, not a
 * model-driven npm install in a static HTML repo.
 */

import { spawn } from "node:child_process";
import type { Browser, LaunchOptions } from "playwright";
import { existsSync } from "node:fs";
import { buildUserToolEnv } from "../../platform/user-tool-env.js";
import path from "node:path";

import { captureToolProgress, type ToolProgressSink } from "../../display-catalog/tool-progress.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import {
  applyBundledPlaywrightBrowsersPath,
  playwrightDefaultBrowsersPath,
  resolvePlaywrightPackageRoot
} from "./ensure-browsers.js";

export type EnsureBrowsersResult = {
  ok: boolean;
  detail: string;
  browsersPath?: string;
};

function resolvePlaywrightCli(packageRoot: string): string | null {
  const cli = path.join(packageRoot, "cli.js");
  return existsSync(cli) ? cli : null;
}

export type ChromiumInstallFailureKind =
  "offline" | "permission" | "disk_full" | "busy" | "unsupported" | "failed";

/**
 * Why `playwright install` failed, from the error codes in its output (Node
 * errno names and Playwright's own lock / platform errors — never prose).
 * Measured on Playwright 1.63: DNS failure → ENOTFOUND, stalled host →
 * "timed out after 30000ms" (×5), read-only target → EACCES.
 */
export function classifyChromiumInstallFailure(output: string): ChromiumInstallFailureKind {
  if (/\b(EACCES|EPERM|EROFS)\b/.test(output)) return "permission";
  if (/\bENOSPC\b/.test(output)) return "disk_full";
  if (/\bELOCKED\b|__dirlock/.test(output)) return "busy";
  if (/does not support (installing )?chromium/i.test(output)) return "unsupported";
  if (
    /\b(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ENETUNREACH|EHOSTUNREACH|ETIMEDOUT|CERT_\w+|UNABLE_TO_\w+)\b|timed out after \d+ms|server returned code \d{3}/.test(
      output
    )
  ) {
    return "offline";
  }
  return "failed";
}

const FAILURE_ADVICE: Record<ChromiumInstallFailureKind, string> = {
  offline:
    "cdn.playwright.dev could not be reached (offline, proxy or firewall). Connect and try again, or install a Mokun build that ships the browser.",
  permission:
    "the browsers folder is not writable. Fix its permissions or set PLAYWRIGHT_BROWSERS_PATH to a writable folder.",
  disk_full: "the disk is full. Free about 700 MB and try again.",
  busy: "another Playwright install holds the browsers folder. Wait for it to finish and try again.",
  unsupported: "Playwright has no Chromium build for this operating system.",
  failed: "the installer exited with an error."
};

/** The user-facing line for a failed first-use download. */
export function describeChromiumInstallFailure(input: {
  kind: ChromiumInstallFailureKind;
  browsersPath: string | undefined;
  excerpt: string;
}): string {
  const where = input.browsersPath ? ` into ${input.browsersPath}` : "";
  const excerpt = input.excerpt.trim();
  return (
    `Chromium (one-time download, about 320 MB) could not be installed${where}: ${FAILURE_ADVICE[input.kind]}` +
    (input.kind === "failed" && excerpt ? ` (${excerpt})` : "")
  );
}

/** One live line from Playwright's installer output, or null for noise. */
export function chromiumInstallActivity(line: string): string | null {
  const percent = /(\d{1,3})% of ([\d.]+\s*\S+)/.exec(line);
  if (percent) return `${percent[1]}% of ${percent[2]}`;
  const downloading = /^Downloading (.+?) \(playwright [^)]*\)/.exec(line.trim());
  if (downloading) return `Downloading ${downloading[1]}`;
  return null;
}

/** The last error-looking line of the installer output (stack frames skipped). */
function failureExcerpt(output: string): string {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("at ") && !/^[|]/.test(line));
  const error = [...lines].reverse().find((line) => /error/i.test(line));
  return (error ?? lines.at(-1) ?? "").slice(0, 240);
}

export type EnsureStep = "start" | "join" | "reuse";

/**
 * What a new ensure call does with the previous attempt: join one still
 * running (never a second installer racing it for Playwright's lock), reuse
 * a finished one unless forced, and after a failure start again only once as
 * much time has passed as that attempt took — a dead network then costs at
 * most half the wall clock, not every tool call's full retry cycle.
 */
export function decideEnsureStep(input: {
  previous: { running: boolean; ok: boolean; finishedAt: number; durationMs: number } | null;
  force: boolean;
  now: number;
}): EnsureStep {
  const previous = input.previous;
  if (!previous) return "start";
  if (previous.running) return "join";
  if (!input.force) return "reuse";
  if (previous.ok) return "start";
  return input.now - previous.finishedAt >= previous.durationMs ? "start" : "reuse";
}

type InstallAttempt = {
  promise: Promise<EnsureBrowsersResult>;
  running: boolean;
  ok: boolean;
  startedAt: number;
  finishedAt: number;
  durationMs: number;
  listeners: Set<ToolProgressSink>;
  lastActivity: string | undefined;
};

let attempt: InstallAttempt | null = null;

function broadcast(current: InstallAttempt, activity: string): void {
  current.lastActivity = activity;
  for (const listener of current.listeners) listener({ activity });
}

/**
 * `playwright install chromium`, streaming its lines as progress. No wall-clock
 * cap: Playwright bounds a stalled download itself (5 attempts × 30 s socket
 * timeout, measured 151.5 s), and a slow but moving link must be allowed to
 * finish — the old 5-minute cap stranded every link below ~1 MB/s.
 */
async function runInstall(
  packageRoot: string,
  current: InstallAttempt
): Promise<EnsureBrowsersResult> {
  const cli = resolvePlaywrightCli(packageRoot);
  if (!cli) {
    return { ok: false, detail: `Playwright CLI not found under ${packageRoot}` };
  }
  const browsersPath = applyBundledPlaywrightBrowsersPath();
  const target = browsersPath ?? playwrightDefaultBrowsersPath();
  broadcast(current, "Downloading the Chromium browser (one-time, about 320 MB)");
  let output = "";
  let title = "Chromium";
  const onChunk = (chunk: Buffer): void => {
    const text = chunk.toString("utf8");
    output = (output + text).slice(-16_384);
    for (const line of text.split(/[\r\n]+/)) {
      const activity = chromiumInstallActivity(line);
      if (!activity) continue;
      if (activity.startsWith("Downloading ")) title = activity.slice("Downloading ".length);
      broadcast(
        current,
        activity.startsWith("Downloading ") ? activity : `Downloading ${title} — ${activity}`
      );
    }
  };
  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      const child = spawn(process.execPath, [cli, "install", "chromium"], {
        cwd: packageRoot,
        env: buildUserToolEnv(browsersPath ? { PLAYWRIGHT_BROWSERS_PATH: browsersPath } : {}),
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true
      });
      child.stdout.on("data", onChunk);
      child.stderr.on("data", onChunk);
      child.once("error", reject);
      child.once("close", resolve);
    });
    if (code === 0) {
      return {
        ok: true,
        detail: `Playwright Chromium ready (${target ?? "Playwright user cache"}).`,
        ...(browsersPath ? { browsersPath } : {})
      };
    }
    return {
      ok: false,
      detail: describeChromiumInstallFailure({
        kind: classifyChromiumInstallFailure(output),
        browsersPath: target,
        excerpt: failureExcerpt(output)
      })
    };
  } catch (error) {
    const message = unknownErrorMessage(error);
    return {
      ok: false,
      detail: describeChromiumInstallFailure({
        kind: classifyChromiumInstallFailure(message),
        browsersPath: target,
        excerpt: message
      })
    };
  }
}

/**
 * Idempotent ensure. Concurrent callers share one install attempt per process
 * and all see its progress. Pass `force: true` only after a launch failure
 * that still looks like a missing browser.
 */
export async function ensurePlaywrightChromium(options?: {
  force?: boolean;
}): Promise<EnsureBrowsersResult> {
  applyBundledPlaywrightBrowsersPath();
  const listener = captureToolProgress();
  const now = Date.now();
  const step = decideEnsureStep({ previous: attempt, force: options?.force === true, now });
  if (step !== "start" && attempt) {
    if (step === "join" && listener) {
      attempt.listeners.add(listener);
      if (attempt.lastActivity) listener({ activity: attempt.lastActivity });
    }
    return attempt.promise;
  }
  const current: InstallAttempt = {
    promise: Promise.resolve({ ok: false, detail: "" }),
    running: true,
    ok: false,
    startedAt: now,
    finishedAt: 0,
    durationMs: 0,
    listeners: new Set(listener ? [listener] : []),
    lastActivity: undefined
  };
  attempt = current;
  current.promise = (async () => {
    const packageRoot = resolvePlaywrightPackageRoot();
    const result: EnsureBrowsersResult = packageRoot
      ? await runInstall(packageRoot, current)
      : { ok: false, detail: "Playwright npm package is not installed in the Mokun runtime." };
    current.running = false;
    current.ok = result.ok;
    current.finishedAt = Date.now();
    current.durationMs = current.finishedAt - current.startedAt;
    current.listeners.clear();
    return result;
  })();
  return current.promise;
}

/** A launch that failed and could not be repaired by installing Chromium; the message carries both reasons. */
export class ChromiumUnavailableError extends Error {}

/**
 * Headless Chromium draws WebGL on the processor unless it is told to use the
 * graphics card, too slowly for a 3D page. Every Mac Mokun runs on has Metal; a
 * Linux or Windows machine may have no usable card, so those keep the default.
 */
function withGraphicsCard(options: LaunchOptions): LaunchOptions {
  if (process.platform !== "darwin") return options;
  return { ...options, args: [...(options.args ?? []), "--use-angle=metal"] };
}

/**
 * The one launch → install → relaunch sequence. A first failure installs
 * Chromium once (`shouldInstall` narrows which failures mean "not installed")
 * and launches again; a failure that is not repairable, or an install that
 * fails, throws with the reason.
 */
export async function launchChromiumEnsured(
  playwright: Pick<typeof import("playwright"), "chromium">,
  requested: LaunchOptions,
  shouldInstall: (launchMessage: string) => boolean = () => true
): Promise<Browser> {
  const options = withGraphicsCard(requested);
  try {
    return await playwright.chromium.launch(options);
  } catch (launchError) {
    const launchMessage = unknownErrorMessage(launchError);
    if (!shouldInstall(launchMessage)) throw launchError;
    const ensured = await ensurePlaywrightChromium({ force: true });
    if (!ensured.ok) throw new ChromiumUnavailableError(`${launchMessage} (${ensured.detail})`);
    return await playwright.chromium.launch(options);
  }
}
