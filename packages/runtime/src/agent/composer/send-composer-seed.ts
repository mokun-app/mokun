/**
 * What a new orchestrator starts from: the history seed, the session's
 * untrusted-content ledger, the cold-start `/compact` orchestrator and the
 * outside content a submit declares.
 */

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { projectForeignMarkStore } from "../provenance/foreign-marks.js";
import { workspaceRelativeAttachmentPath } from "../document-attachment-context.js";
import { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import { prepareControlInjection } from "../../utils/control-injection.js";
import { toFullProviderHistoryMessages, toProviderHistoryMessages } from "../history-utils.js";
import { LOCAL_DEFAULT_MAX_CONTEXT_MESSAGES } from "../../models/model-runtime-profile.js";
import type { SendComposerHost } from "./send-composer-host.js";
import {
  liveModelForRole,
  onHistoryCompactedOf,
  restateSessionContextOf
} from "./send-composer-orchestrator-config.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import type { SlashCommandHost } from "./slash-handlers.js";
import { provenanceEmbeddingProvider } from "../provenance/provenance-embedding-provider.js";
import { noteUntrustedProse, replayLedgerFromHistory } from "../provenance/semantic-provenance.js";
import type {
  SubmitUntrustedInput,
  UntrustedContentLedger
} from "../provenance/untrusted-content-ledger.js";
import type { OrchestratorTurnInput } from "./send-composer-turn-input.js";

export type SeedHost = Pick<
  SendComposerHost,
  "deps" | "store" | "getSessionOrchestrator" | "getSessionLedger" | "getContextEpochController"
>;

/**
 * The session's ledger for a new orchestrator; a ledger first created here is
 * rebuilt from the whole stored history (the seed is windowed and bridged, yet
 * the model still sees summaries of what the cut rows held) and the seed.
 */
export function ledgerForNewOrchestrator(
  host: SeedHost,
  sessionId: string,
  history: readonly ProviderMessage[]
): UntrustedContentLedger {
  const { ledger, isNew } = host.getSessionLedger(sessionId);
  if (isNew) {
    const root = host.deps.workspaceRoot;
    ledger.foreignMarks.attach(projectForeignMarkStore(root));
    const state = host.store.getState();
    const replayed = new Set<string>();
    const provider = provenanceEmbeddingProvider();
    replayLedgerFromHistory(ledger, toFullProviderHistoryMessages(state), root, provider, replayed);
    replayLedgerFromHistory(ledger, history, root, provider, replayed);
    replayStoredSubmitInputs(ledger, state.messages, root);
  }
  return ledger;
}

/**
 * The stored markers of what a submit read but did not author, noted the way
 * the live submit did: a session's message, the attachments' source paths and
 * the declared outside content. Attachment text itself is not stored, so a
 * message with attachments is noted conservatively by its sources.
 */
export function replayStoredSubmitInputs(
  ledger: UntrustedContentLedger,
  messages: readonly StoreMessage[],
  workspaceRoot: string
): void {
  for (const message of messages) {
    if (message.role !== "user") continue;
    const attachmentSourcePaths = [
      ...(message.attachmentPaths ?? []),
      ...(message.documentAttachments ?? []).flatMap((doc) =>
        doc.originalPath ? [doc.originalPath] : []
      )
    ];
    seedSubmitUntrustedInput(
      ledger,
      {
        attachmentUntrustedContents: [],
        attachmentSourcePaths,
        ...(message.fromSession ? { sessionMessageText: message.modelText ?? message.text } : {}),
        ...(message.untrustedInput ? { untrustedInput: message.untrustedInput } : {})
      },
      workspaceRoot
    );
  }
}

/**
 * Seed history for a freshly created orchestrator.
 *
 * PREFERRED SOURCE: the previous orchestrator of this session. It holds the
 * model-facing history verbatim. The store does NOT — `applyToolMessage` records
 * the DISPLAY summary, which for a generic tool is `truncate(rawOutput, 200)`
 * (see `formatters/tool-results.ts`). Rebuilding the model's history from the
 * store therefore silently replaced real tool output with 200-char stubs:
 * measured on a follow-up turn, three web-search results collapsed from 33,915
 * to 639 characters. That is a data loss (the agent forgets what it found), and
 * it rewrites already-sent history, so the whole KV prefix re-prefills too.
 *
 * `sessionOrchestrator` is safe to read here: `restoreHistory()` nulls it on
 * every session switch/load, so it always belongs to the current conversation.
 * Same-session rewind/regenerate/edit call `truncateConversationHistory`, which
 * keeps the session orchestrator alive with a sliced full-fidelity history.
 * A null therefore means a genuine cold start, and the (lossy) store projection
 * is then the only thing available — which is exactly what it was built for.
 *
 * On a non-resume turn `applyUserMessage` has ALREADY written this turn's user
 * message to the STORE, and `orchestrator.execute()` appends it again right
 * after construction — so hydrating the store projection verbatim seeded the
 * request twice. Drop that trailing user message from the store projection
 * only; `execute()` owns it. The LIVE history never holds this turn's message
 * (execute has not run), so a trailing user message there is the PRIOR request
 * of an aborted/errored submit — already served to the model. Dropping it lost
 * the user's request and rewrote served history. A resume does not call
 * `applyUserMessage`, so the store's trailing user message is kept there too.
 * This matches the reuse path (live history + execute() append), so both yield
 * two consecutive user rows after an aborted submit; strict-alternation
 * templates get them merged by the render plane (`renderStrictLocalMessageSequence`,
 * learned via `isStrictLeadingSystemRejection`), never by rewriting history.
 */
export function seedHistoryForNewOrchestrator(
  host: SeedHost,
  isResume: boolean
): ProviderMessage[] {
  const live = host.getSessionOrchestrator()?.getHistory();
  if (live && live.length > 0) return live.map((message) => ({ ...message }));
  const messages = toProviderHistoryMessages(
    host.store.getState(),
    host.deps.getMaxContextMessages?.() ??
      host.deps.maxContextMessages ??
      LOCAL_DEFAULT_MAX_CONTEXT_MESSAGES
  );
  const served = !isResume && messages.at(-1)?.role === "user" ? messages.slice(0, -1) : messages;
  if (served.length === 0) return served;
  // The store keeps no notices; the ones the conversation opened with stand where they stood.
  const opening = host.getContextEpochController().getOpeningNotices();
  return [
    ...opening.map((notice): ProviderMessage => ({
      role: "system",
      content: prepareControlInjection(notice)
    })),
    ...served
  ];
}

/**
 * `/compact` on an idle conversation that has no orchestrator yet (cold start,
 * session switch): the store projection is all there is, so seed from it the way
 * a first send does and keep the orchestrator as the session's history owner —
 * the next send adopts its (compacted) history through
 * {@link seedHistoryForNewOrchestrator}. No live surface exists, so the bridge is
 * the deterministic seed. Null when the conversation has no stored messages.
 */
function seedColdCompactionOrchestrator(host: SendComposerHost): AgentOrchestrator | null {
  // A control command writes no user row, so a trailing user message is stored history.
  const initialMessages = seedHistoryForNewOrchestrator(host, true);
  if (initialMessages.length === 0) return null;
  const orchestrator = new AgentOrchestrator({
    gateway: host.deps.gateway,
    ...(host.deps.gatewayForRole ? { gatewayForRole: host.deps.gatewayForRole } : {}),
    systemPrompt: host.getPromptCache()?.prompt ?? "",
    initialMessages,
    untrustedContentLedger: ledgerForNewOrchestrator(
      host,
      host.store.getState().sessionId,
      initialMessages
    ),
    tools: [],
    workspaceRoot: host.deps.workspaceRoot,
    sessionId: host.store.getState().sessionId,
    ...(host.deps.getMaxPromptTokens ? { getMaxPromptTokens: host.deps.getMaxPromptTokens } : {}),
    ...(host.deps.getServedContextTokens
      ? { getServedContextTokens: host.deps.getServedContextTokens }
      : {}),
    modelForRole: liveModelForRole(host),
    onHistoryCompacted: onHistoryCompactedOf(host),
    restateSessionContext: restateSessionContextOf(host)
  });
  host.setSessionOrchestrator(orchestrator);
  return orchestrator;
}

export function slashCommandHostOf(host: SendComposerHost): SlashCommandHost {
  return {
    getSessionOrchestrator: () => host.getSessionOrchestrator(),
    seedColdOrchestrator: () => seedColdCompactionOrchestrator(host)
  };
}

/** The turn-input fields for what the submit's sender declares as outside content. */
export function submitUntrustedFields(
  options: { fromSession?: unknown; untrustedInput?: SubmitUntrustedInput },
  modelText: string
): Pick<OrchestratorTurnInput, "sessionMessageText" | "untrustedInput"> {
  return {
    ...(options.fromSession ? { sessionMessageText: modelText } : {}),
    ...(options.untrustedInput ? { untrustedInput: options.untrustedInput } : {})
  };
}

/** What this submit reads but did not author: attachments and a session's message enter the ledger as untrusted. */
export function seedSubmitUntrustedInput(
  ledger: UntrustedContentLedger,
  input: Pick<
    OrchestratorTurnInput,
    | "attachmentUntrustedContents"
    | "attachmentSourcePaths"
    | "sessionMessageText"
    | "untrustedInput"
  >,
  workspaceRoot: string
): void {
  for (const content of input.attachmentUntrustedContents) {
    if (content.trim()) ledger.noteAttachment(content);
  }
  for (const sourcePath of input.attachmentSourcePaths ?? []) {
    ledger.noteTaintedSource(sourcePath, workspaceRoot);
    const toolPath = workspaceRelativeAttachmentPath(sourcePath, workspaceRoot);
    if (toolPath) ledger.noteTaintedSource(toolPath, workspaceRoot);
  }
  if (input.sessionMessageText) noteUntrustedProse(ledger, input.sessionMessageText);
  const declared = input.untrustedInput;
  if (!declared) return;
  if (declared.text?.trim()) noteUntrustedProse(ledger, declared.text);
  for (const sourcePath of declared.sourcePaths ?? []) {
    ledger.noteTaintedSource(sourcePath, workspaceRoot);
    const toolPath = workspaceRelativeAttachmentPath(sourcePath, workspaceRoot);
    if (toolPath) ledger.noteTaintedSource(toolPath, workspaceRoot);
  }
  for (const root of declared.foreignRoots ?? []) ledger.noteForeignSource(root, workspaceRoot);
}
