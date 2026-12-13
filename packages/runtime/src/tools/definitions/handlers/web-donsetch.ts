import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { resolvePlaywrightChromiumExecutable } from "../../browser-verify/ensure-browsers.js";
import { toolExecEnv } from "../../../utils/bundled-tools.js";
import { installedDonsetchBinary, requestDonsetchInstall } from "./web-donsetch-install.js";
import { currentHopAdmission, currentToolCallSignal } from "../../tool-call-context.js";
import { mokunConfigDir } from "../../document/config-dir.js";
import { admitEngineUrl } from "../../web-search-ssrf.js";
import { progressHostLabel, reportToolProgress } from "../../tool-progress.js";
import { phrase } from "../../../agent/presentation/display-catalog/render-phrase.js";
import { settleExecFailure } from "../../../platform/learned-exec.js";
import { opClass, startLearnedDeadline } from "../../../utils/learned-deadline.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

/**
 * donsetch may escalate to a browser to solve a bot wall — give it room. Prior and floor of the learned `fetch:donsetch` deadline.
 * @provenance prior
 */
const DONSETCH_FETCH_TIMEOUT_MS = 120_000;
/**
 * Safety cap: what a hung escalation may cost, however often it timed out before.
 * @provenance cap
 */
const DONSETCH_FETCH_CEILING_MS = 240_000;
const DONSETCH_MAX_OUTPUT_BYTES = 12 * 1024 * 1024; // @provenance cap

/** PATH scans that found the binary, by search path: a hit is looked up once per path value. */
const pathHits = new Map<string, string>();

/** A run that could not start the binary drops the remembered PATH hit. */
export function forgetDonsetchBinary(error: unknown): void {
  if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") pathHits.clear();
}

async function isFile(candidate: string): Promise<boolean> {
  try {
    return (await stat(candidate)).isFile();
  } catch (error) {
    noteSuppressedError("web-donsetch.isFile", error, "probe");
    return false;
  }
}

async function findOnPath(env: NodeJS.ProcessEnv): Promise<string | null> {
  const pathKey = Object.keys(env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
  const searchPath = env[pathKey] ?? "";
  const hit = pathHits.get(searchPath);
  if (hit) return hit;
  const name = process.platform === "win32" ? "donsetch.exe" : "donsetch";
  for (const dir of searchPath.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, name);
    if (!(await isFile(candidate))) continue;
    pathHits.set(searchPath, candidate);
    return candidate;
  }
  return null;
}

/**
 * Locate the donsetch binary: `$MOKUN_DONSETCH_BIN`, the pinned release
 * installed into Mokun's tools folder, then PATH (`brew install donsetch` and
 * the like). Returns null when none is there so the caller falls through to
 * the next engine instead of failing the fetch; in that case the pinned
 * download starts in the background and a later call finds it installed.
 */
export async function resolveDonsetchBinary(): Promise<string | null> {
  const explicit = process.env.MOKUN_DONSETCH_BIN?.trim();
  if (explicit && (await isFile(explicit))) return explicit;

  const installed = await installedDonsetchBinary();
  if (installed) return installed;

  const onPath = await findOnPath(toolExecEnv());
  if (onPath) return onPath;
  requestDonsetchInstall();
  return null;
}

/**
 * Environment for every donsetch subprocess (fetch engine + search backend).
 *
 * donsetch derives ALL persistent state (ghost cache, bypass learning,
 * domain profiles, page history, AVX probe) from `dirs::cache_dir()`, which
 * honors $HOME. We redirect HOME into the Mokun app-data dir so the learning
 * state lives under Application Support and never leaks into the user's real
 * cache — and so wiping it is one `rm -rf`.
 *
 * `DONSEEK_NO_DISK_STATE=1` (the default) keeps the process stateless:
 * in-memory learning still works within one subprocess, but nothing is
 * persisted. Persisting is an explicit opt-in via
 * MOKUN_DONSETCH_PERSIST=1 (later: a settings toggle), because cookie
 * warm-start across sessions is a privacy/product decision, not a default.
 */
