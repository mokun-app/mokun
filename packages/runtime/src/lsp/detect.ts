import { accessSync, constants, existsSync, readdirSync } from "node:fs";
import path from "node:path";

import defaults from "./defaults.json" with { type: "json" };
import { getManagedLspBinDir, getManagedTypescriptLibDir } from "./managed-dir.js";
import {
  defaultAppleToolProbe,
  findAppleDeveloperTool,
  isAppleToolStandIn
} from "../platform/apple-developer-tools.js";
import { getLoginShellEnv } from "../platform/login-shell-env.js";
import { findUserTool } from "../platform/user-tool-env.js";
import type { DetectedServer, ServerConfig } from "../contracts/lsp-types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export interface DetectProbe {
  fileExists: (filePath: string) => boolean;
  isExecutable: (filePath: string) => boolean;
  /** Names in the folder itself, for `*.ext` root markers. */
  entries: (dir: string) => string[];
  /** The environment the user's own tools are looked up in. */
  toolEnv: () => NodeJS.ProcessEnv;
}

export const defaultDetectProbe: DetectProbe = {
  fileExists: (filePath) => existsSync(filePath),
  isExecutable(filePath) {
    if (!existsSync(filePath)) return false;
    try {
      accessSync(filePath, constants.X_OK);
      return true;
    } catch (error) {
      noteSuppressedError("detect.isExecutable", error, "probe");
      return false;
    }
  },
  entries(dir) {
    try {
      return readdirSync(dir);
    } catch (error) {
      noteSuppressedError("detect.entries", error, "probe");
      return [];
    }
  },
  // Not `process.env`: an app started from the Dock has launchd's PATH, which
  // names none of the folders gopls, rust-analyzer or gem programs live in.
  toolEnv: () => getLoginShellEnv()
};

const SERVER_DEFAULTS = defaults as Record<string, ServerConfig>;

/** Where a resolved binary came from — drives the badge in the settings row. */
export type LspServerSource = "project" | "managed" | "path";

export function resolveBinary(
  workspaceRoot: string,
  command: string,
  probe: DetectProbe
): { commandPath: string; source: LspServerSource } | null {
  // Order is the policy: the project's own server wins, because its version
  // matches the project's toolchain. Mokun's managed install is the fallback,
  // then a server the user installed themselves, then the one of the active
  // Xcode. The project's binaries are files the sandboxed model can write,
  // which is why every server (whatever its origin) is spawned inside the
  // shell sandbox.
  const candidates: Array<{ commandPath: string; source: LspServerSource }> = [
    { commandPath: path.join(workspaceRoot, "node_modules", ".bin", command), source: "project" },
    { commandPath: path.join(workspaceRoot, ".venv", "bin", command), source: "project" },
    { commandPath: path.join(workspaceRoot, "vendor", "bin", command), source: "project" },
    { commandPath: path.join(getManagedLspBinDir(), command), source: "managed" }
  ];
  for (const candidate of candidates) {
    if (probe.isExecutable(candidate.commandPath)) return candidate;
  }
  const appleTools = defaultAppleToolProbe(probe.isExecutable);
  const commandPath =
    findUserTool(command, probe.toolEnv(), {
      isFile: (filePath) =>
        probe.isExecutable(filePath) && !isAppleToolStandIn(filePath, appleTools)
    }) ?? findAppleDeveloperTool(command, appleTools);
  return commandPath ? { commandPath, source: "path" } : null;
}

export function hasRootMarker(
  workspaceRoot: string,
  markers: readonly string[],
  probe: DetectProbe
): boolean {
  return markers.some((marker) =>
    marker.startsWith("*")
      ? probe.entries(workspaceRoot).some((name) => name.endsWith(marker.slice(1)))
      : probe.fileExists(path.join(workspaceRoot, marker))
  );
}

function scoreServer(config: ServerConfig): number {
  return config.isLinter ? 0 : 1;
}

