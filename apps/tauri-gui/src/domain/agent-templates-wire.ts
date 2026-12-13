/**
 * The bundled agent templates (`listAgentTemplates`), the chat seed of "make an
 * agent from this chat" (`getChatAgentSeed`) and the answer of "Check now"
 * (`checkAgent`), decoded tolerantly like the rest of the agent routes
 * (`domain/agents.ts`): a malformed entry is dropped, never the list.
 */

import { readTriggerSummaries } from "./agent-dry-run.js";
import { isRecord } from "./is-record.js";
import {
  readDiagnostics,
  readNotifyMode,
  readStrings,
  readTrigger,
  text,
  type AgentDiagnostic,
  type AgentNotifyMode,
  type AgentTrigger
} from "./agents.js";

/** A bundled template (`listAgentTemplates`): a ready definition in the client's language. */
export interface AgentTemplateView {
  id: string;
  /** `work`, `documents`, `learning`, `home`, `watchers` or `on_call`; a newer one reads as is. */
  category: string;
  handle: string;
  title: string;
  description: string;
  instruction: string;
  triggers: AgentTrigger[];
  /** The runtime's one-line wording of each of `triggers`, in order. */
  triggerSummaries?: string[];
  tools: string[];
  grants: string[];
  notifyMode: AgentNotifyMode;
  session: "new" | "same";
  deliver: string[];
  /** MCP catalog connector ids the template works better with. */
  connectors: string[];
  /** What the user still fills in: `folder`, `time` or `text`. */
  setup: string[];
  /** The folder text in the folder trigger's path and the `Read(...)` grant; a picked folder replaces exactly this. */
  grantFolder?: string;
}

function readTemplate(value: unknown): AgentTemplateView | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  const handle = text(value.handle);
  const title = text(value.title);
  const instruction = text(value.instruction);
  if (!id || !handle || !title || !instruction) return null;
  return {
    id,
    category: text(value.category) ?? "work",
    handle,
    title,
    description: typeof value.description === "string" ? value.description : "",
    instruction,
    triggers: (Array.isArray(value.triggers) ? value.triggers : [])
      .map(readTrigger)
      .filter((trigger): trigger is AgentTrigger => trigger !== null),
    ...(readTriggerSummaries(value.triggers).some(Boolean)
      ? { triggerSummaries: readTriggerSummaries(value.triggers) }
      : {}),
    tools: readStrings(value.tools),
    grants: readStrings(value.grants),
    notifyMode: readNotifyMode(value.notifyMode) ?? "always",
    session: value.session === "same" ? "same" : "new",
    deliver: readStrings(value.deliver),
    connectors: readStrings(value.connectors),
    setup: readStrings(value.setup),
    ...(text(value.grantFolder) ? { grantFolder: text(value.grantFolder) as string } : {})
  };
}

/** A `listAgentTemplates` result; empty for a failure or a malformed payload. */
export function readAgentTemplates(result: unknown): AgentTemplateView[] {
  if (!isRecord(result) || !Array.isArray(result.templates)) return [];
  return result.templates
    .map(readTemplate)
    .filter((template): template is AgentTemplateView => template !== null);
}

/** A `getChatAgentSeed` result; null for a failure. */
export function readChatAgentSeed(
  result: unknown
): { firstUserMessage?: string; toolNames: string[] } | null {
  if (!isRecord(result) || result.success !== true) return null;
  const first = text(result.firstUserMessage);
  return {
    ...(first ? { firstUserMessage: first } : {}),
    toolNames: readStrings(result.toolNames)
  };
}

/** The answer of "Check now" (`checkAgent`). */
export interface AgentCheckView {
  ok: boolean;
  problems: AgentDiagnostic[];
  /** Epoch ms. */
  checkedAt?: number;
}

/** A `checkAgent` result; null for a failure or a malformed payload. */
export function readAgentCheck(result: unknown): AgentCheckView | null {
  if (!isRecord(result) || result.success !== true || typeof result.ok !== "boolean") return null;
  return {
    ok: result.ok,
    problems: readDiagnostics(result.problems),
    ...(typeof result.checkedAt === "number" ? { checkedAt: result.checkedAt } : {})
  };
}
