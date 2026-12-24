/**
 * Orchestrator reuse/create + event bridge + execute block extracted from
 * AgentController.sendComposer. Reuses the live/session orchestrator when
 * the reuse key is unchanged, otherwise builds a fresh one, wires the event
 * bridge, assembles the code-surface preflight context, and runs the turn.
 */

import type { ProviderMessage } from "../provider/openai-compatible-gateway.js";
import type { ChatThinkingMode } from "./theme.js";
import { AgentOrchestrator } from "./orchestrator.js";
import { recordUnrunSubmit } from "./orchestrator/orchestrator-run-entry.js";
import { COMPOSER_COMMAND_SENTINEL } from "./commands.js";
import {
  formatConventionSection,
  liveConventionMemories,
  loadProjectConventionsFile
} from "./project-conventions.js";
import { ensureHarnessOwnedExclude } from "./policy/harness-owned-exclude.js";
import { buildPreflightContextPack } from "./preflight-context.js";
import { isThinkingDemotedForSubmit, thinkingContextMessages } from "./thinking-mode-config.js";
import type { ReasoningCapability } from "../models/lmstudio-reasoning-capabilities.js";
import type { SendComposerHost } from "./send-composer-host.js";
import { applyLiveSystemPrompt, type LiveSystemPromptHost } from "./send-composer-live-prompt.js";
import {
  buildOrchestratorConfig,
  type OrchestratorConfigHost
} from "./send-composer-orchestrator-config.js";
import { settleTodosAtRunEnd } from "./agent-store-reducers.js";
import type { OrchestratorTurnInput } from "./send-composer-turn-input.js";
import {
  ledgerForNewOrchestrator,
  seedHistoryForNewOrchestrator,
  seedSubmitUntrustedInput,
  type SeedHost
} from "./send-composer-seed.js";
import { attachEventBridge, type BridgeHost } from "./send-composer-event-bridge.js";

export function sessionOrchestratorReuseKey(input: {
  sessionId: string;
  chatThinkingMode: ChatThinkingMode;
  isChatSurface: boolean;
}): string {
  // A thinking-setting change mints a new orchestrator (new template kwargs /
  // reasoning_effort for the session); nothing per message does.
  return `${input.sessionId}:${input.chatThinkingMode}:${input.isChatSurface ? "chat" : "code"}`;
}

/** A user-invoked command speaks in the user's voice (never collapsed into turn control). */
function commandContextMessage(content: string): ProviderMessage {
  return {
    role: content.trimStart().startsWith(COMPOSER_COMMAND_SENTINEL) ? "user" : "system",
    content
  };
}

function collapseSystemContextMessages(messages: ProviderMessage[]): ProviderMessage[] {
  const systemContents = messages
    .flatMap((message) =>
      message.role === "system" && typeof message.content === "string"
        ? [message.content.trim()]
        : []
    )
    .filter(Boolean);
  const nonSystem = messages.filter((message) => message.role !== "system");
  if (systemContents.length <= 1) return messages;
  return [
    {
      role: "system",
      content: ["[TURN CONTROL CONTEXT]", ...systemContents].join("\n\n")
    },
    ...nonSystem
  ];
}

/**
 * An orchestrator serves the conversation it was built for: per-session state
 * (background settle notices, usage, traces) is keyed by that id. After a
 * session switch `restoreHistory` can leave a previous conversation's
 * orchestrator holding the restored history, so a resume must not adopt it.
 */
export function servesSession<T extends { readonly sessionId: string }>(
  orchestrator: T | null,
  sessionId: string
): orchestrator is T {
  return orchestrator?.sessionId === sessionId;
}

type AcquireHost = OrchestratorConfigHost &
  SeedHost &
  Pick<
    SendComposerHost,
    "getSessionModeKey" | "getCurrentOrchestrator" | "refreshToolsForActiveRun"
  >;
type BindHost = Pick<
  SendComposerHost,
  "deps" | "setCurrentOrchestrator" | "setSessionOrchestrator" | "setSessionModeKey"
>;
type FinishHost = Pick<SendComposerHost, "store" | "getEpoch" | "getEventBridge" | "releaseKvSlot">;
type TurnHost = AcquireHost &
  BindHost &
  BridgeHost &
  FinishHost &
  LiveSystemPromptHost &
  Pick<SendComposerHost, "getContextEpochController" | "acquireKvSlot">;

