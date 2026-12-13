/**
 * Session-scoped chat composer pins — MCP servers.
 *
 * Chat builtins are a fixed surface (`tools/chat-tool-surface.ts`), so there
 * are no tool-group pins. A pin belongs to one conversation (never
 * `AppSettings`): a fresh chat starts with none, and the model reaches the rest
 * of the pool itself (`enable_mcp_server`). MCP stays lazy: a pin-on grows the
 * schema once, a pin-off waits for compaction. Saved sessions may still carry
 * `chatToolGroups` or `chatSkills` — ignored on read and never written.
 */

export interface SessionComposerPins {
  chatMcpServers: string[];
}

export const EMPTY_SESSION_PINS: SessionComposerPins = {
  chatMcpServers: []
};

/** @provenance cap — longer than any server name. */
const MAX_PIN_ID = 80;
/** @provenance cap — more pins than a composer popover lists. */
const MAX_PINS = 32;

function normalizePinIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const id = entry.trim();
    if (!id || id.length > MAX_PIN_ID) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= MAX_PINS) break;
  }
  return out;
}

export function normalizeSessionPins(input: { chatMcpServers?: unknown }): SessionComposerPins {
  return { chatMcpServers: normalizePinIds(input.chatMcpServers) };
}
