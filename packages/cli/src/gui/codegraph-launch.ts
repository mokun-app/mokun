import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { getLoginShellEnv, noteSuppressedError } from "@mokun/runtime";

import type { EnabledMcpServer } from "./mcp-runtime.js";

/** What the launcher needs to know about the host; faked in tests. */
export interface CodegraphLaunchProbe {
  platform: NodeJS.Platform;
  execPath: string;
  resourcesDir: string | undefined;
  existsSync(file: string): boolean;
  /** Directory of the `@mokun/codegraph` package, or null when it does not resolve. */
  resolvePackageDir(): string | null;
}

export interface CodegraphLauncher {
  command: string;
  /** Arguments that come before the CodeGraph subcommand: node flags and the entry script. */
  prefixArgs: string[];
}

const ENTRY_FILE = path.join("dist", "bin", "codegraph.js");

/**
 * V8 compiles the tree-sitter grammars on a background thread; its optimizing tier can exhaust the
 * compiler's arena and abort the whole process. The baseline compiler cannot, at some cost in
 * index time, and the flag only takes effect on the command line.
 */
const WASM_BASELINE_FLAG = "--liftoff-only";

function realProbe(): CodegraphLaunchProbe {
  return {
    platform: process.platform,
    execPath: process.execPath,
    resourcesDir: process.env.MOKUN_RESOURCES,
    existsSync: fs.existsSync,
    resolvePackageDir() {
      try {
        const require = createRequire(import.meta.url);
        return path.dirname(require.resolve("@mokun/codegraph/package.json"));
      } catch (error) {
        noteSuppressedError("codegraph-launch.resolvePackageDir", error, "probe");
        return null;
      }
    }
  };
}

/** The Node that runs the runtime; the Resources one when the host process is the app shell. */
function bundledNode(probe: CodegraphLaunchProbe): string {
  const exe = probe.platform === "win32" ? "node.exe" : "node";
  if (path.basename(probe.execPath).toLowerCase() === exe) return probe.execPath;
  if (probe.resourcesDir) {
    const beside = path.join(probe.resourcesDir, exe);
    if (probe.existsSync(beside)) return beside;
  }
  return probe.execPath;
}

/**
 * How to start CodeGraph on every platform: the bundled Node runs the entry of the
 * `@mokun/codegraph` package the CLI ships, directly (no shell wrapper, no `.cmd`).
 */
export function resolveCodegraphLauncher(
  probe: CodegraphLaunchProbe = realProbe()
): CodegraphLauncher {
  const packageDir =
    probe.resolvePackageDir() ??
    path.join(probe.resourcesDir ?? "", "runtime", "node_modules", "@mokun", "codegraph");
  return {
    command: bundledNode(probe),
    prefixArgs: [WASM_BASELINE_FLAG, path.join(packageDir, ENTRY_FILE)]
  };
}

export function buildCodegraphEnv(): NodeJS.ProcessEnv {
  return { ...getLoginShellEnv() };
}

/** The id the workspace's own CodeGraph server attaches under in code mode. */
export const CODEGRAPH_SERVER_ID = "codegraph-workspace";

const baseName = (file: string) =>
  path
    .basename(file)
    .toLowerCase()
    .replace(/\.exe$/, "");

/**
 * A configured MCP server that is CodeGraph: the auto-attached id, or one launching it. Configs a
 * user saved with an earlier launch (the `codegraph` binary, or `node …/npm-shim.js`) still count.
 */
export function isCodegraphServer(server: EnabledMcpServer): boolean {
  if (server.name === CODEGRAPH_SERVER_ID) return true;
  if (server.kind !== "stdio") return false;
  if (baseName(server.command) === "codegraph") return true;
  if (baseName(server.command) !== "node") return false;
  const entry = (server.args ?? []).find((arg) => !arg.startsWith("-")) ?? "";
  const file = path.basename(entry);
  return entry.includes("codegraph") && (file === "npm-shim.js" || file === "codegraph.js");
}

export function getCodegraphMcpConfig(workspaceRoot: string, id: string) {
  const launcher = resolveCodegraphLauncher();
  return {
    id,
    command: launcher.command,
    args: [...launcher.prefixArgs, "serve", "--mcp", "-p", workspaceRoot],
    cwd: workspaceRoot,
    env: buildCodegraphEnv() as Record<string, string>,
    // The code index only answers queries about the workspace; its tools ship
    // no MCP annotations, so the host declares them read-only.
    readOnly: true
  };
}
