/**
 * Shape declarations for `AgentStore`/`AgentState` — split out from
 * `agent-store.ts` so the store module can stay focused on behavior. All
 * public types re-exported from `agent-store.ts` (and from `index.ts`) keep
 * their original names/paths for callers.
 */
import type { ApprovalMode } from "../../permissions/approval-mode.js";
import type { SubmitUntrustedInput } from "../provenance/untrusted-content-ledger.js";
import type { ChatThinkingMode } from "../theme.js";
import type { GenerationPhase } from "../generation-phase.js";
import type { TodoItem } from "../../tools/todo.js";
import type { CompactionCheckpoint } from "../compaction-checkpoint-types.js";
import type { HarnessStopCode } from "../../display-catalog/harness-stop.js";
import type { DisplayPhrase, UserInputStepPhrases } from "../../contracts/presentation-types.js";
import type { MessageActionKind } from "../presentation/message-actions.js";
import type { ProviderFailureKind } from "../../provider/provider-error-copy.js";
import type { ContextWindowSource } from "../../models/context-window-resolve.js";
import type { ToolOutcomePresentation } from "../airlock/types.js";
import type {
  LiveTurnPresentation,
  MessagePresentation,
  SubAgentRunPresentation
} from "../../contracts/presentation-types.js";
import type { ToolCallRecord, ToolCallTransition } from "../tool-call-record.js";
import type { HarnessObservabilitySnapshot } from "../harness-observability.js";
import type { TaskBudgetSnapshot } from "../orchestrator/task-budget.js";

export type ProviderHealth = "healthy" | "degraded" | "down";
/** `explore` is read-only; `general` has the parent's full code surface. */
export type SubAgentType = "explore" | "general";
export type SubAgentStatus = "pending" | "running" | "completed" | "error";

export interface SubAgentInfo {
  id: string;
  name: string;
  type: SubAgentType;
  status: SubAgentStatus;
  goal: string;
  /** Icon key of the agent's cup (`subAgentIconKey`). */
  icon?: string;
  currentAction?: string;
}

export type StoreRole = "user" | "assistant" | "system" | "tool";

/** Who should see this store message in the chat UI (OpenCode synthetic analogue). */
export type StoreMessageAudience = "user" | "control";

export {
  START_FAILED_SOURCES,
  type HarnessTextBlock,
  type NoticeArgs,
  type NoticeArgsByKind,
  type NoticeKind,
  type NoticePhraseArgs,
  type ProviderRetryFailure,
  type StartFailedSource,
  type TransportRetryDiscard,
  type TurnEnding
} from "../../display-catalog/notice-types.js";
import type {
  HarnessTextBlock,
  NoticeArgs,
  NoticeKind,
  NoticePhraseArgs
} from "../../display-catalog/notice-types.js";