/** Reuse the live / session orchestrator when its key is unchanged, otherwise build a fresh one. */
function acquireOrchestrator(
  host: AcquireHost,
  input: OrchestratorTurnInput,
  modeKey: string
): AgentOrchestrator {
  const { currentState, isResume, systemPrompt, routerTools, subAgentTools, promptChanged } = input;
  const sessionOrchestrator = host.getSessionOrchestrator();
  const canReuse =
    !isResume &&
    sessionOrchestrator &&
    host.getSessionModeKey() === modeKey &&
    sessionOrchestrator.status !== "error";

  const currentOrchestrator = host.getCurrentOrchestrator();
  if (isResume && servesSession(currentOrchestrator, currentState.sessionId)) {
    return currentOrchestrator;
  }
  if (canReuse && sessionOrchestrator) {
    sessionOrchestrator.setRefreshToolsForContext(async ({ query, reason }) =>
      host.refreshToolsForActiveRun(query, reason)
    );
    // Only push the prompt update if it actually changed — avoids a
    // redundant string assignment inside the orchestrator on every turn.
    if (promptChanged) {
      sessionOrchestrator.updateSystemPrompt(systemPrompt);
    }
    sessionOrchestrator.replaceTools(routerTools, subAgentTools);
    return sessionOrchestrator;
  }
  const seed = seedHistoryForNewOrchestrator(host, isResume);
  const orchestrator = new AgentOrchestrator({
    ...buildOrchestratorConfig(host, input, seed),
    untrustedContentLedger: ledgerForNewOrchestrator(host, currentState.sessionId, seed)
  });
  orchestrator.setRefreshToolsForContext(async ({ query, reason }) =>
    host.refreshToolsForActiveRun(query, reason)
  );
  return orchestrator;
}

/**
 * A stopped run can still be unwinding through an await that cannot be
 * cancelled. This submit neither rebinds nor runs beside it, and its late
 * events no longer reach the transcript.
 */
async function awaitCancelledRun(
  host: Pick<
    SendComposerHost,
    "getSessionOrchestrator" | "getCurrentOrchestrator" | "getEventBridge"
  >,
  sessionId: string
): Promise<void> {
  host.getEventBridge()?.detach();
  for (const orchestrator of [host.getSessionOrchestrator(), host.getCurrentOrchestrator()]) {
    if (servesSession(orchestrator, sessionId)) await orchestrator.whenCancelledRunSettled();
  }
}

/** Make the orchestrator the session's and carry this submit's per-turn settings onto it. */
function bindOrchestratorToSubmit(
  host: BindHost,
  orchestrator: AgentOrchestrator,
  input: OrchestratorTurnInput,
  modeKey: string
): void {
  host.setCurrentOrchestrator(orchestrator);
  host.setSessionOrchestrator(orchestrator);
  host.setSessionModeKey(modeKey);
  orchestrator.submitInput.setGoalThisSubmit(input.goal === true);
  orchestrator.setAttachmentEvidenceTargets(input.attachmentEvidenceTargets);
  orchestrator.submitInput.setDesignSelections(input.designSelections);
  seedSubmitUntrustedInput(orchestrator.untrustedContentLedger, input, host.deps.workspaceRoot);
  if (host.deps.embedTextsForToolRerank) {
    orchestrator.embedTexts = host.deps.embedTextsForToolRerank;
  }
  orchestrator.setToolContextReminder(input.toolContextReminder);
  orchestrator.submitInput.setThinkingDemoted(isThinkingDemotedForSubmit(input.chatThinkingMode));
  orchestrator.submitInput.setReasoningDisableEffort(input.reasoningDisableEffort);
}

/** Code-surface preparation: project conventions and the preflight context pack. */
async function harnessContextMessagesOf(
  host: Pick<SendComposerHost, "deps">,
  isChatSurface: boolean,
  modelText: string
): Promise<ProviderMessage[]> {
  const harnessContextMessages: ProviderMessage[] = [];
  if (!isChatSurface) {
    await ensureHarnessOwnedExclude(host.deps.workspaceRoot);
    const conventionFile = loadProjectConventionsFile(host.deps.workspaceRoot);
    const conventionMemories = await liveConventionMemories(
      host.deps.memoryInjector?.getConventionMemories() ?? [],
      host.deps.workspaceRoot
    );
    const conventionSection = formatConventionSection({
      fileContent: conventionFile,
      memories: conventionMemories
    });
    if (conventionSection) {
      harnessContextMessages.push({ role: "system", content: conventionSection });
    }
    const preflight = await buildPreflightContextPack({
      workspaceRoot: host.deps.workspaceRoot,
      userMessage: modelText
    });
    if (preflight) {
      harnessContextMessages.push({ role: "system", content: preflight });
    }
  }
  return harnessContextMessages;
}

function submitContextMessagesOf(
  harnessContextMessages: ProviderMessage[],
  input: OrchestratorTurnInput,
  reasoningCapability: ReasoningCapability | undefined
): ProviderMessage[] {
  const { commandContext, chatThinkingMode, hookContextMessages, documentContext } = input;
  const { requestedThinkingMode } = input;
  const { skillArgumentBinding, skillTurnDirectives } = input;
  const collapsed = collapseSystemContextMessages([
    ...harnessContextMessages,
    ...(commandContext ? [commandContextMessage(commandContext)] : []),
    ...thinkingContextMessages(
      chatThinkingMode,
      requestedThinkingMode ?? chatThinkingMode,
      input.currentState.activeModel,
      input.currentState.activeProvider,
      reasoningCapability
    ),
    ...hookContextMessages,
    ...(documentContext ? [documentContext] : []),
    ...(skillArgumentBinding ? [{ role: "user" as const, content: skillArgumentBinding }] : []),
    ...(skillTurnDirectives ? [{ role: "system" as const, content: skillTurnDirectives }] : [])
  ]);
  // Bodies stay out of the collapse: each is committed to history as its own message.
  return [
    ...collapsed,
    ...input.skillBodies.map((content) => ({ role: "system" as const, content }))
  ];
}