/** The TypeScript that judges the project: its own copy, else the managed one. */
function typescriptFor(
  workspaceRoot: string,
  probe: DetectProbe
): { lib: string; compiler: string; source: LspServerSource } {
  const modules = path.join(workspaceRoot, "node_modules");
  const lib = path.join(modules, "typescript", "lib");
  return probe.fileExists(lib)
    ? { lib, compiler: path.join(modules, ".bin", "tsc"), source: "project" }
    : {
        lib: getManagedTypescriptLibDir(),
        compiler: path.join(getManagedLspBinDir(), "tsc"),
        source: "managed"
      };
}

/**
 * typescript-language-server drives the `tsserver.js` of a TypeScript copy and
 * exits when it finds none. TypeScript 7 ships without that file and answers as
 * a language server itself, so such a copy is started directly. The managed
 * copy is named to the server only when the project has no TypeScript: an
 * explicit `tsserver.path` overrides the project's version and would analyse it
 * with the wrong compiler.
 */
function resolveTypescript(
  config: ServerConfig,
  workspaceRoot: string,
  probe: DetectProbe
): ResolvedServer | null {
  const { lib, compiler, source } = typescriptFor(workspaceRoot, probe);
  const resolved = resolveBinary(workspaceRoot, config.command, probe);
  const hasServerFile = probe.fileExists(path.join(lib, "tsserver.js"));
  const isOwnServer = !hasServerFile && probe.fileExists(lib) && probe.isExecutable(compiler);
  // The managed copy never displaces a server the project brings itself.
  if (isOwnServer && (source === "project" || resolved?.source !== "project")) {
    const args = ["--lsp", "--stdio"];
    return { commandPath: compiler, source, config: { ...config, args, pullsDiagnostics: true } };
  }
  if (!resolved) return null;
  return source === "managed" && hasServerFile
    ? { ...resolved, config: { ...config, initOptions: { tsserver: { path: lib } } } }
    : { ...resolved, config };
}

export interface ResolvedServer {
  commandPath: string;
  source: LspServerSource;
  /** The catalog entry as this workspace needs it (arguments, `initOptions`). */
  config: ServerConfig;
}

/** The program that serves `id` in this workspace, or null when none is installed. */
export function resolveServer(
  id: string,
  config: ServerConfig,
  workspaceRoot: string,
  probe: DetectProbe
): ResolvedServer | null {
  if (id === "typescript") return resolveTypescript(config, workspaceRoot, probe);
  const resolved = resolveBinary(workspaceRoot, config.command, probe);
  return resolved ? { ...resolved, config } : null;
}

/** Sync detection — safe to call from prompt builders. Never throws. */
export function detectLspServers(
  workspaceRoot: string,
  probe: DetectProbe = defaultDetectProbe
): DetectedServer[] {
  try {
    const resolvedRoot = path.resolve(workspaceRoot);
    const candidates: DetectedServer[] = [];

    for (const [id, config] of Object.entries(SERVER_DEFAULTS)) {
      if (config.disabled) continue;
      if (!hasRootMarker(resolvedRoot, config.rootMarkers, probe)) continue;
      const resolved = resolveServer(id, config, resolvedRoot, probe);
      if (!resolved) continue;
      candidates.push({
        id,
        config: resolved.config,
        commandPath: resolved.commandPath,
        workspaceRoot: resolvedRoot
      });
    }

    const covered = new Set<string>();
    const selected: DetectedServer[] = [];
    for (const server of candidates.sort((a, b) => scoreServer(b.config) - scoreServer(a.config))) {
      const extensions = server.config.fileTypes.filter((ext) => !covered.has(ext));
      if (extensions.length === 0) continue;
      for (const ext of extensions) covered.add(ext);
      selected.push(server);
    }

    return selected;
  } catch (error) {
    noteSuppressedError("detect.detectLspServers", error, "probe");
    return [];
  }
}

export function findServerForExtension(
  workspaceRoot: string,
  ext: string,
  probe: DetectProbe = defaultDetectProbe
): DetectedServer | null {
  const normalized = ext.startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
  return (
    detectLspServers(workspaceRoot, probe).find((server) =>
      server.config.fileTypes.includes(normalized)
    ) ?? null
  );
}