export type StoreMessage = {
  id: string;
  order: number;
  role: StoreRole;
  text: string;
  reasoning?: string | undefined;
  createdAt: number;
  /** Presentation audience; `"control"` is harness-only and never renders. Omitted = `"user"`. */
  audience?: StoreMessageAudience;
  /** User messages: short outline title from the idle side call (`session-request-titles.ts`). */
  /** System notices: the language-free kind (+ args) of this notice. */
  noticeKind?: NoticeKind;
  noticeArgs?: NoticeArgs;
  /** Notice args that are display phrases (e.g. a provider error's `copy`); clients ignore them. */
  noticePhrases?: NoticePhraseArgs;
  agentId?: string;
  toolName?: string;
  toolCallId?: string;
  toolCalls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
  /**
   * Dual-channel: model-facing tool body for cold restore / provider history.
   * `text` may be a short GUI displaySummary; never rehydrate the model from
   * that alone (AGENTS.md). Omitted when identical to `text`.
   */
  modelText?: string;
  /**
   * Sub-agent run record on the run's start notice — status, steps, activity
   * and usage, updated in place (`agent/event-bridge/event-bridge-child-added.ts`).
   */
  subAgentRun?: SubAgentRunPresentation;
  /**
   * Compaction checkpoint on a `context_compacted` row — the stored side of a
   * committed context bridge, updated in place (`compaction-checkpoint.ts`).
   */
  compaction?: CompactionCheckpoint;
  requestTitle?: string;
  /** Original file paths of images attached to this user message. Used by the
   *  Swift UI to render thumbnails inside the sent message bubble. */
  attachmentPaths?: string[];
  /** Document attachments shown as compact chips in the UI. The extracted text
   *  is not stored here; it is sent as hidden one-turn model context. */
  documentAttachments?: StoreDocumentAttachment[];
  /** True when the tool result indicates a failure (error, non-zero exit, etc). */
  isError?: boolean;
  /** Bounded outcome metadata; raw/large tool values stay in text only. */
  toolOutcome?: ToolOutcomePresentation;
  /** Checkpoint run started by this user message — enables per-message restore in the UI. */
  checkpointRunId?: string;
  /** Said or answered inside a talk session that began at `startedAt` (`speech/talk/talk-stamp.ts`); clients draw one divider per session. */
  talk?: { startedAt: number };
  /**
   * A user-role message another conversation of this runtime sent
   * (`send_session_message`) — not typed by the user. `text` carries the
   * rendered envelope; this is the structured sender for clients and the hop
   * budget (`agent/session/session-messages.ts`).
   */
  fromSession?: SessionMessageOrigin;
  /** Outside content the starter of this submit declared (an agent run) — replayed into the ledger when the session is restored. */
  untrustedInput?: SubmitUntrustedInput;
  /** Web sources behind this tool result — rendered as clickable chips in the UI. */
  citations?: MessageCitation[];
  /** Structured inline UI rendered by the host app from safe data, not model-written JS. */
  inlineWidget?: InlineWidget;
  /** Canonical turn-step presentation — Swift renders from this, not glyph prefixes. */
  presentation?: MessagePresentation;
  /**
   * Final assistant message of a run the harness stopped (`harness-stop.ts`):
   * the language-free reason. Absent on ordinary answers and old transcripts.
   */
  stopCode?: HarnessStopCode;
  /**
   * Harness-authored blocks inside this answer (stop line, still-open note) as
   * data: the stored text keeps their base-language rendering, the wire shows
   * them in each client's UI language. Absent on old transcripts.
   */
  harnessBlocks?: HarnessTextBlock[];
  /**
   * Finished-turn step timeline attached to the turn-final assistant message.
   * Survives session restore so Swift can collapse/expand the same steps
   * that were shown live (Claude/Cursor-style).
   */
  turnPresentation?: LiveTurnPresentation;
  /**
   * Wire-only: Turn-Fidelity Plane truncated `reasoning` for the open snapshot.
   * Clients call `fetchMessageDetails` before painting full Thinking expand.
   * Never set on the store/persist path.
   */
  reasoningDeferred?: boolean;
  /**
   * Wire-only: `text` was truncated for the open snapshot (tool/system output,
   * or a user/assistant body over the wire cap). Clients call
   * `fetchMessageDetails` for the full body.
   */
  textDeferred?: boolean;
  /**
   * Wire-only: the transcript actions this row offers while the chat is idle
   * (`agent/presentation/message-actions.ts`). Absent = none. Never stored.
   */
  actions?: MessageActionKind[];
  /**
   * Plan-mode answer awaiting the user's approval (`permissions/approval-mode.ts`).
   * Set by the runtime when a plan-mode run ends; cleared when the plan is
   * answered or the mode leaves `plan`. Absent on old transcripts.
   */
  planApproval?: true;
};

/**
 * What the sender declares a session message is: `inform` asks nothing of the
 * receiver, `request` asks for work, `reply` answers a request the receiver sent.
 */
export type SessionMessageIntent = "inform" | "request" | "reply";

/** Sender of a message one conversation sent another (`send_session_message`). */
export interface SessionMessageOrigin {
  sessionId: string;
  /** The sender's own title (a rename or a model title), never the prompt it was derived from. */
  title?: string;
  /** Absent on rows stored before the sender declared one. */
  intent?: SessionMessageIntent;
  /** Messages in the chain so far, this one included — reset by every user message. */
  hop: number;
  /** The message without its model-facing envelope and footer — what clients draw. */
  body?: string;
}