function finishTurn(host: FinishHost, orchestrator: AgentOrchestrator, epoch: number): void {
  // Persist slot KV after a successful turn so the next session switch can restore.
  host.releaseKvSlot({ save: epoch === host.getEpoch() });

  if (epoch === host.getEpoch()) {
    host.getEventBridge()?.finalizeUserTurnPresentation();
    // One update: hosts that release an idle chat must see its outcome with it.
    host.store.setState((prev) => ({
      ...prev,
      isLoading: false,
      generating: false,
      generationPhase: "idle",
      generationNotice: undefined,
      todos: settleTodosAtRunEnd(prev.todos),
      // A harness soft-stop keeps its answer but is not done (`completeTurn` "blocked").
      lastRunOutcome: orchestrator.turnState?.current === "blocked" ? "blocked" : "completed"
    }));
  }
}

/**
 * A submit stopped before `execute` keeps its row in the transcript, so the
 * orchestrator holding this conversation's history takes the message too; a
 * reused one is never re-seeded and the model would not see it.
 */
function keepUnrunSubmit(
  host: Pick<SendComposerHost, "deps" | "store">,
  input: OrchestratorTurnInput,
  orchestrator: AgentOrchestrator
): void {
  // Only while this submit's own row is there: a rewind may have removed it.
  const rows = host.store.getState().messages;
  if (!rows.some((message) => message.id === input.userRowId)) return;
  seedSubmitUntrustedInput(orchestrator.untrustedContentLedger, input, host.deps.workspaceRoot);
  const { commandContext, documentContext, skillArgumentBinding } = input;
  recordUnrunSubmit(orchestrator.history, input.modelText, [
    ...(commandContext ? [commandContextMessage(commandContext)] : []),
    ...(documentContext ? [documentContext] : []),
    ...(skillArgumentBinding ? [{ role: "user" as const, content: skillArgumentBinding }] : [])
  ]);
}

export async function runOrchestratorTurn(
  host: TurnHost,
  input: OrchestratorTurnInput
): Promise<void> {
  const { currentState, modelText, imageAttachments, isChatSurface, chatThinkingMode } = input;
  const { attachmentEvidenceDirective, epoch } = input;
  const submittedAtMs = input.submittedAtMs ?? Date.now();

  const modeKey = sessionOrchestratorReuseKey({
    sessionId: currentState.sessionId,
    chatThinkingMode,
    isChatSurface
  });
  await awaitCancelledRun(host, currentState.sessionId);
  if (epoch !== host.getEpoch()) {
    // Without a history of its own the next orchestrator seeds from the store.
    const kept = host.getSessionOrchestrator();
    if (servesSession(kept, currentState.sessionId) && kept.getHistory().length > 0) {
      keepUnrunSubmit(host, input, kept);
    }
    return;
  }
  const orchestrator = acquireOrchestrator(host, input, modeKey);
  bindOrchestratorToSubmit(host, orchestrator, input, modeKey);

  // Mode/date/instructions admit via Context Epoch. A replaced baseline
  // lands in msg0 before this submit's first request; the compaction that
  // asked for it paid the re-prefill.
  const epochController = host.getContextEpochController();
  const epochBefore = epochController.getEpochId();
  await epochController.admitAtBoundary(orchestrator.history);
  if (epochController.getEpochId() !== epochBefore) applyLiveSystemPrompt(host);
  const historyAtBind = orchestrator.getHistory().length;

  attachEventBridge(
    host,
    orchestrator,
    epoch,
    isChatSurface,
    submittedAtMs,
    input.attachmentCitationSources
  );
  // Take the endpoint's slot for this submit (save→restore|erase when another
  // chat's KV is in it).
  await host.acquireKvSlot();

  const harnessContextMessages = await harnessContextMessagesOf(host, isChatSurface, modelText);
  const submitContextMessages = submitContextMessagesOf(
    harnessContextMessages,
    input,
    host.deps.getReasoningCapability?.(input.currentState.activeModel)
  );
  // A stop during the preparation above (before `execute` arms its abort) would
  // otherwise be lost: the run would go on and write after the user stopped it
  // or its chat was deleted.
  if (epoch !== host.getEpoch()) {
    // A later submit that already ran here would be followed by an older message.
    if (orchestrator.getHistory().length === historyAtBind) {
      keepUnrunSubmit(host, input, orchestrator);
    }
    host.releaseKvSlot({ save: false });
    return;
  }
  await orchestrator.execute(modelText, imageAttachments, "main", [
    ...submitContextMessages,
    ...(attachmentEvidenceDirective
      ? [{ role: "system" as const, content: attachmentEvidenceDirective }]
      : [])
  ]);

  finishTurn(host, orchestrator, epoch);
}
