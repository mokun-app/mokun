import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import { toolExecEnv } from "../../../utils/bundled-tools.js";
import { installedDonsetchBinary, requestDonsetchInstall } from "./web-donsetch-install.js";
import { pinGhostChrome, redirectDonsetchState } from "./web-donsetch-ghost.js";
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
 * `redirectDonsetchState` points into the Mokun app-data dir, so the learning
 * state never leaks into the user's real cache — and wiping it is one `rm -rf`.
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

  redirectDonsetchState(
    env,
    process.env.MOKUN_DONSETCH_STATE_DIR?.trim() || path.join(mokunConfigDir(), "donsetch-home")
  );

  if (process.env.MOKUN_DONSETCH_PERSIST === "1") {
    delete env.DONSEEK_NO_DISK_STATE;
  } else {
    env.DONSEEK_NO_DISK_STATE = "1";
  }

  pinGhostChrome(env);
  return env;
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
