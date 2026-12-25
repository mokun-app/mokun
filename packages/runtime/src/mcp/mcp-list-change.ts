// A server's list-changed notification refreshes that server's tools only.
// Notifications are coalesced per server and spaced apart, because a server
// that announces a change whenever it is listed would otherwise re-list itself
// in a loop (each refresh lists tools, which provokes the next notification).
import type { McpListKind } from "./mcp-capabilities.js";

/**
 * Quiet period that folds a burst of notifications into one refresh.
 * @provenance design
 */
export const MCP_LIST_CHANGE_DEBOUNCE_MS = 400;
/**
 * Earliest a server may be refreshed again after the last refresh started.
 * @provenance design
 */
export const MCP_LIST_CHANGE_MIN_INTERVAL_MS = 5_000;

export interface McpListChangeScheduler {
  /** Only `tools` changes alter the model's tool surface; prompts and resources are listed on demand. */
  notify: (serverId: string, kind: McpListKind) => void;
  dispose: () => void;
}

export function createMcpListChangeScheduler(
  refresh: (serverId: string) => Promise<void>,
  options: { debounceMs?: number; minIntervalMs?: number; now?: () => number } = {}
): McpListChangeScheduler {
  const debounceMs = options.debounceMs ?? MCP_LIST_CHANGE_DEBOUNCE_MS;
  const minIntervalMs = options.minIntervalMs ?? MCP_LIST_CHANGE_MIN_INTERVAL_MS;
  const now = options.now ?? Date.now;
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const lastStartedAt = new Map<string, number>();
  const running = new Set<string>();

  const schedule = (serverId: string): void => {
    const sinceLast = now() - (lastStartedAt.get(serverId) ?? -Infinity);
    const delay = Math.max(debounceMs, minIntervalMs - sinceLast);
    const timer = setTimeout(() => {
      timers.delete(serverId);
      if (running.has(serverId)) return schedule(serverId);
      running.add(serverId);
      lastStartedAt.set(serverId, now());
      refresh(serverId)
        .catch((error: unknown) => console.warn(`[mcp:${serverId}] tool refresh failed:`, error))
        .finally(() => running.delete(serverId));
    }, delay);
    timer.unref?.();
    timers.set(serverId, timer);
  };

  return {
    notify: (serverId, kind) => {
      if (kind !== "tools" || timers.has(serverId)) return;
      schedule(serverId);
    },
    dispose: () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    }
  };
}

interface ListedMcpTool {
  name: string;
  serverId: string;
  description: string;
  parameters: unknown;
}

const toolSignature = (tool: ListedMcpTool): string =>
  JSON.stringify([tool.name, tool.description, tool.parameters]);

/**
 * `fresh` takes the place of `serverId`'s tools, in the position of its first
 * tool so the other servers' order (and the rendered tool block) is stable.
 * `changed` is false when the server lists exactly what it listed before.
 */
export function replaceServerTools<T extends ListedMcpTool>(
  live: readonly T[],
  serverId: string,
  fresh: readonly T[]
): { tools: T[]; changed: boolean } {
  const previous = live.filter((tool) => tool.serverId === serverId);
  const unchanged =
    previous.length === fresh.length &&
    previous.every((tool, index) => toolSignature(tool) === toolSignature(fresh[index]!));
  if (unchanged) return { tools: [...live], changed: false };
  const first = live.findIndex((tool) => tool.serverId === serverId);
  const others = live.filter((tool) => tool.serverId !== serverId);
  const at = first < 0 ? others.length : first;
  return { tools: [...others.slice(0, at), ...fresh, ...others.slice(at)], changed: true };
}
