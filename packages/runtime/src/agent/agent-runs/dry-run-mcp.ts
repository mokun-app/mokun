/**
 * An MCP tool call in a dry run. Servers rarely say what a tool does, and what
 * they say is a claim, so Mokun neither runs nor simulates such a call on the
 * strength of it: the first call of each tool pauses and asks the person who is
 * watching, once per tool and only for this dry run (the answer is kept in a
 * map that dies with the session — nothing is persisted, and no always-allow
 * list is consulted). "Run" executes the call through the normal executor and
 * tells the permission middleware the person already answered it
 * (`isDryRunCallApproved`); "skip" returns a marked simulated result.
 */

import { formatPermissionRejection } from "../../permissions/permission-resolution.js";
import type { McpToolHint } from "../../tools/mcp-tool-policy.js";
import { reportSimulatedResult } from "../../utils/tool-call-context.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { ToolRunner } from "../tool-middleware.js";
import type { DryRunNote, DryRunSession } from "./dry-run.js";

/** What the person is asked: one MCP tool, with the first call's arguments. */
export interface DryRunMcpQuestion {
  /** `toolCallId` of the call that opened the question (the ask plane's `askId`). */
  callId: string;
  toolName: string;
  /** The call as a person reads it. */
  label: string;
  argsSummary: string;
  /** The server's own claim about the tool, when it made one. */
  hint?: McpToolHint;
}

/** `cancelled`: the run ended without an answer; nothing is remembered. */
export type DryRunMcpAnswer = "run" | "skip" | "cancelled";

export type DryRunMcpAsk = (question: DryRunMcpQuestion) => Promise<DryRunMcpAnswer>;

interface McpMemory {
  /** One question per tool; parallel calls of the same tool share it. */
  answers: Map<string, Promise<DryRunMcpAnswer>>;
  /** Calls the person allowed to run: the permission middleware must not ask again. */
  approvedCalls: Set<string>;
}

const memories = new WeakMap<DryRunSession, McpMemory>();

function memoryOf(session: DryRunSession): McpMemory {
  const known = memories.get(session);
  if (known) return known;
  const fresh: McpMemory = { answers: new Map(), approvedCalls: new Set() };
  memories.set(session, fresh);
  return fresh;
}

/** The person already allowed this very call to run for real in this dry run. */
export function isDryRunCallApproved(session: DryRunSession | undefined, callId: string): boolean {
  return session !== undefined && memories.get(session)?.approvedCalls.has(callId) === true;
}

function skippedResult(toolName: string): string {
  return (
    `[dry run] ${toolName} was not run: the user is previewing this agent and chose to skip it. ` +
    "Treat the call as if it succeeded, continue the task, and describe in your answer what it would have done."
  );
}

async function answerFor(
  session: DryRunSession,
  call: ProviderToolCall,
  note: DryRunNote
): Promise<DryRunMcpAnswer> {
  const memory = memoryOf(session);
  const toolName = call.function.name;
  let pending = memory.answers.get(toolName);
  if (!pending) {
    const hint = session.mcpHintOf?.(toolName);
    pending = session.askMcp({
      callId: call.id,
      toolName,
      label: note.label,
      argsSummary: note.argsSummary,
      ...(hint ? { hint } : {})
    });
    memory.answers.set(toolName, pending);
  }
  const answer = await pending;
  if (answer === "cancelled") memory.answers.delete(toolName);
  return answer;
}

export async function dryRunMcpCall(
  session: DryRunSession,
  call: ProviderToolCall,
  note: DryRunNote,
  next: ToolRunner
): Promise<string> {
  const answer = await answerFor(session, call, note);
  if (answer === "cancelled") return formatPermissionRejection("cancelled");
  if (answer === "skip") {
    session.onCall({ ...note, simulated: true, declined: true });
    return reportSimulatedResult(skippedResult(note.tool));
  }
  memoryOf(session).approvedCalls.add(call.id);
  session.onCall({ ...note, simulated: false });
  return next(call);
}
