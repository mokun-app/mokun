import { parseMcpServerId } from "./mcp-tool-policy.js";

/**
 * MCP servers the model loaded mid-session (`enable_mcp_server`), held until
 * the next history compaction. The tool block sits at the FRONT of the prompt
 * prefix, so dropping a loaded server mid-session rewrites those bytes and
 * forces a full llama.cpp / LM Studio re-prefill. Compaction already pays that
 * re-prefill — the one cheap moment to release servers nobody called.
 *
 * Builtin chat tools need no hold: the chat builtin surface is fixed.
 */
export class McpServerHold {
  private servers = new Set<string>();
  private used = new Set<string>();

  /** Servers still held — kept on the surface through the next prune. */
  active(): string[] {
    return [...this.servers];
  }

  /** Hold servers until compaction; this turn counts as use. */
  hold(servers: readonly string[]): void {
    for (const raw of servers) {
      const server = raw.trim();
      if (!server) continue;
      this.servers.add(server);
      this.used.add(server);
    }
  }

  /** A called MCP tool marks its server as used this epoch. */
  noteUsedToolNames(toolNames: readonly string[]): void {
    for (const name of toolNames) {
      const server = parseMcpServerId(name);
      if (server && this.servers.has(server)) this.used.add(server);
    }
  }

  /** Compaction: release servers with no use this epoch; survivors start unused. */
  pruneUnused(): string[] {
    const dropped = [...this.servers].filter((server) => !this.used.has(server));
    for (const server of dropped) this.servers.delete(server);
    this.used.clear();
    return dropped;
  }

  /** Circuit-open / disconnected: the server is no longer executable. */
  drop(server: string): void {
    const normalized = server.trim();
    if (!normalized) return;
    this.servers.delete(normalized);
    this.used.delete(normalized);
  }

  /** Held servers must not leak across conversations. */
  clear(): void {
    this.servers.clear();
    this.used.clear();
  }
}
