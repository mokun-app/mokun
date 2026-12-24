/**
 * Provisioning of the donsetch fetch engine. The app does not ship the binary
 * (AGPL-3.0, separate process): the first web use that finds none starts one
 * background download of the pinned upstream release into Mokun's own tools
 * folder. Nothing waits for it — until it lands `resolveDonsetchBinary`
 * answers null and the built-in reader serves every page.
 *
 * The pin (`scripts/donsetch-pin.json`, shipped as data next to the runtime)
 * decides tag, asset and SHA-256 per platform; there is no "latest" and no
 * mirror. `platform/pinned-archive-install.ts` downloads, verifies and places
 * it whole (the Windows build loads `pdfium.dll` from beside the binary, the
 * Linux x64 build its ONNX runtime). Runtime-side, not the agent shell: the
 * sandbox write-protects the config folder.
 */

import { existsSync, readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import {
  InstallFailure,
  installPinnedArchive,
  probeBinary,
  prunePinnedInstalls,
  recentlyUnrunnable,
  type PinnedInstallDeps
} from "../../../platform/pinned-archive-install.js";
import { isRecord } from "../../../utils/unknown-record.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import { mokunConfigDir } from "../../../utils/config-dir.js";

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
const SAFE_SEGMENT = /^[A-Za-z0-9][\w.+-]*$/;

/** The binary's name in a release of `target` (`<platform>-<arch>`, the pin key). */
export function donsetchBinaryName(target: string): string {
  return target.startsWith("win32-") ? "donsetch.exe" : "donsetch";
}

function hostTarget(): string {
  return `${process.platform}-${process.arch}`;
}

export interface DonsetchPin {
  repo: string;
  tag: string;
  asset: string;
  sha256: string;
}

export type DonsetchInstallOutcome =
  { status: "installed"; path: string } | { status: "unavailable"; reason: string };

export interface DonsetchInstallDeps extends PinnedInstallDeps {
  env: NodeJS.ProcessEnv;
  /** `<platform>-<arch>`, the key into the pin's `targets`. */
  target: string;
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
  { kind: "none" } | { kind: "unsupported" } | { kind: "pin"; pin: DonsetchPin };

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

/** Download, verify and place the pinned release: `<tools>/<tag>/donsetch[.exe]`. */
export function installDonsetch(
  pin: DonsetchPin,
  deps: DonsetchInstallDeps = defaultDeps()
): Promise<string> {
  return installPinnedArchive(
    {
      name: "donsetch",
      root: donsetchToolsDir(deps.env),
      tag: pin.tag,
      url: `https://github.com/${pin.repo}/releases/download/${pin.tag}/${pin.asset}`,
      sha256: pin.sha256,
      binary: donsetchBinaryName(deps.target),
      maxBytes: MAX_ARCHIVE_BYTES
    },
    deps
  );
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
    await prunePinnedInstalls(donsetchToolsDir(deps.env), pin.tag, deps.now());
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
  if (recentlyUnrunnable(donsetchToolsDir(deps.env), pin.tag, deps.now())) {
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
    void prunePinnedInstalls(donsetchToolsDir(env), read.pin.tag);
  }
  return binary;
}

/** Start the background download if nothing is installed; callers do not wait for it. */
export function requestDonsetchInstall(): void {
  void ensureDonsetchInstalled();
}
