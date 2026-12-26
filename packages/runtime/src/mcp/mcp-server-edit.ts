/**
 * What an edit of a stored server keeps: launch fields the pasted JSON leaves out, the tool
 * deny list and the OAuth client secret, which listings never carry.
 */

import type { McpOAuthConfig } from "../contracts/mcp-types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import type { McpServerConfigLocal } from "./mcp-server-manager.js";

/**
 * Launch fields the edit sheet does not show (args, env, headers, cwd,
 * timeoutMs): an edit whose JSON leaves one out keeps the stored
 * value instead of dropping it. The sheet always writes `startInProject`, so it
 * is not kept: leaving it out turns it off.
 */
const FIELDS_KEPT_ON_EDIT = ["args", "env", "headers", "cwd", "timeoutMs"] as const;

function editedServerObject(serverJson: string): Record<string, unknown> | undefined {
  let document: unknown;
  try {
    document = JSON.parse(serverJson);
  } catch (error) {
    noteSuppressedError("mcp-server-manager.editedServerObject", error, "probe");
    return undefined;
  }
  if (!isRecord(document)) return undefined;
  if (isRecord(document.mcpServers)) {
    const first = Object.values(document.mcpServers)[0];
    return isRecord(first) ? first : undefined;
  }
  return document;
}

/**
 * Stored secrets (headers, env, OAuth) belong to the address or program they
 * were written for: an edit that points at another one starts without them.
 * `args` do not decide this: which argument names the program cannot be told
 * from a flag's value, and a wrong guess would delete a credential unasked.
 */
function pointsElsewhere(updated: McpServerConfigLocal, existing: McpServerConfigLocal): boolean {
  return (
    updated.transport !== existing.transport ||
    updated.url !== existing.url ||
    updated.command !== existing.command
  );
}

const KEPT_WHEN_POINTING_ELSEWHERE: ReadonlySet<string> = new Set(["timeoutMs"]);

function keptLaunchFields(
  serverJson: string,
  updated: McpServerConfigLocal,
  existing: McpServerConfigLocal
): Partial<McpServerConfigLocal> {
  const edited = editedServerObject(serverJson);
  if (!edited) return {};
  const elsewhere = pointsElsewhere(updated, existing);
  const stored = existing as Record<string, unknown>;
  const kept: Record<string, unknown> = {};
  for (const field of FIELDS_KEPT_ON_EDIT) {
    if (elsewhere && !KEPT_WHEN_POINTING_ELSEWHERE.has(field)) continue;
    if (!(field in edited) && stored[field] !== undefined) kept[field] = stored[field];
  }
  return kept;
}

/**
 * Listings go to every client (incl. the iPhone companion over the LAN): a
 * pre-registered OAuth client secret never leaves mcp.json.
 */
export function withoutClientSecret<T extends { oauth?: McpOAuthConfig }>(server: T): T {
  if (!server.oauth?.clientSecret) return server;
  const { clientSecret: _omitted, ...oauth } = server.oauth;
  return { ...server, oauth };
}

function withoutSecret(oauth: McpOAuthConfig): McpOAuthConfig {
  const { clientSecret: _omitted, ...rest } = oauth;
  return rest;
}

/** An edit that re-sends a listed block (secret stripped) keeps the stored secret. */
function keepStoredClientSecret(
  next: McpOAuthConfig,
  stored: McpOAuthConfig | undefined
): McpOAuthConfig {
  if (next.clientSecret || !stored?.clientSecret) return next;
  if (next.clientId && stored.clientId && next.clientId !== stored.clientId) return next;
  return { ...next, clientSecret: stored.clientSecret };
}

/** The stored entry after an edit: what the pasted JSON leaves out is kept from the old one. */
export function mergeEditedServer(
  serverJson: string,
  updated: McpServerConfigLocal,
  existing: McpServerConfigLocal
): McpServerConfigLocal {
  return {
    ...updated,
    ...keptLaunchFields(serverJson, updated, existing),
    // JSON edit must not wipe a deny-list the tool toggles own, unless the
    // pasted JSON explicitly includes disabledTools.
    ...(updated.disabledTools
      ? { disabledTools: updated.disabledTools }
      : existing.disabledTools
        ? { disabledTools: existing.disabledTools }
        : {}),
    // Same for OAuth client options: the GUI edit JSON does not carry them
    // (they may hold a client secret), so an edit keeps the stored block.
    ...(updated.oauth
      ? {
          oauth: pointsElsewhere(updated, existing)
            ? updated.oauth
            : keepStoredClientSecret(updated.oauth, existing.oauth)
        }
      : existing.oauth
        ? {
            oauth: pointsElsewhere(updated, existing)
              ? withoutSecret(existing.oauth)
              : existing.oauth
          }
        : {})
  };
}
