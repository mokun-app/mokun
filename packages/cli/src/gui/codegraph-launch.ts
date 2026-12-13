import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import os from "node:os";

import { getLoginShellEnv, noteSuppressedError } from "@mokun/runtime";

import type { EnabledMcpServer } from "./mcp-runtime.js";

/**
 * Deadline of the synchronous `node --version` probe of a candidate runtime. It blocks the boot
 * path, so it only bounds a hung binary.
 * @provenance cap
 */
const NODE_VERSION_PROBE_TIMEOUT_MS = 1500;

// ── Binary resolution ─────────────────────────────────────────────────────────

/** What the launcher needs to know about the host; faked in tests. */
export interface CodegraphLaunchProbe {
  platform: NodeJS.Platform;
  execPath: string;
  resourcesDir: string | undefined;
  existsSync(file: string): boolean;
  /** Directory of the runtime's own `@colbymchenry/codegraph` package, or null when it does not resolve. */
  resolvePackageDir(): string | null;
}

export interface CodegraphLauncher {
  command: string;
  /** Arguments that come before the CodeGraph subcommand (the npm shim path when node runs it). */
  prefixArgs: string[];
}

const SHIM_FILE = "npm-shim.js";
const PACKAGE_DIR = path.join("node_modules", "@colbymchenry", "codegraph");

function realProbe(): CodegraphLaunchProbe {
  return {
    platform: process.platform,
    execPath: process.execPath,
    resourcesDir: process.env.MOKUN_RESOURCES,
    existsSync: fs.existsSync,
    resolvePackageDir() {
      try {
        const require = createRequire(import.meta.url);
        return path.dirname(require.resolve("@colbymchenry/codegraph/package.json"));
      } catch (error) {
        noteSuppressedError("codegraph-launch.resolvePackageDir", error, "probe");
        return null;
      }
    }
  };
}

function bundledNode(probe: CodegraphLaunchProbe): string | null {
  const exe = probe.platform === "win32" ? "node.exe" : "node";
  if (path.basename(probe.execPath).toLowerCase() === exe) return probe.execPath;
  if (probe.resourcesDir) {
    const beside = path.join(probe.resourcesDir, exe);
    if (probe.existsSync(beside)) return beside;
  }
  return null;
}

function codegraphShim(probe: CodegraphLaunchProbe, node: string): string | null {
  const dirs = [
    probe.resolvePackageDir(),
    probe.resourcesDir ? path.join(probe.resourcesDir, "runtime", PACKAGE_DIR) : null,
    path.join(path.dirname(node), PACKAGE_DIR)
  ];
  for (const dir of dirs) {
    if (!dir) continue;
    const shim = path.join(dir, SHIM_FILE);
    if (probe.existsSync(shim)) return shim;
  }
  return null;
}

function systemCodegraph(probe: CodegraphLaunchProbe): string {
  const candidates = [
    ...(probe.resourcesDir ? [path.join(probe.resourcesDir, "codegraph")] : []),
    "/opt/homebrew/bin/codegraph",
    "/usr/local/bin/codegraph"
  ];
  return candidates.find((candidate) => probe.existsSync(candidate)) ?? "codegraph";
}

/**
 * How to start CodeGraph on every platform: the bundled node runs the npm shim of the package the
 * runtime itself ships (Mac, Linux and Windows bundles and dev alike, no `sh` wrapper). Only without
 * such a package does it fall back to a `codegraph` binary (Mac shim, Homebrew, PATH).
 */
export function resolveCodegraphLauncher(
  probe: CodegraphLaunchProbe = realProbe()
): CodegraphLauncher {
  const node = bundledNode(probe);
  const shim = node ? codegraphShim(probe, node) : null;
  if (node && shim) return { command: node, prefixArgs: [shim] };
  return { command: systemCodegraph(probe), prefixArgs: [] };
}