/** A web source cited by a tool result (web_search hit or web_fetch page). */
export interface MessageCitation {
  url: string;
  title?: string;
  publishedAt?: string;
  /** Short excerpt for inline/hover source cards. */
  snippet?: string;
  /**
   * The site's icon as a raster `data:` URL — only on a page the tool loaded,
   * so showing it never needs a request to a site Mokun did not reach.
   */
  favicon?: string;
  /**
   * Label the producing tool printed for this source (`S3`). The answer cites
   * it as `[S3]`; the commit rewrite turns that into the turn-wide `[n]`.
   */
  label?: string;
}

export type InlineWidgetKind =
  "table" | "cards" | "checklist" | "metric-strip" | "timeline" | "image-gallery" | "chart";

export interface InlineWidgetColumn {
  key: string;
  label: string;
  numeric?: boolean;
}

export interface InlineWidgetMetric {
  label: string;
  value: string;
  detail?: string;
  tone?: "neutral" | "success" | "warning" | "danger";
}

export interface InlineWidgetItem {
  title: string;
  subtitle?: string;
  detail?: string;
  status?: string;
  tone?: "neutral" | "success" | "warning" | "danger";
  /** Direct https image link rendered inline (image-gallery, cards). */
  imageUrl?: string;
  /** https page opened when the user clicks the image. */
  linkUrl?: string;
  /** Clicking the item sends this as the user's next message (`chooseInlineWidgetReply`). */
  reply?: string;
}

/** The reply a widget was answered with — one per widget; the others go inert. */
export interface InlineWidgetChoice {
  /** Index into `items` (an item's `reply`). */
  item?: number;
  /** Index into `replies`. */
  reply?: number;
}

export interface InlineWidget {
  kind: InlineWidgetKind;
  /** What produced the widget, when a client draws it specially (`artifact_quality`: an artifact QA verdict). */
  role?: "artifact_quality";
  title: string;
  subtitle?: string;
  columns?: InlineWidgetColumn[];
  rows?: Array<Record<string, string | number | boolean | null>>;
  metrics?: InlineWidgetMetric[];
  items?: InlineWidgetItem[];
  /** Follow-up buttons; the text is the message a click sends. */
  replies?: string[];
  /** chart: the drawing (`chart-svg.ts`, host ink — inherits the text color). */
  chartSvg?: string;
  /** Set once the user answered the widget. */
  chosen?: InlineWidgetChoice;
}

/** A pending (attached, not yet sent) attachment — all kinds, all clients. */
/**
 * A context reference the user picked rather than a file they attached (the
 * browser pane's element picker): clients render it as a reference chip and
 * never list it among the chat's files.
 */
export interface StoreAttachmentReference {
  kind: "browser_element";
  url: string;
  title?: string;
  tag: string;
  selector: string;
  role?: string;
  name?: string;
  /**
   * A design viewer's selection of a page file: the selector of every selected
   * element, in order (`selector` is the first). Absent when the selection was
   * capped, so a present list is the whole selection.
   */
  selectors?: string[];
}

export interface StoreAttachment {
  id: string;
  label: string;
  originalPath?: string;
  kind?: "image" | "document";
  mediaClass?: "image" | "document" | "tabular" | "archive" | "audio" | "video" | "binary";
  mediaType?: string;
  bytes?: number;
  status?: "ready" | "limited";
  chars?: number;
  limitation?: { code: string; message: string };
  reference?: StoreAttachmentReference;
}

export interface StoreDocumentAttachment {
  id: string;
  filename: string;
  chars?: number;
  originalPath?: string;
  /** Source file size in bytes — lets remote clients label Size without disk access. */
  sourceBytes?: number;
  kind?: import("../../tools/document/types.js").DocumentKind;
  sourceHash?: string;
  detectedMediaType?: string;
  extractionOutcome?: "complete" | "partial" | "failed" | "unavailable";
  truncated?: boolean;
  unitCount?: number;
  error?: string;
  limitation?: { code: string; message: string };
  reference?: StoreAttachmentReference;
}

