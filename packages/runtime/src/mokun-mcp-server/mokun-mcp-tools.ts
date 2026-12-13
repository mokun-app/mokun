/**
 * The fixed tool set `mokun mcp` offers other agents (Claude Code, Cursor,
 * Codex). Small on purpose: read the user's Mokun chats, hand a message to a
 * chat in the running app, run one headless task, search memory. Schemas are
 * plain JSON Schema, byte-stable across calls.
 */

export type MokunMcpToolAnnotations = {
  title: string;
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
};

/** The JSON Schema subset these tools use (plain JSON values only). */
export type MokunMcpPropertySchema = {
  type: "string" | "integer" | "boolean";
  description: string;
  minimum?: number;
  maximum?: number;
  enum?: string[];
};

export interface MokunMcpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, MokunMcpPropertySchema>;
    required?: string[];
    additionalProperties: false;
  };
  annotations: MokunMcpToolAnnotations;
}

export const MOKUN_MCP_PERMISSION_MODES = ["ask", "accept-edits", "plan"] as const;
export type MokunMcpPermissionMode = (typeof MOKUN_MCP_PERMISSION_MODES)[number];

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;
/** Starts an agent run that may change files (inside Mokun's own permission rules). */
const AGENT_RUN = { readOnlyHint: false, destructiveHint: true, idempotentHint: false } as const;

export const MOKUN_MCP_TOOLS: readonly MokunMcpToolDefinition[] = [
  {
    name: "mokun_list_chats",
    description:
      "List the user's Mokun chats, most recent first: id, title, last update, status " +
      "(running, waiting_for_user, failed, idle) and project. Works with or without the Mokun app running.",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 100,
          description: "Max chats (default 20)."
        },
        query: {
          type: "string",
          description: "Only chats whose title or project contains this text."
        }
      },
      additionalProperties: false
    },
    annotations: { title: "List Mokun chats", ...READ_ONLY, openWorldHint: false }
  },
  {
    name: "mokun_read_chat",
    description:
      "Read the latest turns of one Mokun chat as text (user, Mokun, and one-line tool step summaries), " +
      "plus its status. Bounded: oldest turns are dropped first.",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string", description: "Chat id from mokun_list_chats." },
        lastTurns: {
          type: "integer",
          minimum: 1,
          maximum: 100,
          description: "Turns to show (default 20)."
        },
        maxChars: {
          type: "integer",
          minimum: 1000,
          maximum: 100000,
          description: "Size budget in characters; CJK text counts more (default 20000)."
        }
      },
      required: ["sessionId"],
      additionalProperties: false
    },
    annotations: { title: "Read a Mokun chat", ...READ_ONLY, openWorldHint: false }
  },
  {
    name: "mokun_send_message",
    description:
      "Send a message to a chat in the RUNNING Mokun app (it appears in the app; the app's own " +
      "permission dialogs apply). Omit sessionId to start a new chat. The app's window does not switch " +
      "to the chat unless reveal is true. With wait, returns Mokun's reply once the turn is done " +
      "(or 'still running' at the timeout — poll with mokun_read_chat). Fails when the app is not running; " +
      "use mokun_run_task then.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "The message." },
        sessionId: { type: "string", description: "Existing chat id; omit for a new chat." },
        workspace: {
          type: "string",
          description:
            "New chat only: absolute project folder (uses that project's open Mokun window)."
        },
        clientMessageId: {
          type: "string",
          description:
            "Optional idempotency key: a retry with the same key and sessionId is not sent twice."
        },
        reveal: { type: "boolean", description: "Show the chat in the app (default false)." },
        wait: { type: "boolean", description: "Wait for the reply (default false)." },
        timeoutSeconds: {
          type: "integer",
          minimum: 1,
          maximum: 600,
          description: "Wait limit in seconds (default 120)."
        }
      },
      required: ["text"],
      additionalProperties: false
    },
    annotations: { title: "Send a message to Mokun", ...AGENT_RUN, openWorldHint: true }
  },
  {
    name: "mokun_run_task",
    description:
      "Run one task headlessly with Mokun's agent in a folder (same engine as `mokun exec`; the app " +
      "need not run) and return the final answer. Nobody answers permission prompts: asks are refused. " +
      "permissionMode: ask (default; edits and shell commands that need approval are refused), " +
      "accept-edits (file edits in the folder allowed), plan (read-only planning).",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "The task." },
        workspace: { type: "string", description: "Absolute folder to work in." },
        permissionMode: {
          type: "string",
          enum: [...MOKUN_MCP_PERMISSION_MODES],
          description: "Default ask."
        },
        timeoutSeconds: {
          type: "integer",
          minimum: 10,
          maximum: 3600,
          description: "Run limit in seconds (default 600); the run is stopped after it."
        }
      },
      required: ["prompt", "workspace"],
      additionalProperties: false
    },
    annotations: { title: "Run a Mokun task", ...AGENT_RUN, openWorldHint: true }
  },
  {
    name: "mokun_search_memory",
    description:
      "Search Mokun's saved memories (facts, decisions, preferences) by keywords. Read-only. " +
      "Without workspace: the general chat space; with workspace: only that project's memories.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keywords." },
        workspace: { type: "string", description: "Absolute project folder to include." },
        maxResults: { type: "integer", minimum: 1, maximum: 50, description: "Default 10." }
      },
      required: ["query"],
      additionalProperties: false
    },
    annotations: { title: "Search Mokun memory", ...READ_ONLY, openWorldHint: false }
  }
];

export type MokunMcpToolName =
  | "mokun_list_chats"
  | "mokun_read_chat"
  | "mokun_send_message"
  | "mokun_run_task"
  | "mokun_search_memory";

// ── Argument readers (clients may stringify objects or numbers) ─────────────

export class MokunMcpArgumentError extends Error {}

export function readArgs(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      return readArgs(JSON.parse(raw));
    } catch {
      throw new MokunMcpArgumentError("arguments must be an object");
    }
  }
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new MokunMcpArgumentError("arguments must be an object");
  }
  return raw as Record<string, unknown>;
}

export function stringArg(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new MokunMcpArgumentError(`${key} must be a string`);
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

export function requiredStringArg(args: Record<string, unknown>, key: string): string {
  const value = stringArg(args, key);
  if (!value) throw new MokunMcpArgumentError(`${key} is required`);
  return value;
}

export function intArg(
  args: Record<string, unknown>,
  key: string,
  bounds: { min: number; max: number; fallback: number }
): number {
  const raw = args[key];
  if (raw === undefined || raw === null || raw === "") return bounds.fallback;
  const value = typeof raw === "string" ? Number(raw) : raw;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new MokunMcpArgumentError(`${key} must be a number`);
  }
  return Math.min(bounds.max, Math.max(bounds.min, Math.round(value)));
}

export function boolArg(args: Record<string, unknown>, key: string): boolean {
  const raw = args[key];
  return raw === true || raw === "true";
}
