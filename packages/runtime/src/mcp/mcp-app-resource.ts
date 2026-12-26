/**
 * MCP Apps — reading a view's `ui://` resource (`resources/read`) and the
 * bounded per-server cache in front of it. The resource may be absent from
 * `resources/list`; it is read by the exact URI the tool bound.
 */
import type { Client } from "@modelcontextprotocol/client";

import {
  parseMcpAppCspDomains,
  type McpAppCspDomains
} from "../tools/artifact/artifact-network-policy.js";
import { isRecord } from "../utils/unknown-record.js";
import type { HostClass } from "../utils/host-address-class.js";
import { MCP_APP_MAX_RESOURCE_BYTES, MCP_APP_MIME_TYPE } from "../contracts/mcp-app-meta.js";

export interface McpAppResource {
  html: string;
  csp: McpAppCspDomains;
  /** `_meta.ui.prefersBorder` — the host draws a card border unless false. */
  prefersBorder: boolean;
}

export class McpAppResourceError extends Error {
  constructor(
    readonly code: "resource_missing" | "resource_mime" | "resource_too_large" | "resource_invalid",
    message: string
  ) {
    super(message);
    this.name = "McpAppResourceError";
  }
}

function isMcpAppMime(mimeType: unknown): boolean {
  if (typeof mimeType !== "string") return false;
  return mimeType.replace(/\s+/g, "").toLowerCase() === MCP_APP_MIME_TYPE;
}

function decodeHtml(content: Record<string, unknown>): string {
  const { text, blob } = content;
  if (typeof text === "string" && blob === undefined) {
    if (Buffer.byteLength(text, "utf8") > MCP_APP_MAX_RESOURCE_BYTES) throw tooLarge();
    return text;
  }
  if (typeof blob === "string" && text === undefined) {
    if (blob.length > Math.ceil(MCP_APP_MAX_RESOURCE_BYTES / 3) * 4 + 4) throw tooLarge();
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(blob) || blob.length % 4 !== 0) {
      throw new McpAppResourceError(
        "resource_invalid",
        "The view resource blob is not valid base64."
      );
    }
    const bytes = Buffer.from(blob, "base64");
    if (bytes.byteLength > MCP_APP_MAX_RESOURCE_BYTES) throw tooLarge();
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new McpAppResourceError(
        "resource_invalid",
        "The view resource is not valid UTF-8 HTML."
      );
    }
  }
  throw new McpAppResourceError(
    "resource_invalid",
    "The view resource must carry exactly one of text or blob."
  );
}

function tooLarge(): McpAppResourceError {
  return new McpAppResourceError(
    "resource_too_large",
    `The view resource exceeds the ${MCP_APP_MAX_RESOURCE_BYTES / 1024} KiB host limit.`
  );
}

/** Pick and validate the view document out of a `resources/read` result. */
export function parseMcpAppResource(
  resourceUri: string,
  result: unknown,
  serverClass: HostClass = "public"
): McpAppResource {
  const contents = isRecord(result) && Array.isArray(result.contents) ? result.contents : [];
  const matching = contents.filter(
    (entry): entry is Record<string, unknown> => isRecord(entry) && entry.uri === resourceUri
  );
  if (matching.length !== 1 || !matching[0]) {
    throw new McpAppResourceError(
      "resource_missing",
      "The server did not return exactly one document for the view resource."
    );
  }
  const content = matching[0];
  if (!isMcpAppMime(content.mimeType)) {
    throw new McpAppResourceError("resource_mime", `View resources must use ${MCP_APP_MIME_TYPE}.`);
  }
  const html = decodeHtml(content);
  const meta = isRecord(content._meta) ? content._meta : {};
  const ui = isRecord(meta.ui) ? meta.ui : {};
  return {
    html,
    csp: parseMcpAppCspDomains(ui.csp, serverClass),
    prefersBorder: ui.prefersBorder !== false
  };
}

const CACHE_MAX_ENTRIES = 32; // @provenance cap
const CACHE_TTL_MS = 10 * 60_000;

interface CacheEntry {
  resource: McpAppResource;
  storedAt: number;
}

/**
 * Per server + URI, bounded (entries and age). A server's list-change or a
 * reconnect does not flush it explicitly: a view refreshes within the TTL.
 */
export class McpAppResourceCache {
  private readonly entries = new Map<string, CacheEntry>();

  constructor(private readonly now: () => number = Date.now) {}

  private static key(serverId: string, uri: string): string {
    return `${serverId}\u0000${uri}`;
  }

  get(serverId: string, uri: string): McpAppResource | null {
    const key = McpAppResourceCache.key(serverId, uri);
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (this.now() - entry.storedAt > CACHE_TTL_MS) {
      this.entries.delete(key);
      return null;
    }
    // Refresh recency (Map keeps insertion order → oldest first).
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.resource;
  }

  set(serverId: string, uri: string, resource: McpAppResource): void {
    const key = McpAppResourceCache.key(serverId, uri);
    this.entries.delete(key);
    this.entries.set(key, { resource, storedAt: this.now() });
    while (this.entries.size > CACHE_MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  /** Cached view, else `resources/read` on `client` (and cache it). */
  async read(
    client: Client,
    serverId: string,
    uri: string,
    serverClass: HostClass = "public"
  ): Promise<McpAppResource> {
    const cached = this.get(serverId, uri);
    if (cached) return cached;
    const result = await client.readResource({ uri });
    const resource = parseMcpAppResource(uri, result, serverClass);
    this.set(serverId, uri, resource);
    return resource;
  }

  clear(): void {
    this.entries.clear();
  }
}
