import { connectMcpClient, type HttpMcpClient, type StdioMcpClient } from "./mcp-client.js";
import type { SharedMcpClientHandle } from "./mcp-tool-bridge.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

type PooledClient = StdioMcpClient | HttpMcpClient;

interface PoolEntry<Owner> {
  readonly client: PooledClient;
  readonly holders: Set<Owner>;
  readonly handle: SharedMcpClientHandle;
}

/**
 * The MCP clients of one process, shared by the stacks (owners) that launch
 * the same server. A client is keyed by what it spawns or dials, so a global
 * server is one child process / one OAuth session however many stacks list it,
 * while a server only one project launches belongs to that project's stack
 * alone and closes with it.
 */
export class McpClientPool<Owner extends object> {
  private readonly entries = new Map<string, PoolEntry<Owner>>();

  /**
   * `owner`'s claim on the client for `key`: the live one, else the one
   * `create` builds. `create` receives the entry's holders so its handlers can
   * answer for every stack the client serves (roots, list changes).
   */
  acquire(
    key: string,
    owner: Owner,
    create: (holders: () => ReadonlySet<Owner>) => PooledClient
  ): { client: PooledClient; handle: SharedMcpClientHandle } {
    let entry = this.entries.get(key);
    if (!entry) {
      const holders = new Set<Owner>();
      const client = create(() => holders);
      let attempt: Promise<void> | null = null;
      const handle: SharedMcpClientHandle = {
        connect: () => {
          if (client.sdkClient) return Promise.resolve();
          attempt ??= connectMcpClient(
            client,
            AbortSignal.timeout(client.deadlineMs("connect"))
          ).finally(() => {
            attempt = null;
          });
          return attempt;
        }
      };
      entry = { client, holders, handle };
      this.entries.set(key, entry);
    }
    entry.holders.add(owner);
    return { client: entry.client, handle: entry.handle };
  }

  /** Let go of every client of `owner` whose key is not in `keep`; unheld clients close. */
  async retain(owner: Owner, keep: ReadonlySet<string> = new Set()): Promise<void> {
    const closing: Promise<void>[] = [];
    for (const [key, entry] of this.entries) {
      if (keep.has(key) || !entry.holders.delete(owner) || entry.holders.size > 0) continue;
      this.entries.delete(key);
      closing.push(
        entry.client.disconnect().catch((error: unknown) => {
          noteSuppressedError("mcp-client-pool.retain", error, "probe");
        })
      );
    }
    await Promise.all(closing);
  }

  /** The servers' children stop; the claims stay, and the next call reconnects. */
  async disconnectAll(): Promise<void> {
    await Promise.allSettled([...this.entries.values()].map((entry) => entry.client.disconnect()));
  }

  /** Tell every pooled server to re-read `roots/list`. */
  notifyRootsChanged(onFailure: (serverId: string, error: unknown) => void): void {
    for (const { client } of this.entries.values()) {
      if (!client.declaresRoots) continue;
      client.sdkClient?.sendRootsListChanged().catch((error: unknown) => {
        onFailure(client.id, error);
      });
    }
  }

  /** Servers currently held, per key — for tests and diagnostics. */
  keys(): string[] {
    return [...this.entries.keys()];
  }
}
