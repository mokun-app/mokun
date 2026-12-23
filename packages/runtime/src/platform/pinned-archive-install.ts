/**
 * Installs a pinned upstream release into a tools folder: the archive is hashed
 * while it streams to a private temp folder, unpacked there whole by the system
 * tar (a binary may need the libraries beside it) and placed with one rename,
 * so a running runtime never sees a half-written install and nothing is
 * executed before its SHA-256 matched. The caller owns the pin, where it comes
 * from and when to install.
 */

import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { chmod, mkdir, open, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { opClass, startLearnedDeadline } from "../utils/learned-deadline.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { childSafeEnv } from "./user-tool-env.js";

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

/** The part of a response body reader the download uses. */
interface ByteReader {
  read(): Promise<{ done: boolean; value?: Uint8Array | undefined }>;
  cancel(): Promise<void>;
}

/** The part of `fetch` the install calls, so a test can stand in for it. */
export type InstallFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface PinnedArchive {
  /** Names the release in learned deadlines, e.g. `donsetch`. */
  name: string;
  /** Tools folder; each installed release is one folder below it. */
  root: string;
  tag: string;
  url: string;
  sha256: string;
  /** The binary inside the archive, relative to its root. */
  binary: string;
  /** Largest archive accepted; the pinned size is known, so more is not it. */
  maxBytes: number;
}

export interface PinnedInstallDeps {
  fetch: InstallFetch;
  now: () => number;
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
 * offers (a Windows build that needs AVX under older x64 emulation on Windows
 * on Arm), and every use would then crash it again.
 */
export async function probeBinary(binary: string): Promise<string | undefined> {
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

/** A failure that says whether trying again can help. */
export class InstallFailure extends Error {
  constructor(
    message: string,
    readonly permanent: boolean
  ) {
    super(message);
  }
}

const UNRUNNABLE_PREFIX = ".unrunnable-";

/** Records when the pinned release last failed to start here, so a new session does not fetch it again. */
function unrunnableMarker(root: string, tag: string): string {
  return path.join(root, `${UNRUNNABLE_PREFIX}${tag}`);
}

/** Whether the release failed to start on this system within the recheck time. */
export function recentlyUnrunnable(root: string, tag: string, now: number): boolean {
  const marker = unrunnableMarker(root, tag);
  if (!existsSync(marker)) return false;
  try {
    const at = Number(readFileSync(marker, "utf8"));
    return Number.isFinite(at) && now - at < UNRUNNABLE_RECHECK_MS;
  } catch (error) {
    noteSuppressedError("pinned-archive-install.recentlyUnrunnable", error, "probe");
    return false;
  }
}

function failureForStatus(status: number): InstallFailure {
  const retryable = status >= 500 || status === 408 || status === 429;
  return new InstallFailure(`HTTP ${status}`, !retryable);
}

/** Stream the pinned release asset to `file`; returns the SHA-256 of the bytes written. */
async function downloadAsset(
  { name, url, maxBytes }: PinnedArchive,
  file: string,
  deps: PinnedInstallDeps
): Promise<string> {
  const learned = startLearnedDeadline({
    key: opClass("fetch", `${name}-install`),
    priorMs: INSTALL_PRIOR_MS,
    ceilingMs: INSTALL_CEILING_MS
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), learned.deadline.ms);
  try {
    const response = await deps.fetch(url, { signal: controller.signal });
    if (!response.ok || !response.body) throw failureForStatus(response.status);
    const declared = Number(response.headers.get("content-length") ?? "");
    if (declared > maxBytes) throw new InstallFailure("asset larger than expected", true);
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
        if (received > maxBytes) throw new InstallFailure("asset larger than expected", true);
        hash.update(chunk);
        await out.write(chunk);
      }
    } finally {
      await reader
        .cancel()
        .catch((error: unknown) =>
          noteSuppressedError("pinned-archive-install.cancel", error, "best-effort")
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
 * Download, verify and place the release: `<root>/<tag>/<binary>` with whatever
 * the archive carries beside it. Stateless and safe to run in several runtimes
 * at once: each works in its own temp folder and the rename decides; the loser
 * discards its copy.
 */
export async function installPinnedArchive(
  release: PinnedArchive,
  deps: PinnedInstallDeps
): Promise<string> {
  const { root, tag } = release;
  const finalDir = path.join(root, tag);
  const finalBinary = path.join(finalDir, release.binary);
  await mkdir(root, { recursive: true });
  const work = path.join(root, `.staging-${process.pid}-${randomBytes(4).toString("hex")}`);
  await mkdir(work);
  try {
    const archive = path.join(work, "archive.tgz");
    const got = await downloadAsset(release, archive, deps);
    if (got !== release.sha256) throw new InstallFailure("sha256 does not match the pin", true);
    // The hash above pins these bytes, so the system tar reads a known archive.
    try {
      await execFileAsync(systemTarCommand(), ["-xzf", archive, "-C", work], {
        windowsHide: true,
        env: childSafeEnv(process.env)
      });
    } catch (error) {
      throw new InstallFailure(`archive unreadable: ${unknownErrorMessage(error)}`, true);
    }
    const unpacked = path.join(work, release.binary);
    if (!existsSync(unpacked) || statSync(unpacked).size === 0) {
      throw new InstallFailure("archive holds no binary", true);
    }
    await rm(archive);
    await chmod(unpacked, 0o755);
    const notRunning = await deps.probe(unpacked);
    if (notRunning !== undefined) {
      await writeFile(unrunnableMarker(root, tag), String(deps.now()));
      throw new InstallFailure(`does not run on this system (${notRunning})`, true);
    }
    try {
      await rename(work, finalDir);
    } catch (error) {
      // Another runtime won the rename; its copy is as verified as ours.
      if (!existsSync(finalBinary)) {
        noteSuppressedError("pinned-archive-install.place", error, "probe");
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
      (error: unknown) =>
        noteSuppressedError("pinned-archive-install.cleanup", error, "best-effort")
    );
  }
}

/** Remove other pinned versions and abandoned temp folders; the current tag stays. */
export async function prunePinnedInstalls(
  root: string,
  keepTag: string,
  now = Date.now()
): Promise<void> {
  let names: string[];
  try {
    names = await readdir(root);
  } catch (error) {
    noteSuppressedError("pinned-archive-install.prune#list", error, "probe");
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
      noteSuppressedError("pinned-archive-install.prune#remove", error, "best-effort");
    }
  }
}
