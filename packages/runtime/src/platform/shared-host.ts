/**
 * What every process shared by all runtimes of one user has in common: where it
 * listens, how both ends frame messages, how it makes sure to be the only one,
 * and how a runtime reaches it or starts it. Owners: the ONNX model host
 * (`embeddings/model-host.ts`) and the chat engine host
 * (`local-engine/engine-host.ts`).
 */

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, openSync, unlinkSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { hostSpawnCwd } from "./host-spawn-cwd.js";
import { isOwnFolder } from "./own-folder.js";
import { childSafeEnv } from "./user-tool-env.js";

export type SharedHostKind = "embeddings" | "reranker" | "engine";

/**
 * How long a runtime waits for a host it started to listen. A host is a plain
 * Node start plus one bundle (well under a second); past this it is broken.
 * @provenance cap
 */
const HOST_LISTEN_DEADLINE_MS = 10_000;
/** Pause between connect attempts while a just-started host comes up.
 * @provenance design */
const CONNECT_RETRY_MS = 100;

export interface SharedHostAddress {
  /** Socket path or Windows pipe name. */
  address: string;
  /** Directory the socket lives in, created private to this user. */
  dir?: string;
}

/** The directory this user's hosts listen in; none on Windows, where pipes have no folder. */
export function sharedHostDir(
  input: Pick<SharedHostAddressInput, "platform" | "env" | "tempRoot" | "uid"> = {}
): string | undefined {
  const platform = input.platform ?? process.platform;
  if (platform === "win32") return undefined;
  const env = input.env ?? process.env;
  const uid = input.uid ?? (typeof process.getuid === "function" ? process.getuid() : 0);
  const base = (platform === "linux" && env.XDG_RUNTIME_DIR) || (input.tempRoot ?? os.tmpdir());
  return path.join(base, `mokun-models-${uid}`);
}

export interface SharedHostAddressInput {
  kind: SharedHostKind;
  /** What makes two runtimes share one host: the same user, and for a build-bound host the same build. */
  identity: readonly string[];
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  tempRoot?: string;
  uid?: number;
}

/**
 * Where the shared host of `kind` listens: a named pipe on Windows, else a
 * Unix socket in a directory only this user can open (macOS `TMPDIR` is already
 * per user; Linux prefers `XDG_RUNTIME_DIR`). The name carries a hash of the
 * identity, so two installs (or an isolated HOME) never talk to each other's
 * host, and the path stays far below the ~104-byte socket limit.
 */
export function sharedHostAddress(input: SharedHostAddressInput): SharedHostAddress {
  const hash = createHash("sha256").update(input.identity.join("\0")).digest("hex").slice(0, 16);
  const name = `mokun-${input.kind}-${hash}`;
  const dir = sharedHostDir(input);
  if (!dir) return { address: `\\\\.\\pipe\\${name}` };
  return { address: path.join(dir, `${name}.sock`), dir };
}

/** One JSON message per line: the framing both ends of a host connection speak. */
export function encodeHostMessage(message: unknown): string {
  return `${JSON.stringify(message)}\n`;
}

/** Splits a byte stream into messages; a line that is not JSON goes to `onBadLine`. */
export function hostMessageReader(
  onMessage: (message: Record<string, unknown>) => void,
  onBadLine: (line: string) => void
): (chunk: Buffer | string) => void {
  let buffered = "";
  return (chunk) => {
    buffered += chunk.toString();
    let end: number;
    while ((end = buffered.indexOf("\n")) >= 0) {
      const line = buffered.slice(0, end);
      buffered = buffered.slice(end + 1);
      if (!line) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        onBadLine(line);
        continue;
      }
      if (parsed && typeof parsed === "object") onMessage(parsed as Record<string, unknown>);
      else onBadLine(line);
    }
  };
}

/** A socket file whose host died stays behind; only a live host answers a connect. */
export function connectHost(address: string): Promise<net.Socket | null> {
  // Under a temp folder all users share, another one could listen where ours should.
  if (process.platform !== "win32" && !isOwnFolder(path.dirname(address))) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const socket = net.connect(address);
    socket.once("connect", () => {
      socket.removeAllListeners("error");
      resolve(socket);
    });
    socket.once("error", () => resolve(null));
  });
}

function listen(server: net.Server, address: string): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(address, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

/**
 * Makes `server` the one host at `address`, taking over the socket file of a
 * dead one. False when another live host already listens there (two runtimes
 * raced to start one).
 */
export async function listenAsOnlyHost(
  server: net.Server,
  { address, dir }: SharedHostAddress
): Promise<boolean> {
  if (dir) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (!isOwnFolder(dir)) throw new Error("The folder shared hosts listen in is not ours");
  }
  try {
    await listen(server, address);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") return false;
  }
  const live = await connectHost(address);
  live?.destroy();
  if (live) return false;
  if (existsSync(address)) unlinkSync(address);
  await listen(server, address);
  return true;
}

export interface SharedHostLaunch {
  /** The host's entry file and its arguments. */
  entry: string;
  args: readonly string[];
  /** Name of its log file in `MOKUN_LOG_DIR`. */
  logName: string;
}

/** Starts a host that outlives this runtime. */
function startHost(launch: SharedHostLaunch): void {
  try {
    const logDir = process.env.MOKUN_LOG_DIR;
    let stderr: number | "ignore" = "ignore";
    if (logDir) {
      mkdirSync(logDir, { recursive: true });
      stderr = openSync(path.join(logDir, launch.logName), "a");
    }
    const child = spawn(process.execPath, [launch.entry, ...launch.args], {
      cwd: hostSpawnCwd(),
      detached: true,
      stdio: ["ignore", "ignore", stderr],
      windowsHide: true,
      // The runtime's own variables locate the bundle and the models; the login shell is not needed.
      env: childSafeEnv(process.env)
    });
    child.on("error", (error) => noteSuppressedError("shared-host.spawn", error, "best-effort"));
    child.unref();
  } catch (error) {
    noteSuppressedError("shared-host.spawn", error, "best-effort");
  }
}

/** Connects to the host at `address`, starting it when none answers; null when it does not come up. */
export async function connectOrStartHost(
  address: string,
  launch: SharedHostLaunch,
  options: { listenDeadlineMs?: number | undefined; stillWanted?: () => boolean } = {}
): Promise<net.Socket | null> {
  let socket = await connectHost(address);
  if (socket) return socket;
  startHost(launch);
  const deadline = Date.now() + (options.listenDeadlineMs ?? HOST_LISTEN_DEADLINE_MS);
  while (!socket && Date.now() < deadline && (options.stillWanted?.() ?? true)) {
    await new Promise((resolve) => setTimeout(resolve, CONNECT_RETRY_MS));
    socket = await connectHost(address);
  }
  return socket;
}