export interface PendingUserInputOption {
  id: string;
  label: string;
  description?: string;
}

/** Discriminant for HITL step UI. Missing ≡ choice/text back-compat. */
export type PendingUserInputStepKind = "choice" | "text" | "treeSelect" | "fileSelect" | "form";

export interface PendingUserInputTreeNode {
  name: string;
  value?: string;
  children?: PendingUserInputTreeNode[];
}

export interface PendingUserInputFormField {
  id: string;
  kind: "choice" | "text";
  label: string;
  options?: PendingUserInputOption[];
  allowFreeform?: boolean;
  placeholder?: string;
}

export interface PendingUserInputStep {
  id: string;
  kind?: PendingUserInputStepKind;
  question: string;
  reason?: string;
  options: PendingUserInputOption[];
  allowFreeform: boolean;
  /** Choice step: the user may tick several options; the answer carries `optionIds`. */
  multiSelect?: boolean;
  placeholder?: string;
  tree?: PendingUserInputTreeNode[];
  allowFiles?: boolean;
  allowDirectories?: boolean;
  formFields?: PendingUserInputFormField[];
  /** Catalog phrases behind the runtime's own text (runtime-only, never on the wire). */
  phrases?: UserInputStepPhrases;
}

export interface PendingUserInputStepAnswer {
  stepId: string;
  /** Human-readable: the picked labels, then the typed text. */
  answer: string;
  /** Single choice. */
  optionId?: string;
  /** Multi-select choice, in option order. */
  optionIds?: string[];
  /** Text typed next to picked options (`answer` alone when nothing was picked). */
  customText?: string;
}

export interface PendingUserInputResolution {
  answers: PendingUserInputStepAnswer[];
}

export type { GenerationPhase };

/**
 * How a chat's last run ended (the turn state machine's terminal phase as the
 * clients see it): `blocked` is a harness soft-stop — the answer is kept but
 * the task is not done. Undefined while a run is in flight or before any run.
 */
export type RunOutcome = "completed" | "blocked" | "failed" | "cancelled";

/** Skills active for the current turn (matched, slash-activated, or load_skill). */
export interface ActiveSkillSnapshot {
  id: string;
  name: string;
}

/** Queued follow-up while a turn is generating (see `composer-queue.ts`). */
export interface ComposerQueueState {
  /** Stable id — clients address one item for edit / remove / steer. */
  id: string;
  text: string;
  imageAttachmentIds?: string[];
  documentAttachmentIds?: string[];
  chatMcpServers?: string[];
  commandHint?: unknown;
  goal?: boolean;
  queuedAt: number;
  /** Steer: the running agent reads this at its next turn boundary. */
  steer?: boolean;
  /** Runtime-owned Steer availability (plain text only) — clients render it. */
  steerable: boolean;
  /** The user's UserPromptSubmit hook refused the last steer of this item. */
  steerBlockedReason?: string;
  /** Sent by another conversation (`send_session_message`), not typed by the user. */
  fromSession?: SessionMessageOrigin;
  /** Outside content the starter declared (an agent run); see `ComposerQueueItem`. */
  untrustedInput?: SubmitUntrustedInput;
}

