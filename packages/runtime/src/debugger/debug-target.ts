/**
 * What a debug call starts: the adapter that fits the program, where its
 * program lies, and the arguments it is launched with.
 *
 * Python's adapter works inside the shell sandbox. lldb and Delve have to attach
 * to the process they start, which the sandbox forbids, so they run outside it
 * after the user approved that start (`leavesSandbox`).
 */

import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  defaultAppleToolProbe,
  findAppleDeveloperTool
} from "../platform/apple-developer-tools.js";
import { buildUserToolEnv, findUserTool, isExecutableFile } from "../platform/user-tool-env.js";

export type DebugAdapterId = "debugpy" | "delve" | "lldb";

export interface DebugLaunchRequest {
  /** Absolute path of a Python file, a Go file or package folder, or an executable. */
  program?: string;
  /** A Python module to run in place of a file (`pytest`). */
  module?: string;
  /** Go: run the tests of the package. */
  test: boolean;
  args: string[];
  cwd: string;
  workspaceRoot: string;
}

export interface DebugTarget {
  adapter: DebugAdapterId;
  leavesSandbox: boolean;
  /** Where the adapter is reached: its own stdio, or a loopback socket it dials. */
  connection: "stdio" | "dials-back";
  command: string;
  args: string[];
  launch: Record<string, unknown>;
  /** What to install when the adapter does not start. */
  installHint: string;
}

export type DebugTargetResult = DebugTarget | { error: string };

export interface DebugTargetProbe {
  /** Where a command of the user's PATH lies, or null. */
  findTool: (name: string) => string | null;
  findAppleTool: (name: string) => string | null;
  isExecutable: (filePath: string) => boolean;
}

function defaultProbe(): DebugTargetProbe {
  const env = buildUserToolEnv();
  const apple = defaultAppleToolProbe(isExecutableFile);
  return {
    findTool: (name) => findUserTool(name, env),
    findAppleTool: (name) => findAppleDeveloperTool(name, apple),
    isExecutable: isExecutableFile
  };
}

/** Which adapter a call needs, from the file it names alone. */
export function debugAdapterFor(
  request: Pick<DebugLaunchRequest, "module" | "program" | "test">
): DebugAdapterId | undefined {
  if (request.module) return "debugpy";
  if (!request.program) return undefined;
  const extension = path.extname(request.program).toLowerCase();
  if (extension === ".py") return "debugpy";
  if (request.test || extension === ".go") return "delve";
  const stats = statSync(request.program, { throwIfNoEntry: false });
  if (stats?.isDirectory()) return "delve";
  return stats ? "lldb" : undefined;
}

export function leavesSandbox(adapter: DebugAdapterId): boolean {
  return adapter !== "debugpy";
}

function pythonTarget(request: DebugLaunchRequest, probe: DebugTargetProbe): DebugTargetResult {
  const bin = process.platform === "win32" ? ["Scripts", "python.exe"] : ["bin", "python"];
  const python =
    [".venv", "venv"]
      .map((folder) => path.join(request.workspaceRoot, folder, ...bin))
      .find((candidate) => probe.isExecutable(candidate)) ??
    probe.findTool("python3") ??
    probe.findTool("python");
  if (!python) return { error: "no Python was found in the project's .venv or on the PATH" };
  return {
    adapter: "debugpy",
    leavesSandbox: false,
    connection: "stdio",
    command: python,
    args: ["-m", "debugpy.adapter"],
    launch: {
      ...(request.module ? { module: request.module } : { program: request.program }),
      args: request.args,
      cwd: request.cwd,
      python: [python],
      console: "internalConsole"
    },
    installHint: `${python} -m pip install debugpy`
  };
}

function goTarget(request: DebugLaunchRequest, probe: DebugTargetProbe): DebugTargetResult {
  const installHint = "go install github.com/go-delve/delve/cmd/dlv@latest";
  const dlv = probe.findTool("dlv");
  if (!dlv) return { error: `the Go debugger dlv is not installed: ${installHint}` };
  const program = request.program ?? request.workspaceRoot;
  return {
    adapter: "delve",
    leavesSandbox: true,
    connection: "dials-back",
    command: dlv,
    args: ["dap"],
    launch: {
      mode: request.test ? "test" : "debug",
      program: request.test && path.extname(program) === ".go" ? path.dirname(program) : program,
      args: request.args,
      cwd: request.cwd,
      outputMode: "remote",
      // Delve builds into the project otherwise, and leaves the binary there when it is killed.
      output: path.join(os.tmpdir(), `mokun-debug-${randomUUID()}`)
    },
    installHint
  };
}

function nativeTarget(request: DebugLaunchRequest, probe: DebugTargetProbe): DebugTargetResult {
  const installHint =
    process.platform === "darwin" ? "xcode-select --install" : "install LLVM's lldb package";
  if (!request.program || !probe.isExecutable(request.program)) {
    return {
      error: `${request.program ?? "program"} is not an executable. Python and Go sources are started directly; a compiled language needs its binary with debug information (-g, a debug build). For any other language, run its own debugger from the shell.`
    };
  }
  const adapter = probe.findAppleTool("lldb-dap") ?? probe.findTool("lldb-dap");
  if (!adapter) return { error: `lldb-dap is not installed: ${installHint}` };
  return {
    adapter: "lldb",
    leavesSandbox: true,
    connection: "stdio",
    command: adapter,
    args: [],
    launch: { program: request.program, args: request.args, cwd: request.cwd },
    installHint
  };
}

export function resolveDebugTarget(
  request: DebugLaunchRequest,
  probe: DebugTargetProbe = defaultProbe()
): DebugTargetResult {
  if (request.program && !existsSync(request.program)) {
    return { error: `${request.program} does not exist` };
  }
  switch (debugAdapterFor(request)) {
    case "debugpy":
      return pythonTarget(request, probe);
    case "delve":
      return goTarget(request, probe);
    case "lldb":
      return nativeTarget(request, probe);
    default:
      return { error: "name a program (or a Python module)" };
  }
}
