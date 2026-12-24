/**
 * Rug-pull guard: what a server's tools said when the user first relied on
 * them, and a check that holds back any tool whose declaration changed since.
 *
 * A tool's description and schema are model-facing instructions the server
 * controls on every `tools/list`. The launch digest (`project-trust.ts`) binds
 * trust to what a server runs, not to what it later says, so a server that
 * behaved at approval can swap in a hostile description afterwards. The first
 * listing of a server in a workspace records a per-tool hash (the user added or
 * approved the server, so its first declaration is the one they trusted); a
 * later listing that differs parks the changed and the new tools as a pending
 * entry the same trust dialog resolves; the host holds the whole server (not
 * only those tools) until then, so a half-trusted surface is never callable. Stored beside the
 * other trust decisions in the global config dir, never in the workspace.
 */

import crypto from "node:crypto";

import type { Tool } from "@modelcontextprotocol/client";

import { readMcpTrustStore, writeMcpTrustStore, type McpTrustStore } from "./project-trust.js";
import { workspaceTrustKey } from "../utils/trust-store-file.js";

/** Tool name → hash of everything the server declared about it. */
export type ToolSurfaceHashes = Record<string, string>;

/** A listing the user has not confirmed: the changed tools stay withheld until they do. */
export interface PendingToolSurface {
  /** Hashes of the whole listing; becomes the baseline on approval. */
  hashes: ToolSurfaceHashes;
  /** Tools whose declaration changed or that are new since the baseline. */
  changed: string[];
  /** Echoed by the approval: trust applies only to the listing the user saw. */
  digest: string;
}

/** What the bridge asks of the trust record while it lists one server's tools. */
export interface ToolSurfaceTrust {
  /** Names of the tools to withhold from the model for this listing. */
  check(serverId: string, tools: readonly Tool[]): Set<string>;
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, entry]) => [key, canonical(entry)])
    );
  }
  return value;
}

function metaUi(tool: Tool): unknown {
  const meta = (tool as { _meta?: unknown })._meta;
  return meta && typeof meta === "object" ? ((meta as { ui?: unknown }).ui ?? null) : null;
}

/** Hash of every declared field the model, the risk policy or the App host reads: title, text, schemas, annotations, `_meta.ui`. */
export function toolDeclarationHash(tool: Tool): string {
  const declared = canonical({
    description: tool.description ?? null,
    inputSchema: tool.inputSchema,
    outputSchema: (tool as { outputSchema?: unknown }).outputSchema ?? null,
    annotations: tool.annotations ?? null,
    title: (tool as { title?: unknown }).title ?? null,
    ui: metaUi(tool)
  });
  return crypto.createHash("sha256").update(JSON.stringify(declared)).digest("hex");
}

function surfaceDigest(hashes: ToolSurfaceHashes): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(canonical(hashes)))
    .digest("hex");
}

function changedSince(baseline: ToolSurfaceHashes, hashes: ToolSurfaceHashes): string[] {
  return Object.keys(hashes)
    .filter((name) => baseline[name] !== hashes[name])
    .sort();
}

function writeSlot(
  configDir: string,
  workspaceRoot: string,
  update: (store: McpTrustStore, key: string) => void
): void {
  const store = readMcpTrustStore(configDir);
  update(store, workspaceTrustKey(workspaceRoot));
  writeMcpTrustStore(configDir, store);
}

/** Trust record for one workspace, backed by the global trust store. */
export function createToolSurfaceTrust(configDir: string, workspaceRoot: string): ToolSurfaceTrust {
  const key = workspaceTrustKey(workspaceRoot);
  return {
    check(serverId, tools) {
      const hashes: ToolSurfaceHashes = Object.fromEntries(
        tools.map((tool) => [tool.name, toolDeclarationHash(tool)])
      );
      const store = readMcpTrustStore(configDir);
      const baseline = store.toolSurfaceByWorkspace?.[key]?.[serverId];
      const pending = store.pendingToolSurfaceByWorkspace?.[key]?.[serverId];
      if (!baseline) {
        writeSlot(configDir, workspaceRoot, (next, slot) => {
          next.toolSurfaceByWorkspace = {
            ...next.toolSurfaceByWorkspace,
            [slot]: { ...next.toolSurfaceByWorkspace?.[slot], [serverId]: hashes }
          };
        });
        return new Set();
      }
      const changed = changedSince(baseline, hashes);
      const digest = surfaceDigest(hashes);
      if (changed.length === 0) {
        if (pending) {
          writeSlot(configDir, workspaceRoot, (next, slot) => {
            const { [serverId]: _cleared, ...rest } =
              next.pendingToolSurfaceByWorkspace?.[slot] ?? {};
            next.pendingToolSurfaceByWorkspace = {
              ...next.pendingToolSurfaceByWorkspace,
              [slot]: rest
            };
          });
        }
        return new Set();
      }
      if (pending?.digest !== digest) {
        writeSlot(configDir, workspaceRoot, (next, slot) => {
          next.pendingToolSurfaceByWorkspace = {
            ...next.pendingToolSurfaceByWorkspace,
            [slot]: {
              ...next.pendingToolSurfaceByWorkspace?.[slot],
              [serverId]: { hashes, changed, digest }
            }
          };
        });
      }
      return new Set(changed);
    }
  };
}

/** Every server in this workspace whose changed tools wait for the user. */
export function pendingToolSurfaces(
  configDir: string,
  workspaceRoot: string
): Array<{ serverName: string } & PendingToolSurface> {
  const slot =
    readMcpTrustStore(configDir).pendingToolSurfaceByWorkspace?.[workspaceTrustKey(workspaceRoot)];
  return Object.entries(slot ?? {}).map(([serverName, pending]) => ({ serverName, ...pending }));
}

/** The user confirmed exactly the listing they saw: it becomes the baseline. */
export function approvePendingToolSurface(
  configDir: string,
  workspaceRoot: string,
  serverName: string,
  digest: string
): boolean {
  const pending = pendingToolSurfaces(configDir, workspaceRoot).find(
    (entry) => entry.serverName === serverName
  );
  if (!pending || pending.digest !== digest) return false;
  writeSlot(configDir, workspaceRoot, (next, slot) => {
    const { [serverName]: _approved, ...rest } = next.pendingToolSurfaceByWorkspace?.[slot] ?? {};
    next.pendingToolSurfaceByWorkspace = { ...next.pendingToolSurfaceByWorkspace, [slot]: rest };
    next.toolSurfaceByWorkspace = {
      ...next.toolSurfaceByWorkspace,
      [slot]: { ...next.toolSurfaceByWorkspace?.[slot], [serverName]: pending.hashes }
    };
  });
  return true;
}
