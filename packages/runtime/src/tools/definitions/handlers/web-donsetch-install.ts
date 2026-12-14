/**
 * Provisioning of the donsetch fetch engine. The app does not ship the binary
 * (AGPL-3.0, separate process): the first web use that finds none starts one
 * background download of the pinned upstream release into Mokun's own tools
 * folder. Nothing waits for it — until it lands `resolveDonsetchBinary`
 * answers null and the built-in reader serves every page.
 *
 * The pin (`scripts/donsetch-pin.json`, shipped as data next to the runtime)
 * decides tag, asset and SHA-256 per platform; there is no "latest" and no
 * mirror. The tarball is hashed while it streams to a private temp folder,
 * unpacked there whole by the system tar (the Windows build loads `pdfium.dll`
 * from beside the binary, the Linux x64 build its ONNX runtime) and placed with
 * one rename, so a running runtime never sees a half-written install and the
 * sha is checked before anything is executed. Runtime-side, not the agent shell: the sandbox
 * write-protects the config folder.
 */

import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import {
  chmod,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile
} from "node:fs/promises";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

import { opClass, startLearnedDeadline } from "../../../utils/learned-deadline.js";
import { isRecord } from "../../../utils/unknown-record.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import { mokunConfigDir } from "../../document/config-dir.js";
import { childSafeEnv } from "../../../platform/user-tool-env.js";

const execFileAsync = promisify(execFile);

/**
 * Wall clock of one download until latency samples exist (the release tarball is about 14 MB).
 * @provenance prior
 */
const INSTALL_PRIOR_MS = 180_000;
/**
 * What a stalled download may cost, however slow earlier ones were.
 * @provenance cap
 */
const INSTALL_CEILING_MS = 600_000;
/**
 * Largest tarball accepted; the pinned asset is 14 MB, so anything bigger is not it.
 * @provenance cap
 */
const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
/**
 * First wait after a transient failure; doubles per failure.
 * @provenance design
 */
const RETRY_BASE_MS = 5 * 60_000;
/**
 * Longest wait between attempts on a dead network.
 * @provenance cap
 */
const RETRY_CEILING_MS = 6 * 60 * 60_000;
/**
 * Age after which another runtime's leftover temp folder is considered abandoned.
 * @provenance design
 */
const STALE_TEMP_MS = 24 * 60 * 60_000;
/**
 * How long a release that would not start here stays skipped. Long enough not
 * to download it every session, short enough that a system update which adds
 * the missing instructions (Windows on Arm's x64 emulation gained AVX in one)
 * is noticed.
 * @provenance design
 */
const UNRUNNABLE_RECHECK_MS = 7 * 24 * 60 * 60_000;
/**
 * Wall clock of the `--version` start check: a few milliseconds natively, a
 * cold start under x64 emulation takes seconds.
 * @provenance cap
 */
const PROBE_TIMEOUT_MS = 30_000;

const SAFE_SEGMENT = /^[A-Za-z0-9][\w.+-]*$/;

/** The binary's name in a release of `target` (`<platform>-<arch>`, the pin key). */
export function donsetchBinaryName(target: string): string {
  return target.startsWith("win32-") ? "donsetch.exe" : "donsetch";
}

function hostTarget(): string {
  return `${process.platform}-${process.arch}`;
}

/**
 * The tar that reads Windows paths: System32's bsdtar. A GNU tar earlier on
 * PATH (Git for Windows, MSYS) takes `C:\…` for a remote host.
 */