function nodeMajor(candidate: string): number | null {
  try {
    const version = execFileSync(candidate, ["--version"], {
      encoding: "utf8",
      timeout: NODE_VERSION_PROBE_TIMEOUT_MS,
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
    const match = version.match(/^v?(\d+)\./);
    return match ? Number(match[1]) : null;
  } catch (error) {
    noteSuppressedError("codegraph-manager.nodeMajor", error, "probe");
    return null;
  }
}

function versionSortKey(versionName: string): number[] {
  return versionName
    .replace(/^v/, "")
    .split(".")
    .map((part) => Number(part) || 0);
}

function compareVersionNames(a: string, b: string): number {
  const av = versionSortKey(a);
  const bv = versionSortKey(b);
  for (let i = 0; i < Math.max(av.length, bv.length); i += 1) {
    const diff = (av[i] ?? 0) - (bv[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function findNode22BinDir(): string | null {
  const home = os.homedir();
  const candidates: string[] = [];

  if (process.env.MOKUN_RESOURCES) {
    candidates.push(path.join(process.env.MOKUN_RESOURCES, "node"));
  }

  const nvmDir = path.join(home, ".nvm", "versions", "node");
  try {
    const versions = fs
      .readdirSync(nvmDir)
      .filter((name) => name.startsWith("v22."))
      .sort(compareVersionNames)
      .reverse();
    candidates.push(...versions.map((name) => path.join(nvmDir, name, "bin", "node")));
  } catch (error) {
    // nvm is optional.
    noteSuppressedError("codegraph-manager.findNode22BinDir", error, "probe");
  }

  candidates.push(
    path.join(home, ".local", "share", "fnm", "aliases", "22", "bin", "node"),
    path.join(home, ".local", "share", "fnm", "aliases", "default", "bin", "node"),
    "/opt/homebrew/opt/node@22/bin/node",
    "/usr/local/opt/node@22/bin/node",
    "/opt/homebrew/bin/node",
    "/usr/local/bin/node",
    process.execPath
  );

  for (const candidate of candidates) {
    if (!candidate || !fs.existsSync(candidate)) continue;
    if (nodeMajor(candidate) === 22) return path.dirname(candidate);
  }
  return null;
}

export function buildCodegraphEnv(): NodeJS.ProcessEnv {
  const base = getLoginShellEnv();
  const prefixes = [
    ...(base.MOKUN_RESOURCES || process.env.MOKUN_RESOURCES
      ? [String(base.MOKUN_RESOURCES || process.env.MOKUN_RESOURCES)]
      : []),
    findNode22BinDir()
  ].filter((value): value is string => !!value);
  const pathValue = [...prefixes, base.PATH ?? process.env.PATH ?? ""]
    .filter(Boolean)
    .join(path.delimiter);
  return {
    ...base,
    PATH: pathValue,
    // A platform package missing from the install must fail fast, never download a bundle.
    CODEGRAPH_NO_DOWNLOAD: "1",
    // codegraph >=0.9 collects anonymous telemetry by default; Mokun runs local
    // and offline, so opt out.
    CODEGRAPH_TELEMETRY: "0"
  };
}

/** The id the workspace's own CodeGraph server attaches under in code mode. */
export const CODEGRAPH_SERVER_ID = "codegraph-workspace";

/** A configured MCP server that is CodeGraph: the auto-attached id, or one launching the codegraph binary. */
export function isCodegraphServer(server: EnabledMcpServer): boolean {
  if (server.name === CODEGRAPH_SERVER_ID) return true;
  if (server.kind !== "stdio") return false;
  const base = (file: string) =>
    path
      .basename(file)
      .toLowerCase()
      .replace(/\.exe$/, "");
  if (base(server.command) === "codegraph") return true;
  const entry = server.args?.[0] ?? "";
  return (
    base(server.command) === "node" &&
    path.basename(entry) === SHIM_FILE &&
    entry.includes("codegraph")
  );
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