export function donsetchEnv(): NodeJS.ProcessEnv {
  const base = toolExecEnv();
  const env: NodeJS.ProcessEnv = { ...base };

  if (process.env.MOKUN_DONSETCH_STATE_DIR?.trim()) {
    env.HOME = process.env.MOKUN_DONSETCH_STATE_DIR.trim();
  } else {
    env.HOME = path.join(mokunConfigDir(), "donsetch-home");
  }

  if (process.env.MOKUN_DONSETCH_PERSIST === "1") {
    delete env.DONSEEK_NO_DISK_STATE;
  } else {
    env.DONSEEK_NO_DISK_STATE = "1";
  }

  // Donsetch otherwise execs /Applications/Google Chrome.app (App Management
  // notification on every ghost-dom fetch). Pin the Playwright Chromium we
  // already ship; an explicit DONGHOST_CHROME override still wins.
  if (!env.DONGHOST_CHROME?.trim()) {
    const chrome = resolvePlaywrightChromiumExecutable();
    if (chrome) env.DONGHOST_CHROME = chrome;
  }
  const pinnedChrome = env.DONGHOST_CHROME?.trim();
  if (pinnedChrome && env.HOME) {
    alignDonsetchGhostProfileWithPinnedChrome(env.HOME, pinnedChrome);
    const launcher = ensureGhostChromeLauncher(env.HOME, pinnedChrome);
    if (launcher) env.DONGHOST_CHROME = launcher;
  }

  return env;
}

/**
 * Switches donsetch has no pass-through for, so we launch through a wrapper.
 *
 * Credential store: Chromium encrypts its cookie DB with a key it fetches from
 * the login keychain (macOS) or keyring (Linux). Under the redirected HOME
 * above the login keychain is not found, and macOS answers with a blocking "No
 * keychain found to secure Chromium" dialog on every ghost fetch; on Linux the
 * keyring asks to be unlocked. Playwright passes the same switch for every
 * browser it launches.
 *
 * Invisible on macOS: donsetch runs headful there and relies on
 * `--window-position=-32000,-32000`, but the window server pulls that window
 * back onto the screen, and a headful Chromium is a foreground app: one Dock
 * tile and one focus steal per ghost fetch. Headless keeps the same Metal
 * WebGL, client hints and plugins. Its default 800×600 screen would give it
 * away, so the remaining switches describe a maximized window under a menu bar.
 * They follow donsetch's arguments because the last occurrence of a switch wins.
 *
 * Even headless, every Chromium start on macOS checks in as a foreground app
 * for a few hundred milliseconds, which flashes a Dock tile. donsetch starts
 * one `--version` probe before each browser escalation (nothing on disk
 * remembers the answer), several at once under parallel fetches, so the
 * wrapper answers the probe itself from the bundle's Info.plist.
 */
const GHOST_CHROME_SWITCHES: Partial<Record<NodeJS.Platform, readonly string[]>> = {
  darwin: [
    "--use-mock-keychain",
    "--headless=new",
    "--screen-info={1920x1080 workAreaTop=25}",
    "--window-position=0,25",
    "--window-size=1920,1055"
  ],
  linux: ["--password-store=basic"]
};

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function plistString(plist: string, key: "CFBundleName" | "CFBundleShortVersionString") {
  return new RegExp(`<key>${key}</key>\\s*<string>([^<]+)</string>`).exec(plist)?.[1];
}

/**
 * What `chromePath --version` prints (`<CFBundleName> <version> `, trailing
 * space included), read from the enclosing `.app`'s XML Info.plist. Undefined
 * when the binary sits in no such bundle — the probe then runs the browser.
 */
