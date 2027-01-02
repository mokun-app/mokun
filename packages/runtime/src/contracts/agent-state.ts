/**
 * The state of one conversation as the store holds it and clients receive it.
 * Types only: every layer may read the shape, the behavior is `agent/store/`.
 */
import type { ApprovalMode } from "./permission-types.js";
import type { SubmitUntrustedInput } from "./untrusted-input.js";
import type { ChatThinkingMode } from "./model-run-types.js";
import type { GenerationPhase } from "./generation-phase.js";
import type { TodoItem } from "./todo-types.js";
import type { DisplayPhrase } from "./presentation-types.js";
import type { UserInputStepPhrases } from "./user-input-request.js";
import type { ProviderFailureKind } from "./provider-failure.js";
import type { ContextWindowSource } from "./model-run-types.js";
import type { LiveTurnPresentation } from "./presentation-types.js";
import type { ToolCallRecord, ToolCallTransition } from "./tool-call-record.js";
import type { HarnessObservabilitySnapshot } from "./harness-observability.js";
import type { TaskBudgetSnapshot } from "./task-budget.js";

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
} from "./notice-types.js";
import type { MessageCitation } from "./message-citation.js";
import type {
  StoreAttachment,
  StoreAttachmentReference,
  StoreDocumentAttachment
} from "./attachment-types.js";
import type { InlineWidgetKind } from "./presentation-types.js";
import { type SessionMessageOrigin, type StoreMessage } from "./store-message.js";

export type { MessageCitation };

export type { InlineWidgetKind };

/** A pending (attached, not yet sent) attachment — all kinds, all clients. */
export type { StoreAttachment, StoreAttachmentReference, StoreDocumentAttachment };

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
  /** The user is changing its text: the queue waits here instead of sending it. */
  editing?: true;
  /** The user's UserPromptSubmit hook refused the last steer of this item. */
  steerBlockedReason?: string;
  /** Sent by another conversation (`send_session_message`), not typed by the user. */
  fromSession?: SessionMessageOrigin;
  /** Outside content the starter declared (an agent run); see `ComposerQueueItem`. */
  untrustedInput?: SubmitUntrustedInput;
}

/** News on a pull request only the user can go on from. `id` tells two of the same kind apart. */
export interface PullRequestWaits {
  id: string;
  number: number;
  news: "ready" | "conflict" | "stuck";
  /** The checks that failed again after a fix. */
  checks?: string;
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
  /** What this chat's pull request waits for the user with, until its next run; lives in memory only. */
  pullRequestWaits?: PullRequestWaits | undefined;
  /** Skills injected or explicitly loaded for the current turn. */
  activeSkills?: ActiveSkillSnapshot[] | undefined;
  pendingPermission?:
    | {
        toolCallId: string;
        toolName: string;
        reason: string;
        /** Runtime-only phrases behind `reason` / `safetyWarning` (never on the wire). */
        phrases?: import("./permission-presentation.js").PermissionPromptPhrases;
        command?: string;
        commandSegments?: string[];
        suggestedPrefixes?: string[];
        /** Programs the dialog may allow every command of; the card's `program` choice carries them. */
        programPrefixes?: string[];
        /** No command rule can cover the line, so the card says why it offers no "always". */
        asksEachTime?: true;
        /** A yes runs the command outside the sandbox; the card's title says so. */
        leavesSandbox?: true;
        /** The chat belongs to no project: "in this project" reads as the general chats. */
        generalChats?: true;
        /**
         * Set when `shell-safety-policy.ts` flagged the command (destructive,
         * or credential-touching). The dialog must show it prominently and must
         * NOT offer "always allow" — see `safetyLevel`.
         */
        safetyWarning?: string;
        safetyLevel?: import("./permission-types.js").ShellSafetyLevel;
        /**
         * Folder the dialog may offer as "always allow" — set only for a call
         * that left the workspace. Answering once is what makes the path
         * boundary an ASK rather than a refusal.
         */
        rememberPathPrefix?: string;
        /** The call only reads there; the card says so instead of naming a write. */
        readsOutside?: true;
        /** The sub-agent that made the call; absent for the main agent's own calls. */
        requestedBy?: { id: string; name: string };
        /**
         * The user's own decision for this call (a settings `ask` rule, a data-flow
         * or egress ask): nothing auto-answers it, and a run with nobody to ask
         * refuses it as `needs_user_approval`. Never on the wire.
         */
        forced?: boolean;
        /**
         * The model's stated reason (`tools/definitions/tool-call-purpose.ts`) — a claim,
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
        /** Unified diff of what the call would change; wired as `presentation.diff`, never stored. */
        diff?: string;
        /**
         * A dry run's question about one MCP tool: allowed means "run it for real", denied
         * "skip it". Never offers "always allow"; `argsSummary` stays off the state wire.
         */
        dryRun?: {
          hint?: import("./permission-types.js").McpToolHint;
          argsSummary: string;
        };
        resolve: (allowed: boolean | import("./permission-types.js").PermissionResolution) => void;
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
   * Incognito chat (`sessions/incognito-sessions.ts`): never saved, purged when it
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
  usageLedger?: import("./usage-ledger.js").UsageLedgerView;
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
  contextBreakdown?: import("./context-breakdown.js").ContextBreakdown | undefined;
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
  submitTopic?: SubmitTopic | undefined;
  /** Talk mode of this conversation (`speech/talk/talk-session.ts`); absent / `null` = off. */
  talk?: import("./talk-state.js").TalkState | null | undefined;
  /**
   * Monotonic counter bumped whenever the installed skill set changes (install,
   * delete, or external/agent edits detected by the skills watcher). The GUI
   * observes this to live-refresh the Skills list without polling.
   */
  skillsVersion: number;
}

export type StateListener = (state: AgentState) => void;

/** What the last submit is about; clients pick their phrase pool by it (`agent/presentation/submit-topic.ts`). */
export type SubmitTopic = "bug" | "research" | "data" | "plan" | "explain";
