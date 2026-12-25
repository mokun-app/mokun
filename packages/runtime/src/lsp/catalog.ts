/**
 * Language-server inventory for the settings UI.
 *
 * One row per configured server: is it installed, where did it come from, and
 * — when it is missing — how does the user get it. The "where from" matters as
 * much as the yes/no: a project-local server and a Mokun-managed one behave
 * differently on version-sensitive diagnostics, and the user should be able to
 * see which one is in play.
 */

import path from "node:path";

import defaults from "./defaults.json" with { type: "json" };
import pins from "./lsp-pin.json" with { type: "json" };
import {
  defaultDetectProbe,
  resolveBinary,
  type DetectProbe,
  type LspServerSource
} from "../diagnostics/lsp-detect.js";
import type { ServerConfig, ServerInstallSpec } from "../contracts/lsp-types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

const SERVER_DEFAULTS = defaults as Record<string, ServerConfig>;

export interface LspServerStatus {
  id: string;
  label: string;
  /** File extensions this server answers for. */
  fileTypes: string[];
  installed: boolean;
  /** Absolute path of the resolved binary, when installed. */
  commandPath?: string;
  source?: LspServerSource;
  /** True when the current workspace has files this server would serve. */
  relevantForWorkspace: boolean;
  /** Diagnostics only — no go-to-definition or references. */
  linterOnly: boolean;
  installMethod: ServerInstallSpec["method"];
  /** manual servers only — the command the user has to run themselves. */
  manualCommand?: string;
  docsUrl?: string;
}

/**
 * Status for every configured server. Never throws — the settings panel must
 * render even when the workspace path is bad.
 */
export function listLspServerStatus(
  workspaceRoot: string,
  probe: DetectProbe = defaultDetectProbe
): LspServerStatus[] {
  const resolvedRoot = path.resolve(workspaceRoot || ".");
  const rows: LspServerStatus[] = [];

  for (const [id, config] of Object.entries(SERVER_DEFAULTS)) {
    if (config.disabled) continue;
    let resolved: { commandPath: string; source: LspServerSource } | null = null;
    let relevant = false;
    try {
      resolved = resolveBinary(resolvedRoot, config.command, probe);
      relevant = config.rootMarkers.some((marker) =>
        probe.fileExists(path.join(resolvedRoot, marker))
      );
    } catch (error) {
      // keep the row, just without resolution
      noteSuppressedError("catalog.listLspServerStatus", error, "probe");
    }

    const install = config.install ?? { method: "manual" as const };
    rows.push({
      id,
      label: config.label ?? id,
      fileTypes: config.fileTypes,
      installed: resolved !== null,
      ...(resolved ? { commandPath: resolved.commandPath, source: resolved.source } : {}),
      relevantForWorkspace: relevant,
      linterOnly: config.isLinter === true,
      installMethod: install.method,
      ...(install.manualCommand ? { manualCommand: install.manualCommand } : {}),
      ...(install.docsUrl ? { docsUrl: install.docsUrl } : {})
    });
  }

  // Servers the current project actually needs come first; the rest stay
  // visible but out of the way.
  return rows.sort((a, b) => {
    if (a.relevantForWorkspace !== b.relevantForWorkspace) return a.relevantForWorkspace ? -1 : 1;
    if (a.installed !== b.installed) return a.installed ? -1 : 1;
    return a.label.localeCompare(b.label);
  });
}

/**
 * `package@exact-version` for every npm package of `install`, or the names that
 * have no pin (a package added to the catalog without `npm run lsp:update-pins`).
 */
export function pinnedNpmSpecs(
  install: ServerInstallSpec,
  pinned: Record<string, string> = pins.npm
): { specs: string[]; unpinned: string[] } {
  const specs: string[] = [];
  const unpinned: string[] = [];
  for (const name of install.packages ?? []) {
    const version = pinned[name];
    if (version) specs.push(`${name}@${version}`);
    else unpinned.push(name);
  }
  return { specs, unpinned };
}

export function getLspServerConfig(id: string): ServerConfig | undefined {
  return SERVER_DEFAULTS[id];
}