export function chromeVersionLine(chromePath: string): string | undefined {
  const contents = path.dirname(path.dirname(chromePath));
  if (path.basename(contents) !== "Contents") return undefined;
  try {
    const plist = readFileSync(path.join(contents, "Info.plist"), "utf8");
    const name = plistString(plist, "CFBundleName");
    const version = plistString(plist, "CFBundleShortVersionString");
    return name && version ? `${name} ${version} ` : undefined;
  } catch (error) {
    noteSuppressedError("web-donsetch.chromeVersionLine", error, "probe");
    return undefined;
  }
}

function versionProbeAnswer(versionLine: string | undefined): string {
  if (!versionLine) return "";
  return (
    'for arg in "$@"; do\n' +
    `  if [ "$arg" = --version ]; then printf '%s\\n' ${shellSingleQuote(versionLine)}; exit 0; fi\n` +
    "done\n"
  );
}

/**
 * Write (once, rewritten only when the target changes) an executable wrapper
 * under the donsetch HOME that execs `chromePath` with the ghost switches.
 * Returns the wrapper path, or null where no switch applies or the write
 * fails — the caller then pins the plain binary (fail open).
 */
export function ensureGhostChromeLauncher(
  home: string,
  chromePath: string,
  platform: NodeJS.Platform = process.platform
): string | null {
  const switches = GHOST_CHROME_SWITCHES[platform];
  if (!switches) return null;
  try {
    const launcher = path.join(home, "bin", "mokun-ghost-chrome");
    const probe = platform === "darwin" ? versionProbeAnswer(chromeVersionLine(chromePath)) : "";
    const script = `#!/bin/sh\n${probe}exec ${shellSingleQuote(chromePath)} "$@" ${switches.map(shellSingleQuote).join(" ")}\n`;
    const current = existsSync(launcher) ? readFileSync(launcher, "utf8") : "";
    if (current !== script) {
      mkdirSync(path.dirname(launcher), { recursive: true });
      writeFileSync(launcher, script, { mode: 0o755 });
    }
    chmodSync(launcher, 0o755);
    return launcher;
  } catch (error) {
    noteSuppressedError("web-donsetch.ensureGhostChromeLauncher", error, "best-effort");

    return null;
  }
}

/**
 * Chrome user-data-dirs are bound to the binary that last wrote them. Pinning
 * Playwright's Chrome for Testing against a ghost-profile created by the
 * user's Chrome 152 (or any other build) fails closed inside Chromium.
 * Stamp the pinned path and rotate the profile only when the binary changes.
 */
export function alignDonsetchGhostProfileWithPinnedChrome(home: string, chromePath: string): void {
  try {
    const cache = path.join(home, "Library", "Caches", "donsetch");
    const stampPath = path.join(cache, ".mokun-donghost-chrome");
    const profile = path.join(cache, "ghost-profile");
    let previous = "";
    try {
      previous = readFileSync(stampPath, "utf8").trim();
    } catch (error) {
      // first pin
      noteSuppressedError(
        "web-donsetch.alignDonsetchGhostProfileWithPinnedChrome#1",
        error,
        "probe"
      );
    }
    if (previous === chromePath) return;
    if (existsSync(profile)) {
      const backup = path.join(cache, "ghost-profile.prev");
      rmSync(backup, { recursive: true, force: true });
      renameSync(profile, backup);
    }
    mkdirSync(cache, { recursive: true });
    writeFileSync(stampPath, chromePath);
  } catch (error) {
    // fail open — fetch still falls through if ghost launch fails
    noteSuppressedError("web-donsetch.alignDonsetchGhostProfileWithPinnedChrome#2", error);
  }
}

export interface DonsetchFetchResult {
  markdown: string;
  /** Escape-trace label from donsetch (tier, quality, verdict) for provenance. */
  detail: string;
}

/**
 * Rendered fetch via the donsetch CLI (Chrome-true HTTP tier with
 * solve-and-bounce browser escalation). Returns null on any failure —
 * the engine slot treats that as "engine unavailable" and falls through,
 * so a donsetch regression can never break web_fetch.
 */