export function systemTarCommand(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env
): string {
  if (platform !== "win32") return "tar";
  const systemTar = path.win32.join(env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  return existsSync(systemTar) ? systemTar : "tar";
}

export interface DonsetchPin {
  repo: string;
  tag: string;
  asset: string;
  sha256: string;
}

export type DonsetchInstallOutcome =
  | { status: "installed"; path: string }
  | { status: "unavailable"; reason: string };

/** The part of a response body reader the download uses. */
interface ByteReader {
  read(): Promise<{ done: boolean; value?: Uint8Array | undefined }>;
  cancel(): Promise<void>;
}

/** The part of `fetch` the install calls, so a test can stand in for it. */
export type DonsetchFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface DonsetchInstallDeps {
  fetch: DonsetchFetch;
  now: () => number;
  env: NodeJS.ProcessEnv;
  /** `<platform>-<arch>`, the key into the pin's `targets`. */
  target: string;
  /** Start the unpacked binary once; why it did not run, or undefined when it did. */
  probe: (binary: string) => Promise<string | undefined>;
}

/** Exit status as the OS names it: Windows NTSTATUS in hex (`0xc000001d`), else the number or signal. */
function exitStatus(error: unknown): string {
  const failure = error as { code?: unknown; signal?: unknown } | null;
  if (typeof failure?.signal === "string") return failure.signal;
  const code = failure?.code;
  if (typeof code === "number") {
    return code < 0 || code > 0xffff ? `0x${(code >>> 0).toString(16)}` : `exit ${code}`;
  }
  return unknownErrorMessage(error);
}

/**
 * Run `binary --version`. A release can be built for more than the machine
 * offers — upstream's Windows build needs AVX, which older x64 emulation on
 * Windows on Arm does not provide — and every fetch would then crash it again.
 */
async function probeBinary(binary: string): Promise<string | undefined> {
  try {
    await execFileAsync(binary, ["--version"], {
      timeout: PROBE_TIMEOUT_MS,
      windowsHide: true,
      env: childSafeEnv(process.env)
    });
    return undefined;
  } catch (error) {
    return exitStatus(error);
  }
}

function defaultDeps(): DonsetchInstallDeps {
  return {
    fetch: (url, init) => fetch(url, init),
    now: () => Date.now(),
    env: process.env,
    target: hostTarget(),
    probe: probeBinary
  };
}

/** A failure that says whether trying again can help. */
class InstallFailure extends Error {
  constructor(
    message: string,
    readonly permanent: boolean
  ) {
    super(message);
  }
}

function pinFileCandidates(env: NodeJS.ProcessEnv): string[] {
  const explicit = env.MOKUN_DONSETCH_PIN?.trim();
  const resources = env.MOKUN_RESOURCES?.trim();
  return [
    ...(explicit ? [explicit] : []),
    ...(resources
      ? [
          path.join(resources, "runtime", "donsetch-pin.json"),
          path.join(resources, "Resources", "runtime", "donsetch-pin.json")
        ]
      : [])
  ];
}

export type PinRead =
  | { kind: "none" }
  | { kind: "unsupported" }
  | { kind: "pin"; pin: DonsetchPin };

function parsePin(raw: unknown, target: string): PinRead {
  if (!isRecord(raw)) return { kind: "none" };
  const { repo, tag, targets } = raw;
  if (typeof repo !== "string" || typeof tag !== "string" || !isRecord(targets)) {
    return { kind: "none" };
  }
  const entry = targets[target];
  if (!isRecord(entry)) return { kind: "unsupported" };
  const { asset, sha256 } = entry;
  const valid =
    /^[\w.-]+\/[\w.-]+$/.test(repo) &&
    SAFE_SEGMENT.test(tag) &&
    typeof asset === "string" &&
    SAFE_SEGMENT.test(asset) &&
    typeof sha256 === "string" &&
    /^[0-9a-f]{64}$/.test(sha256);
  return valid ? { kind: "pin", pin: { repo, tag, asset, sha256 } } : { kind: "none" };
}

/** The pin for this platform, read from the data file the app ships next to the runtime. */
export function readDonsetchPin(
  env: NodeJS.ProcessEnv = process.env,
  target = hostTarget()
): PinRead {
  for (const file of pinFileCandidates(env)) {
    if (!existsSync(file)) continue;
    try {
      return parsePin(JSON.parse(readFileSync(file, "utf8")) as unknown, target);
    } catch (error) {
      noteSuppressedError("web-donsetch-install.readDonsetchPin", error, "probe");
    }
  }
  return { kind: "none" };
}

/** {@link readDonsetchPin} without blocking the event loop, for callers that are async anyway. */
async function readDonsetchPinAsync(env: NodeJS.ProcessEnv, target: string): Promise<PinRead> {
  for (const file of pinFileCandidates(env)) {
    try {
      return parsePin(JSON.parse(await readFile(file, "utf8")) as unknown, target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      noteSuppressedError("web-donsetch-install.readDonsetchPin", error, "probe");
    }
  }
  return { kind: "none" };
}

/** `<config>/tools/donsetch`: one folder per pinned tag below it. */
export function donsetchToolsDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.MOKUN_DONSETCH_TOOLS_DIR?.trim();
  return override || path.join(mokunConfigDir(), "tools", "donsetch");
}

function installedPath(pin: DonsetchPin, env: NodeJS.ProcessEnv, target: string): string {
  return path.join(donsetchToolsDir(env), pin.tag, donsetchBinaryName(target));
}

const UNRUNNABLE_PREFIX = ".unrunnable-";

/** Records when the pinned release last failed to start here, so a new session does not fetch it again. */
function unrunnableMarker(pin: DonsetchPin, env: NodeJS.ProcessEnv): string {
  return path.join(donsetchToolsDir(env), `${UNRUNNABLE_PREFIX}${pin.tag}`);
}

function recentlyUnrunnable(pin: DonsetchPin, env: NodeJS.ProcessEnv, now: number): boolean {
  if (!existsSync(unrunnableMarker(pin, env))) return false;
  try {
    const at = Number(readFileSync(unrunnableMarker(pin, env), "utf8"));
    return Number.isFinite(at) && now - at < UNRUNNABLE_RECHECK_MS;
  } catch (error) {
    noteSuppressedError("web-donsetch-install.recentlyUnrunnable", error, "probe");
    return false;
  }
}

function failureForStatus(status: number): InstallFailure {
  const retryable = status >= 500 || status === 408 || status === 429;
  return new InstallFailure(`HTTP ${status}`, !retryable);
}

/** Stream the pinned release asset to `file`; returns the SHA-256 of the bytes written. */
async function downloadAsset(
  pin: DonsetchPin,
  file: string,
  deps: DonsetchInstallDeps
): Promise<string> {
  const url = `https://github.com/${pin.repo}/releases/download/${pin.tag}/${pin.asset}`;
  const learned = startLearnedDeadline({
    key: opClass("fetch", "donsetch-install"),
    priorMs: INSTALL_PRIOR_MS,
    ceilingMs: INSTALL_CEILING_MS
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), learned.deadline.ms);
  try {
    const response = await deps.fetch(url, { signal: controller.signal });
    if (!response.ok || !response.body) throw failureForStatus(response.status);
    const declared = Number(response.headers.get("content-length") ?? "");
    if (declared > MAX_ARCHIVE_BYTES) throw new InstallFailure("asset larger than expected", true);
    const hash = createHash("sha256");
    let received = 0;
    const out = await open(file, "w");
    // The Tauri build's `ReadableStream` typings lack the async iterator, so the body is read by hand.
    const reader: ByteReader = response.body.getReader();
    try {
      for (;;) {
        const { done, value: chunk } = await reader.read();
        if (done || chunk === undefined) break;
        received += chunk.length;
        if (received > MAX_ARCHIVE_BYTES)
          throw new InstallFailure("asset larger than expected", true);
        hash.update(chunk);
        await out.write(chunk);
      }
    } finally {
      await reader
        .cancel()
        .catch((error: unknown) =>
          noteSuppressedError("web-donsetch-install.cancel", error, "best-effort")
        );
      await out.close();
    }
    if (Number.isFinite(declared) && declared > 0 && received !== declared) {
      throw new InstallFailure("download interrupted", false);
    }
    learned.settle("ok");
    return hash.digest("hex");
  } catch (error) {
    learned.settle(controller.signal.aborted ? "timeout" : "error");
    if (error instanceof InstallFailure) throw error;
    throw new InstallFailure(
      controller.signal.aborted ? "download timed out" : unknownErrorMessage(error),
      false
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Download, verify and place the pinned release: `<tools>/<tag>/donsetch[.exe]`
 * with whatever the archive carries beside it.
 * Stateless and safe to run in several runtimes at once — each works in its
 * own temp folder and the rename decides; the loser discards its copy.
 */
export async function installDonsetch(
  pin: DonsetchPin,
  deps: DonsetchInstallDeps = defaultDeps()
): Promise<string> {
  const root = donsetchToolsDir(deps.env);
  const finalDir = path.join(root, pin.tag);
  const binaryName = donsetchBinaryName(deps.target);
  const finalBinary = path.join(finalDir, binaryName);
  await mkdir(root, { recursive: true });
  const work = path.join(root, `.staging-${process.pid}-${randomBytes(4).toString("hex")}`);
  await mkdir(work);
  try {
    const archive = path.join(work, "archive.tgz");
    const got = await downloadAsset(pin, archive, deps);
    if (got !== pin.sha256) throw new InstallFailure("sha256 does not match the pin", true);
    // The hash above pins these bytes, so the system tar reads a known archive.
    try {
      await execFileAsync(systemTarCommand(), ["-xzf", archive, "-C", work], {
        windowsHide: true,
        env: childSafeEnv(process.env)
      });
    } catch (error) {
      throw new InstallFailure(`archive unreadable: ${unknownErrorMessage(error)}`, true);
    }
    const unpacked = path.join(work, binaryName);
    if (!existsSync(unpacked) || statSync(unpacked).size === 0) {
      throw new InstallFailure("archive holds no binary", true);
    }
    await rm(archive);
    await chmod(unpacked, 0o755);
    const notRunning = await deps.probe(unpacked);
    if (notRunning !== undefined) {
      await writeFile(unrunnableMarker(pin, deps.env), String(deps.now()));
      throw new InstallFailure(`does not run on this system (${notRunning})`, true);
    }
    try {
      await rename(work, finalDir);
    } catch (error) {
      // Another runtime won the rename; its copy is as verified as ours.
      if (!existsSync(finalBinary)) {
        noteSuppressedError("web-donsetch-install.installDonsetch", error, "probe");
        await rm(finalDir, { recursive: true, force: true });
        await rename(work, finalDir).catch((retry: unknown) => {
          if (!existsSync(finalBinary)) throw retry;
        });
      }
    }
    return finalBinary;
  } finally {
    // Windows keeps a binary that just crashed open while it reports the crash;
    // a folder left behind is pruned later and must not replace the real outcome.
    await rm(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(
      (error: unknown) => noteSuppressedError("web-donsetch-install.cleanup", error, "best-effort")
    );
  }
}

/** Remove other pinned versions and abandoned temp folders; the current tag stays. */
export async function pruneDonsetchTools(
  keepTag: string,
  env: NodeJS.ProcessEnv = process.env,
  now = Date.now()
): Promise<void> {
  const root = donsetchToolsDir(env);
  let names: string[];
  try {
    names = await readdir(root);
  } catch (error) {
    noteSuppressedError("web-donsetch-install.pruneDonsetchTools#list", error, "probe");
    return;
  }
  for (const name of names) {
    if (name === keepTag) continue;
    const full = path.join(root, name);
    try {
      if (name.startsWith(".staging-")) {
        if (now - (await stat(full)).mtimeMs < STALE_TEMP_MS) continue;
      } else if (name === `${UNRUNNABLE_PREFIX}${keepTag}`) {
        continue;
      } else if (name.startsWith(".") && !name.startsWith(UNRUNNABLE_PREFIX)) {
        continue;
      }
      await rm(full, { recursive: true, force: true });
    } catch (error) {
      noteSuppressedError("web-donsetch-install.pruneDonsetchTools#remove", error, "best-effort");
    }
  }
}

interface InstallState {
  inflight: Promise<DonsetchInstallOutcome> | null;
  failures: number;
  retryAt: number;
  /** A failure trying again cannot fix: this runtime stays on the fallback. */
  settledFor: string | null;
  pruned: boolean;
}

let state: InstallState = freshState();

function freshState(): InstallState {
  return { inflight: null, failures: 0, retryAt: 0, settledFor: null, pruned: false };
}

export function resetDonsetchInstallState(): void {
  state = freshState();
}

function unavailable(reason: string): DonsetchInstallOutcome {
  return { status: "unavailable", reason };
}

async function runGuarded(
  pin: DonsetchPin,
  deps: DonsetchInstallDeps
): Promise<DonsetchInstallOutcome> {
  try {
    const binary = await installDonsetch(pin, deps);
    state.failures = 0;
    await pruneDonsetchTools(pin.tag, deps.env, deps.now());
    console.info(`[donsetch] ${pin.tag} installed for web fetches`);
    return { status: "installed", path: binary };
  } catch (error) {
    const permanent = error instanceof InstallFailure && error.permanent;
    state.failures += 1;
    if (permanent) state.settledFor = pin.tag;
    state.retryAt =
      deps.now() + Math.min(RETRY_BASE_MS * 2 ** (state.failures - 1), RETRY_CEILING_MS);
    const why = unknownErrorMessage(error);
    console.warn(
      `[donsetch] ${pin.tag} not installed (${why}); web pages use the built-in reader${permanent ? " for this session" : ", next attempt later"}`
    );
    return unavailable(why);
  }
}

/**
 * Make sure the pinned binary is installed: joins a running download, keeps a
 * backoff after a failure, and never rejects. Without a pin file (dev, tests)
 * or for a platform the pin does not list, it does nothing.
 */
export function ensureDonsetchInstalled(
  override: Partial<DonsetchInstallDeps> = {}
): Promise<DonsetchInstallOutcome> {
  const deps = { ...defaultDeps(), ...override };
  const read = readDonsetchPin(deps.env, deps.target);
  if (read.kind === "none") return Promise.resolve(unavailable("no pin"));
  if (read.kind === "unsupported") {
    if (state.settledFor !== deps.target) {
      state.settledFor = deps.target;
      console.warn(
        `[donsetch] no pinned build for ${deps.target}; web pages use the built-in reader`
      );
    }
    return Promise.resolve(unavailable("unsupported platform"));
  }
  const { pin } = read;
  const binary = installedPath(pin, deps.env, deps.target);
  if (existsSync(binary)) return Promise.resolve({ status: "installed", path: binary });
  if (state.inflight) return state.inflight;
  if (state.settledFor === pin.tag) return Promise.resolve(unavailable("failed earlier"));
  if (recentlyUnrunnable(pin, deps.env, deps.now())) {
    state.settledFor = pin.tag;
    console.warn(
      `[donsetch] ${pin.tag} did not start on this system earlier; web pages use the built-in reader`
    );
    return Promise.resolve(unavailable("does not run here"));
  }
  if (deps.now() < state.retryAt) return Promise.resolve(unavailable("waiting to retry"));
  const run = runGuarded(pin, deps).finally(() => {
    if (state.inflight === run) state.inflight = null;
  });
  state.inflight = run;
  return run;
}

/**
 * The installed pinned binary, or null. The first hit also drops older pinned
 * versions once per process.
 */
export async function installedDonsetchBinary(
  env: NodeJS.ProcessEnv = process.env,
  target = hostTarget()
): Promise<string | null> {
  const read = await readDonsetchPinAsync(env, target);
  if (read.kind !== "pin") return null;
  const binary = installedPath(read.pin, env, target);
  if (
    !(await stat(binary).then(
      () => true,
      () => false
    ))
  )
    return null;
  if (!state.pruned) {
    state.pruned = true;
    void pruneDonsetchTools(read.pin.tag, env);
  }
  return binary;
}

/** Start the background download if nothing is installed; callers do not wait for it. */
export function requestDonsetchInstall(): void {
  void ensureDonsetchInstalled();
}
