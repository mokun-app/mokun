/**
 * Starts a debug adapter and hands back the two streams it is spoken to over.
 * Delve has no stdio mode: it dials back to a loopback port opened for it, which
 * takes that one connection and closes.
 */

import type { ChildProcessWithoutNullStreams } from "node:child_process";
import net, { type AddressInfo } from "node:net";
import path from "node:path";
import type { Readable, Writable } from "node:stream";

import { killProcessGroup, trackProcessGroup } from "../platform/process-group.js";
import { spawnToolServer } from "../sandbox/spawn-tool-server.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import type { DebugTarget } from "./debug-target.js";

/**
 * Time for an adapter that dials back to do so.
 * @provenance cap
 */
const DIAL_BACK_TIMEOUT_MS = 15_000;
/**
 * Last characters an adapter wrote to stderr, kept for the error message.
 * @provenance cap
 */
const STDERR_TAIL_CHARS = 1_000;

export interface DebugAdapterProcess {
  input: Readable;
  output: Writable;
  /** Ends the adapter and everything it started. */
  kill: () => void;
}

interface AdapterStart {
  target: DebugTarget;
  workspaceRoot: string;
  /** The user approved this start outside the sandbox. */
  approvedOutsideSandbox: boolean;
  onExit: (reason: string) => void;
}

function spawnAdapter(start: AdapterStart, extraArgs: string[]): ChildProcessWithoutNullStreams {
  const { target, workspaceRoot, approvedOutsideSandbox } = start;
  const proc = spawnToolServer({
    command: target.command,
    args: [...target.args, ...extraArgs],
    cwd: workspaceRoot,
    sandboxWorkspace: workspaceRoot,
    extraReadOnlyPaths: [path.dirname(target.command)],
    approvedOutsideSandbox,
    detached: true
  });
  const release = trackProcessGroup(proc.pid);
  let stderr = "";
  proc.stderr.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString("utf8")).slice(-STDERR_TAIL_CHARS);
  });
  proc.on("error", (error) => start.onExit(unknownErrorMessage(error)));
  proc.on("close", () => {
    release();
    start.onExit(["the debugger ended", stderr.trim()].filter(Boolean).join(": "));
  });
  return proc;
}

async function acceptDialBack(start: AdapterStart): Promise<DebugAdapterProcess> {
  const server = net.createServer({ pauseOnConnect: true });
  server.maxConnections = 1;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  let proc: ChildProcessWithoutNullStreams | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const socket = await new Promise<net.Socket>((resolve, reject) => {
      server.once("connection", resolve);
      timer = setTimeout(
        () => reject(new Error("the debugger did not connect")),
        DIAL_BACK_TIMEOUT_MS
      );
      const onExit = (reason: string): void => {
        reject(new Error(reason));
        start.onExit(reason);
      };
      proc = spawnAdapter({ ...start, onExit }, [`--client-addr=127.0.0.1:${port}`]);
      proc.stdout.resume();
    });
    socket.on("error", (error) => start.onExit(unknownErrorMessage(error)));
    socket.resume();
    return {
      input: socket,
      output: socket,
      kill: () => {
        socket.destroy();
        killProcessGroup(proc?.pid);
      }
    };
  } catch (error) {
    killProcessGroup(proc?.pid);
    throw error;
  } finally {
    clearTimeout(timer);
    server.close();
  }
}

export async function startDebugAdapter(start: AdapterStart): Promise<DebugAdapterProcess> {
  if (start.target.connection === "dials-back") return acceptDialBack(start);
  const proc = spawnAdapter(start, []);
  return { input: proc.stdout, output: proc.stdin, kill: () => killProcessGroup(proc.pid) };
}