export async function runDonsetchFetch(
  url: string,
  options: {
    focus?: string;
    maxChars?: number;
    timeoutMs?: number;
    /** `auto` (default), tier-1 stealth HTTP, or tier-2 ghost browser. */
    tier?: "auto" | "1" | "2";
  } = {}
): Promise<DonsetchFetchResult | null> {
  const binary = await resolveDonsetchBinary();
  if (!binary) return null;
  if ((await admitEngineUrl(url, currentHopAdmission())) !== undefined) return null;

  const tier = options.tier ?? "auto";
  reportToolProgress({
    activity: phrase(tier === "2" ? "progress.rendering_in_browser" : "progress.loading_host", {
      host: progressHostLabel(url)
    })
  });
  const args = ["fetch", url, "--json"];
  if (options.focus) args.push("--focus", options.focus);
  const maxChars = options.maxChars ?? 16_000;
  if (Number.isFinite(maxChars)) args.push("--max-chars", String(Math.floor(maxChars)));
  if (tier !== "auto") args.push("--tier", tier);

  // A caller-supplied timeout is authoritative and not measured.
  const learned =
    options.timeoutMs === undefined
      ? startLearnedDeadline({
          key: opClass("fetch", "donsetch"),
          priorMs: DONSETCH_FETCH_TIMEOUT_MS,
          ceilingMs: DONSETCH_FETCH_CEILING_MS
        })
      : undefined;
  const signal = currentToolCallSignal();
  return await new Promise<DonsetchFetchResult | null>((resolve) => {
    execFile(
      binary,
      args,
      {
        timeout: options.timeoutMs ?? learned?.deadline.ms,
        maxBuffer: DONSETCH_MAX_OUTPUT_BYTES,
        windowsHide: true,
        env: donsetchEnv(),
        ...(signal ? { signal } : {})
      },
      (err, stdout) => {
        if (err) {
          forgetDonsetchBinary(err);
          // A cancelled call says nothing about how long donsetch takes.
          if (learned) {
            if (signal?.aborted) learned.settle("error");
            else settleExecFailure(learned, err);
          }
          resolve(null);
          return;
        }
        learned?.settle("ok");
        resolve(parseDonsetchOutput(stdout ?? ""));
      }
    );
  });
}

interface DonsetchJsonPayload {
  ok?: unknown;
  content?: unknown;
  meta?: {
    tier?: unknown;
    quality?: unknown;
    verdict?: unknown;
    code?: unknown;
    [key: string]: unknown;
  };
}

/**
 * Real CLI contract (verified live against donsetch 3.4.4):
 *   success → {"ok":true,"content":"<markdown>","meta":{tier,quality,verdict,…}}
 *   failure → {"ok":false,"error":{kind,message},"meta":{code,…}} (exit code 0)
 */
function parseDonsetchOutput(stdout: string): DonsetchFetchResult | null {
  const parsed = extractLastJson(stdout);
  if (!parsed || parsed.ok !== true) return null;
  const raw = typeof parsed.content === "string" ? parsed.content : "";
  if (!raw.trim()) return null;
  const meta = parsed.meta ?? {};
  const detail = [
    typeof meta.tier === "string" ? `tier=${meta.tier}` : undefined,
    typeof meta.quality === "number" ? `quality=${meta.quality.toFixed(2)}` : undefined,
    typeof meta.verdict === "string" && meta.verdict !== "ContentOk" ? meta.verdict : undefined,
    typeof meta.code === "string" ? `code=${meta.code}` : undefined
  ]
    .filter(Boolean)
    .join(" ");
  return { markdown: raw, detail };
}

/** donsetch prints human-readable lines around the JSON payload — take the last JSON object. */
function extractLastJson(stdout: string): DonsetchJsonPayload | null {
  const lines = stdout.trim().split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!.trim();
    if (!line.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(line) as unknown;
      return parsed && typeof parsed === "object" ? (parsed as DonsetchJsonPayload) : null;
    } catch (error) {
      noteSuppressedError("web-donsetch.extractLastJson", error, "probe");
      continue;
    }
  }
  return null;
}
