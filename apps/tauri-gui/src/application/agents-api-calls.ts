/**
 * The two agent routes with preconditions and refusal codes: `saveAgent` (`create`,
 * `expectedDigest`; `agent_changed` / `agent_exists`) and `runAgent` (a dry run of an unsaved form;
 * `wrong_runtime`). Split from `agents-api.ts`.
 */

import type { AgentTrust } from "../domain/agents.js";
import { readTrust } from "../domain/agents.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";
import type { AgentRunRequest, AgentsApi } from "./agents-api.js";
import type { AgentWriteScope } from "../domain/agent-editor.js";
import { homeRefusalText } from "./agent-home.js";
import {
  errorCodeOf,
  failure,
  homeParam,
  projectParam,
  runRefusal,
  type AgentsExecutor,
  type AgentsResult
} from "./agents-api-support.js";

export async function saveAgentCall(
  execute: AgentsExecutor,
  { scope, projectId, definition, create, expectedDigest }: Parameters<AgentsApi["save"]>[0]
): Promise<AgentsResult<{ trust?: AgentTrust }>> {
  const outcome = await execute("saveAgent", {
    scope,
    ...homeParam(projectId),
    definition,
    ...(create ? { create: true } : {}),
    ...(expectedDigest ? { expectedDigest } : {})
  });
  const error = failure(outcome, uiText("agents.errors.save"));
  if (error !== null) {
    const errorCode = errorCodeOf(outcome);
    return {
      ok: false,
      error: (errorCode?.startsWith("project_") && homeRefusalText(errorCode)) || error,
      ...(errorCode ? { errorCode } : {})
    };
  }
  const saved = outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result : null;
  const trust = readTrust(saved?.trust);
  return { ok: true, value: trust ? { trust } : {} };
}

export async function runAgentCall(
  execute: AgentsExecutor,
  request: AgentRunRequest
): Promise<AgentsResult<string>> {
  const outcome = await execute("runAgent", {
    name: request.name,
    ...projectParam(request.projectId ?? null),
    ...(request.extraText ? { extraText: request.extraText } : {}),
    ...(request.test || request.dryRun ? { test: true } : {}),
    ...(request.dryRun ? { dryRun: true } : {}),
    ...(request.dryRun && request.draft
      ? { definition: request.draft.definition, scope: request.draft.scope }
      : {}),
    ...(request.external ? { external: true } : {}),
    ...(request.attachments && request.attachments.length > 0
      ? { attachments: [...request.attachments] }
      : {}),
    ...(request.fromSessionId ? { fromSessionId: request.fromSessionId } : {})
  });
  const refused = runRefusal(outcome, uiText("agents.errors.run"));
  const result = outcome.kind === "ok" ? outcome.result : null;
  const sessionId = isRecord(result) ? result.sessionId : undefined;
  if (refused === null && typeof sessionId === "string") return { ok: true, value: sessionId };
  const errorCode = errorCodeOf(outcome);
  return {
    ok: false,
    error: refused?.error ?? uiText("agents.errors.run"),
    ...(refused && refused.problems.length > 0 ? { problems: refused.problems } : {}),
    ...(errorCode ? { errorCode } : {})
  };
}

/** Where a definition file lives, as `moveAgent` addresses it. */
export interface MoveEnd {
  scope: AgentWriteScope;
  /** The home project; null = none. */
  projectId: string | null;
}

export async function moveAgentCall(
  execute: AgentsExecutor,
  input: { name: string; from: MoveEnd; to: MoveEnd }
): Promise<AgentsResult<{ trust?: AgentTrust }>> {
  const end = (place: MoveEnd) => ({ scope: place.scope, projectId: place.projectId });
  const outcome = await execute("moveAgent", {
    name: input.name,
    from: end(input.from),
    to: end(input.to)
  });
  const error = failure(outcome, uiText("agents.editor.moveFailed"));
  if (error === null) {
    const moved = outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result : null;
    const trust = readTrust(moved?.trust);
    return { ok: true, value: trust ? { trust } : {} };
  }
  const errorCode = errorCodeOf(outcome);
  return {
    ok: false,
    error: (errorCode && homeRefusalText(errorCode)) || error,
    ...(errorCode ? { errorCode } : {})
  };
}
