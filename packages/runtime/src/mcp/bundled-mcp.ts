import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_MCP_TIMEOUT_MS } from "../contracts/mcp-types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Bundled MCP servers ship with Mokun: they appear in the MCP list, can be
 * toggled on/off like any user server, but cannot be removed or reconfigured.
 * Launch command/args are always resolved from this registry so app updates
 * keep working even when mcp.json still holds a stale display command.
 */

export type BundledMcpSurface = "code" | "chat";

export type BundledMcpDefinition = {
  /** Stable config name (also the MCP client id). */
  name: string;
  /** Shown in mcp.json / UI when the real binary path is resolved at attach. */
  displayCommand: string;
  displayArgs?: string[];
  defaultEnabled: boolean;
  /**
   * Which GUI surfaces expose this server. Omit = both code and chat.
   * Attach + MCP list are filtered by the active surface.
   */
  surfaces?: readonly BundledMcpSurface[];
  /** Resolve the real stdio launch for the current install (app bundle or dev). */
  resolveLaunch: () => { command: string; args: string[]; env?: Record<string, string> };
  /**
   * The host declares every tool read-only (low risk, plan mode, read-only
   * sub-agents) for a server whose tools ship no MCP annotations but only read.
   */
  readOnly?: boolean;
  /**
   * The server answers a query with linked results that `deep_research` may
   * read beside the web while the user has it on (`research-search-wiring.ts`).
   */
  researchSearch?: { tool: string; queryArgument: string };
};

function findBundledNode(): string {
  if (process.env.MOKUN_RESOURCES) {
    const bundled = path.join(process.env.MOKUN_RESOURCES, "node");
    if (fs.existsSync(bundled)) return bundled;
  }
  return process.execPath;
}

function packageEntryCandidates(packageName: string, entryRelative: string): string[] {
  const candidates: string[] = [];

  if (process.env.MOKUN_RESOURCES) {
    candidates.push(
      path.join(process.env.MOKUN_RESOURCES, "runtime", "node_modules", packageName, entryRelative)
    );
  }

  try {
    const require = createRequire(import.meta.url);
    const pkgJson = require.resolve(`${packageName}/package.json`);
    candidates.push(path.join(path.dirname(pkgJson), entryRelative));
  } catch (error) {
    // Package may only exist in the app bundle / staging install.
    noteSuppressedError("bundled-mcp.packageEntryCandidates", error, "probe");
  }

  // Monorepo / cwd fallbacks when running unpackaged CLI from the repo.
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const root of [
    process.cwd(),
    path.resolve(here, "../../.."),
    path.resolve(here, "../../../..")
  ]) {
    candidates.push(path.join(root, "node_modules", packageName, entryRelative));
    candidates.push(
      path.join(root, "packages", "runtime", "node_modules", packageName, entryRelative)
    );
  }

  return candidates;
}

function findPackageEntry(packageName: string, entryRelative: string): string | null {
  for (const candidate of packageEntryCandidates(packageName, entryRelative)) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/** Resolve a Resources wrapper, else node + package entry, else PATH binary name. */
function resolveNpmPackageLaunch(options: {
  wrapperName: string;
  packageName: string;
  entryRelative: string;
  fallbackCommand: string;
}): { command: string; args: string[]; env?: Record<string, string> } {
  if (process.env.MOKUN_RESOURCES) {
    const wrapper = path.join(process.env.MOKUN_RESOURCES, options.wrapperName);
    if (fs.existsSync(wrapper)) {
      return { command: wrapper, args: [] };
    }
  }

  const entry = findPackageEntry(options.packageName, options.entryRelative);
  if (entry) {
    return { command: findBundledNode(), args: [entry] };
  }

  return { command: options.fallbackCommand, args: [] };
}

export const BUNDLED_MCP_SERVERS: readonly BundledMcpDefinition[] = [
  {
    name: "wikipedia",
    displayCommand: "wikipedia-mcp",
    defaultEnabled: false,
    // `search` and `readArticle` only query the Wikipedia API.
    readOnly: true,
    researchSearch: { tool: "search", queryArgument: "query" },
    resolveLaunch: () =>
      resolveNpmPackageLaunch({
        wrapperName: "wikipedia-mcp",
        packageName: "wikipedia-mcp",
        entryRelative: path.join("dist", "index.js"),
        fallbackCommand: "wikipedia-mcp"
      })
  },
  {
    name: "context7",
    displayCommand: "context7-mcp",
    defaultEnabled: false,
    // Library docs are for coding agents — keep chat tool budget clean.
    surfaces: ["code"],
    resolveLaunch: () =>
      resolveNpmPackageLaunch({
        wrapperName: "context7-mcp",
        packageName: "@upstash/context7-mcp",
        entryRelative: path.join("dist", "index.js"),
        fallbackCommand: "context7-mcp"
      })
  }
];

const BY_NAME = new Map(BUNDLED_MCP_SERVERS.map((server) => [server.name, server]));

/** Names a repo server may not take over (`applyProjectTrustGate` reserved names). */
export const BUNDLED_MCP_SERVER_NAMES: ReadonlySet<string> = new Set(BY_NAME.keys());

export function isBundledMcpName(name: string): boolean {
  return BY_NAME.has(name);
}

export function getBundledMcpDefinition(name: string): BundledMcpDefinition | undefined {
  return BY_NAME.get(name);
}

export function bundledMcpSurfaces(name: string): readonly BundledMcpSurface[] {
  const def = BY_NAME.get(name);
  if (!def) return ["code", "chat"];
  return def.surfaces ?? ["code", "chat"];
}

export function isBundledMcpAvailableInSurface(name: string, surface: BundledMcpSurface): boolean {
  if (!isBundledMcpName(name)) return true;
  return bundledMcpSurfaces(name).includes(surface);
}

export function resolveBundledMcpLaunch(
  name: string
): { command: string; args: string[]; env?: Record<string, string> } | null {
  const def = BY_NAME.get(name);
  if (!def) return null;
  return def.resolveLaunch();
}

/** Seed shape written into global mcp.json (command is display-only; attach rewrites). */
export function bundledMcpSeedConfig(def: BundledMcpDefinition): {
  name: string;
  transport: "stdio";
  enabled: boolean;
  timeoutMs: number;
  command: string;
  args?: string[];
} {
  return {
    name: def.name,
    transport: "stdio",
    enabled: def.defaultEnabled,
    timeoutMs: DEFAULT_MCP_TIMEOUT_MS,
    command: def.displayCommand,
    ...(def.displayArgs && def.displayArgs.length > 0 ? { args: [...def.displayArgs] } : {})
  };
}