export interface AgentState {
  messages: StoreMessage[];
  attachments: StoreAttachment[];
  /**
   * The session's composer pick (`main` role): model id and the provider it
   * runs on. Session-scoped — set by `beginSession` from the chat's own record
   * (or the app default for a new chat), never inherited from the previous chat.
   */
  activeModel: string;
  activeProvider: string;
  /**
   * The session's own thinking level (an agent's `thinking`), saved with the chat.
   * Absent = the app setting. Set before a run's first send and left alone for
   * the run, so the rendered template stays the one the prefix was built on.
   */
  chatThinkingMode?: ChatThinkingMode;
  providerHealth: ProviderHealth;
  mcpConnected: number;
  mcpTotal: number;
  generating: boolean;
  /**
   * Follow-ups queued while `generating` is true, FIFO. Steered items are
   * injected into the running agent at its next turn boundary; the rest are
   * sent one at a time when the turn settles. Cleared on edit/resubmit and
   * session switches.
   */
  composerQueue?: ComposerQueueState[];
  /** Session approval mode (`permissions/approval-mode.ts`); undefined = default. */
  approvalMode?: ApprovalMode;
  /** UI-facing generation lifecycle — complements the boolean `generating` flag. */
  generationPhase: GenerationPhase;
  /** Short human-readable detail for failed/stopped states (stream error, user cancel, etc.). */
  generationNotice?: string | undefined;
  /**
   * Display-catalog phrase behind `generationNotice` — runtime-only:
   * the broadcaster renders the notice in each connection's UI language.
   */
  generationNoticePhrase?: DisplayPhrase | undefined;
  /**
   * Structured class of the failure behind a `failed` phase
   * (`normalizeProviderError`); the resume policy reads it before the notice
   * text, and the broadcaster ships it beside `generationNotice` while the phase is `failed`.
   */
  generationFailureKind?: ProviderFailureKind | undefined;
  /** Terminal outcome of the last run (`sessionActivity.outcome`; notification routing). */
  lastRunOutcome?: RunOutcome | undefined;
  /** Skills injected or explicitly loaded for the current turn. */
  activeSkills?: ActiveSkillSnapshot[] | undefined;
  pendingPermission?:
    | {
        toolCallId: string;
        toolName: string;
        reason: string;
        /** Runtime-only phrases behind `reason` / `safetyWarning` (never on the wire). */
        phrases?: import("../../contracts/presentation-types.js").PermissionPromptPhrases;
        command?: string;
        commandSegments?: string[];
        suggestedPrefixes?: string[];
        /**
         * Set when `shell-safety-policy.ts` flagged the command (destructive,
         * or credential-touching). The dialog must show it prominently and must
         * NOT offer "always allow" — see `safetyLevel`.
         */
        safetyWarning?: string;
        safetyLevel?: import("../../tools/shell/shell-safety-policy.js").ShellSafetyLevel;
        /**
         * Folder the dialog may offer as "always allow" — set only for a write
         * that left the workspace. Answering once is what makes the path
         * boundary an ASK rather than a refusal.
         */
        rememberPathPrefix?: string;
        /** The sub-agent that made the call; absent for the main agent's own calls. */
        requestedBy?: { id: string; name: string };
        /**
         * The user's own decision for this call (a settings `ask` rule, a data-flow
         * or egress ask): nothing auto-answers it, and a run with nobody to ask
         * refuses it as `needs_user_approval`. Never on the wire.
         */
        forced?: boolean;
        /**
         * The model's stated reason (`tools/tool-call-purpose.ts`) — a claim,
         * shown attributed to the agent below `reason`, never instead of it.
         */
        purpose?: string;
        /**
         * Settings allow rule offered as "always" (`label` = its scope, e.g. a
         * browser host). `resolvePermission` accepts only this exact rule.
         */
        rememberRule?: { rule: string; label: string };
        /** `modeOnly`: the approval mode alone asks, so the card offers the mode switch. `batch`: one answer covers these calls (first = `toolCallId`). */
        modeOnly?: boolean;
        batch?: { toolCallIds: string[] };
        /**
         * A dry run's question about one MCP tool: allowed means "run it for real", denied
         * "skip it". Never offers "always allow"; `argsSummary` stays off the state wire.
         */
        dryRun?: {
          hint?: import("../../tools/mcp-tool-policy.js").McpToolHint;
          argsSummary: string;
        };
        resolve: (
          allowed:
            boolean | import("../../permissions/permission-resolution.js").PermissionResolution
        ) => void;
      }
    | undefined;
  pendingUserInput?:
    | {
        id: string;
        /** Full questionnaire; UI shows steps[stepIndex]. */
        steps: PendingUserInputStep[];
        stepIndex: number;
        collected: PendingUserInputStepAnswer[];
        /** Current step mirrors (for clients that only read flat fields). */
        kind?: PendingUserInputStepKind;
        question: string;
        reason?: string;
        options: PendingUserInputOption[];
        allowFreeform: boolean;
        multiSelect?: boolean;
        placeholder?: string;
        tree?: PendingUserInputTreeNode[];
        allowFiles?: boolean;
        allowDirectories?: boolean;
        formFields?: PendingUserInputFormField[];
        resolve: (result: PendingUserInputResolution | null) => void;
      }
    | undefined;
  activeSubAgents: SubAgentInfo[];
  todos: TodoItem[];
  /**
   * Active ask/submit obligation epoch for completion gating
   * (`todo-obligation-scope.ts`). Prior-epoch todos remain in `todos` but do
   * not block Done.
   */
  activeTodoObligationEpochId: string | null;
  isPaused: boolean;
  sessionId: string;
  /**
   * Incognito chat (`agent/session/incognito-sessions.ts`): never saved, purged when it
   * ends. Fixed for the session's lifetime — set when its store is created.
   */
  incognito?: boolean;
  streamingText: string | null;
  streamingReasoning: string | null;
  promptProgress: number | undefined;
  tokensPerSecond: number | undefined;
  /** KV/prefix-cache hit ratio of the most recent provider request (0–1). */
  cacheHitRatio: number | undefined;
  /** Cumulative completion tokens generated in the current turn. Reset each turn. */
  completionTokens: number;
  /**
   * Submit-scoped token budget (warn/halt). Updated from stream_telemetry;
   * undefined until the first observation of the submit.
   */
  taskBudget?: TaskBudgetSnapshot;
  /**
   * Session usage ledger (tokens when reported; USD only if the host sent
   * a finite `usage.cost`). Undefined until the first recorded turn.
   */
  usageLedger?: import("../orchestrator/usage-ledger.js").UsageLedgerView;
  isLoading: boolean;
  currentView:
    | "chat"
    | "palette"
    | "settings"
    | "images"
    | "mcp"
    | "docsync"
    | "session"
    | "memory"
    | "skills";
  contextTokens: number;
  /** What the last served request was made of, as counted when it was assembled. */
  contextBreakdown?: import("../context-breakdown.js").ContextBreakdown | undefined;
  maxContextTokens: number;
  /** Where {@link maxContextTokens} came from; `assumed` = no server or catalog reported it. */
  contextWindowSource: ContextWindowSource;
  activeTool: string | null;
  /** Tool call currently executing (for precise live UI spinners). */
  activeToolCallId: string | null;
  /** Interleaved live steps for the active agent turn (cleared when idle). */
  liveTurnPresentation: LiveTurnPresentation | null;
  /**
   * Append-only ToolCallRecord projection for the active turn.
   * Source of truth for Running/Done/Failed spinners; cleared with the live turn.
   * Rebuilt via {@link AgentStore.reprojectToolCallRecordsFromLog} after a crash-style clear.
   */
  toolCallRecords: ToolCallRecord[];
  /**
   * Append-only lifecycle transitions for the session.
   * Survives per-turn clears of {@link toolCallRecords}; cleared only on session end.
   */
  toolCallLifecycleLog: ToolCallTransition[];
  /** Session-scoped harness counters. */
  harnessObservability: HarnessObservabilitySnapshot;
  /** Inline notice only when demotion/rollback happened this submit. */
  harnessInlineNotice: string | null;
  /** Display-catalog phrase behind `harnessInlineNotice` — runtime-only (per-connection language). */
  harnessInlineNoticePhrase?: DisplayPhrase | undefined;
  /** What the last submit is about (`presentation/submit-topic.ts`); clients theme their copy by it. */
  submitTopic?: import("../presentation/submit-topic.js").SubmitTopic | undefined;
  /** Talk mode of this conversation (`speech/talk/talk-session.ts`); absent / `null` = off. */
  talk?: import("../../speech/talk/talk-types.js").TalkState | null | undefined;
  /**
   * Monotonic counter bumped whenever the installed skill set changes (install,
   * delete, or external/agent edits detected by the skills watcher). The GUI
   * observes this to live-refresh the Skills list without polling.
   */
  skillsVersion: number;
}

export type StateListener = (state: AgentState) => void;
