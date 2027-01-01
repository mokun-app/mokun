/**
 * CLI permission-ask transport — pending dialog lifecycle only. The question
 * itself is the permission plane's (`PermissionController.ask` context
 * `prompt`); this transport parks it, it never re-derives it.
 */

import { enqueuePermissionAsk, type ParkedPermissionAsk } from "./permission-ask-queue.js";
import type { AgentStore } from "../store/agent-store.js";
import {
  normalizePermissionResolution,
  type PermissionResolution
} from "../../permissions/permission-resolution.js";
import type { PermissionAskPrompt, PermissionAskPreflightInput } from "./permission-ask-types.js";
import type { ProviderToolCall } from "../../provider/openai-provider-types.js";

export type PermissionAskLifecycle = { suspend(): void; resume(): void };

export type PermissionAskContext = {
  rememberablePathPrefix?: string;
  /** Sub-agent that made the call — shown in the dialog. */
  requestedBy?: { id: string; name: string };
  /** The user's decision for this call (settings `ask` rule, data-flow or egress ask) — never auto-answer. */
  forceDialog?: boolean;
  /** The catalog phrase behind the ask reason (path-boundary asks). */
  reasonPhrase?: PermissionAskPreflightInput["askReasonPhrase"];
  /** The permission plane's question for this call, offers included: parked as it is. */
  prompt: PermissionAskPrompt;
  /** The approval mode alone asks: the dialog may offer switching the chat to accept-edits. */
  readsOutside?: true;
  modeOnly?: true;
  /** One question for these calls (the first is the asking call). */
  batch?: { toolCallIds: string[] };
  /** Unified diff of what the call would change (`permission-ask-diff.ts`). */
  diff?: string;
};

/** What a parked dialog needs of its prompt: a dry run's question has no command, safety verdict or offers. */
export type ParkedAskPrompt = Pick<PermissionAskPrompt, "toolName" | "displayReason"> &
  Partial<PermissionAskPrompt>;

/** Park a permission prompt on the asking conversation's store; parallel asks queue behind the head. */
export function parkPermissionAskDialog(
  scope: { store: AgentStore },
  input: {
    toolCallId: string;
    prompt: ParkedAskPrompt;
    lifecycle?: PermissionAskLifecycle;
    requestedBy?: { id: string; name: string };
    forced?: boolean;
    readsOutside?: true;
    modeOnly?: boolean;
    batch?: { toolCallIds: string[] };
    diff?: string;
    /** A dry run's question about one MCP tool (`DryRunSession.askMcp`). */
    dryRun?: NonNullable<ParkedPermissionAsk["dryRun"]>;
  }
): Promise<PermissionResolution> {
  return new Promise<PermissionResolution>((resolve) => {
    let settled = false;
    const resolveOnce = (resolution: boolean | PermissionResolution) => {
      if (settled) return;
      settled = true;
      input.lifecycle?.resume();
      resolve(normalizePermissionResolution(resolution));
    };

    input.lifecycle?.suspend();
    const { prompt } = input;
    enqueuePermissionAsk(scope.store, {
      entry: {
        toolCallId: input.toolCallId,
        toolName: prompt.toolName,
        reason: prompt.displayReason,
        phrases: {
          ...(prompt.displayReasonPhrase ? { reason: prompt.displayReasonPhrase } : {}),
          ...(prompt.whyPhrase ? { why: prompt.whyPhrase } : {}),
          ...(prompt.safetyWarningPhrase ? { safetyWarning: prompt.safetyWarningPhrase } : {}),
          ...(prompt.fields?.length ? { fields: prompt.fields } : {}),
          ...(prompt.sentences ? { sentences: prompt.sentences } : {})
        },
        ...(prompt.command ? { command: prompt.command } : {}),
        ...(prompt.commandSegments?.length ? { commandSegments: prompt.commandSegments } : {}),
        ...(prompt.suggestedPrefixes?.length
          ? { suggestedPrefixes: prompt.suggestedPrefixes }
          : {}),
        ...(prompt.programPrefixes?.length ? { programPrefixes: prompt.programPrefixes } : {}),
        ...(prompt.asksEachTime ? { asksEachTime: true as const } : {}),
        ...(prompt.leavesSandbox ? { leavesSandbox: true as const } : {}),
        ...(prompt.generalChats ? { generalChats: true as const } : {}),
        ...(prompt.safetyWarning
          ? {
              safetyWarning: prompt.safetyWarning,
              ...(prompt.safetyLevel ? { safetyLevel: prompt.safetyLevel } : {})
            }
          : {}),
        ...(prompt.rememberPathPrefix ? { rememberPathPrefix: prompt.rememberPathPrefix } : {}),
        ...(input.requestedBy ? { requestedBy: input.requestedBy } : {}),
        ...(input.forced ? { forced: true } : {}),
        ...(input.readsOutside ? { readsOutside: true as const } : {}),
        ...(input.modeOnly ? { modeOnly: true } : {}),
        ...(input.batch ? { batch: input.batch } : {}),
        ...(input.diff ? { diff: input.diff } : {}),
        ...(prompt.purpose ? { purpose: prompt.purpose } : {}),
        ...(prompt.rememberRule ? { rememberRule: prompt.rememberRule } : {}),
        ...(input.dryRun ? { dryRun: input.dryRun } : {}),
        resolve: resolveOnce
      }
    });
  });
}

/** GUI permissionController.ask: parks the plane's question on the asking conversation. */
export async function resolveGuiPermissionAsk(
  scope: { store: AgentStore },
  toolCall: ProviderToolCall,
  lifecycle: PermissionAskLifecycle | undefined,
  askContext: PermissionAskContext
): Promise<PermissionResolution> {
  return parkPermissionAskDialog(scope, {
    toolCallId: toolCall.id,
    prompt: askContext.prompt,
    ...(lifecycle ? { lifecycle } : {}),
    ...(askContext.requestedBy ? { requestedBy: askContext.requestedBy } : {}),
    ...(askContext.forceDialog ? { forced: true } : {}),
    ...(askContext.readsOutside ? { readsOutside: true as const } : {}),
    ...(askContext.modeOnly ? { modeOnly: true } : {}),
    ...(askContext.batch ? { batch: askContext.batch } : {}),
    ...(askContext.diff ? { diff: askContext.diff } : {})
  });
}
