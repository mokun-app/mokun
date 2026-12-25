import { accessSync, constants, existsSync } from "node:fs";
import path from "node:path";

import defaults from "../lsp/defaults.json" with { type: "json" };
import { getManagedLspBinDir, getManagedTypescriptLibDir } from "./lsp-managed-dir.js";
import type { DetectedServer, ServerConfig } from "../contracts/lsp-types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export interface DetectProbe {
  fileExists: (filePath: string) => boolean;
  isExecutable: (filePath: string) => boolean;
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
  }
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
  // and PATH stays last for users who installed a server themselves. PATH
  // cannot be first — a Dock-launched app sees launchd's PATH, so it is the
  // least reliable source, not the most. The project's binaries are files the
  // sandboxed model can write, which is why every server (whatever its origin)
  // is spawned inside the shell sandbox.
  const candidates: Array<{ commandPath: string; source: LspServerSource }> = [
    { commandPath: path.join(workspaceRoot, "node_modules", ".bin", command), source: "project" },
    { commandPath: path.join(workspaceRoot, ".venv", "bin", command), source: "project" },
    { commandPath: path.join(getManagedLspBinDir(), command), source: "managed" }
  ];
  for (const candidate of candidates) {
    if (probe.isExecutable(candidate.commandPath)) return candidate;
  }
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const commandPath = path.join(dir, command);
    if (probe.isExecutable(commandPath)) return { commandPath, source: "path" };
  }
  return null;
}

function hasRootMarker(workspaceRoot: string, markers: string[], probe: DetectProbe): boolean {
  return markers.some((marker) => probe.fileExists(path.join(workspaceRoot, marker)));
}

function scoreServer(config: ServerConfig): number {
  return config.isLinter ? 0 : 1;
}

/**
 * typescript-language-server resolves TypeScript from the workspace and exits
 * when it finds none. Point it at the managed copy in exactly that case — never
 * when the project has its own, because an explicit `tsserver.path` OVERRIDES
 * the workspace version and would analyse the project with the wrong compiler.
 */
function withResolvedInitOptions(
  id: string,
  config: ServerConfig,
  workspaceRoot: string,
  probe: DetectProbe
): ServerConfig {
  if (id !== "typescript" || config.initOptions) return config;
  if (probe.fileExists(path.join(workspaceRoot, "node_modules", "typescript", "lib"))) {
    return config;
  }
  const managedLib = getManagedTypescriptLibDir();
  // A managed TypeScript without tsserver.js cannot serve the language server.
  if (!probe.fileExists(path.join(managedLib, "tsserver.js"))) return config;
  return { ...config, initOptions: { tsserver: { path: managedLib } } };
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
      const commandPath = resolveBinary(resolvedRoot, config.command, probe)?.commandPath;
      if (!commandPath) continue;
      candidates.push({
        id,
        config: withResolvedInitOptions(id, config, resolvedRoot, probe),
        commandPath,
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
