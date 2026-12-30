/** The state frame clients receive: one field per thing they render (`statePatch` diffs it). */

import type { ApprovalMode } from "../permissions/approval-mode.js";
import type { ComposerQueueState, AgentState } from "../contracts/agent-state.js";
import type { ShownGenerationPhase } from "../contracts/generation-phase.js";
import type { SubmitTopic } from "../agent/presentation/submit-topic.js";
import type { TalkState } from "../speech/talk/talk-types.js";
import type { DesignSystemImportProgress } from "../design/design-system-import-progress.js";
import type { FolderIndexProgress } from "../project-knowledge/project-knowledge-progress-types.js";
import type { AgentController } from "../agent/controller/agent-controller.js";
import type { resolveChatThinkingCapabilities } from "../models/chat-thinking-capabilities.js";
import type { CatalogSnapshotFields } from "./catalog-snapshot-fields.js";
import type { ContextUsageLevel } from "../agent/context-budget-advisor.js";
import type { ProviderFailureKind } from "../provider/provider-error-copy.js";
import type { SessionActivity } from "../agent/session/session-activity.js";
import type { CompanionMood } from "../agent/presentation/companion-mood.js";
import type { GitStripSnapshot } from "./workspace-git-strip.js";
import type { BrowserPaneState } from "../tools/browser-pane/browser-pane-types.js";
import type { ConversationOutline } from "../agent/presentation/conversation-outline.js";
import type { AgentsStatusWire } from "../agent/agent-runs/agents-wire.js";
import type { BackgroundTaskWire } from "./background-tasks-wire.js";
import type { PermissionWirePresentation } from "../contracts/permission-presentation.js";

export interface StateSnapshot extends CatalogSnapshotFields {
  /** Stable per-process id; changes only when the runtime restarts. */
  runtimeInstanceId: string;
  /**
   * The display language this frame's text is in — the catalog key the
   * connection's UI language resolved to (`contracts/ui-locale.json`).
   */
  uiLocale: string;
  /** Light-projected by the Turn-Fidelity Plane when present; full otherwise.
   *  Further windowed by {@link applyTranscriptViewport} on the wire. */
  messages: unknown[];
  /**
   * True when the store has messages older than the wire viewport. Clients
   * call `fetchOlderMessages` to prepend history.
   */
  transcriptOlderAvailable: boolean;
  attachments: unknown[];
  activeModel: string;
  /** Provider the session's `activeModel` runs on (the chat's composer pick). */
  activeProvider: string;
  /** The chat's own thinking level (an agent run's); null = the composer shows the app setting. */
  chatThinkingMode: string | null;
  /** The level the active model really runs at: the chat's or app setting, clamped to the model's levels (its default when unoffered). */
  chatThinkingEffective: string;
  providerHealth: string;
  mcpConnected: number;
  mcpTotal: number;
  generating: boolean;
  generationPhase: ShownGenerationPhase;
  generationNotice: string | undefined;
  /**
   * Class of the failure behind a `failed` phase (`provider-errors.ts`); absent otherwise. Clients
   * pick icon and tone from it and read the notice text only as display copy in the UI language.
   */
  generationFailureKind: ProviderFailureKind | undefined;
  /** Desk-pet mood (`agent/presentation/companion-mood.ts`); clients only animate it. */
  companionMood: CompanionMood;
  /** FIFO follow-ups; `steer` items are injected at the agent's next turn boundary. */
  composerQueue: ComposerQueueState[];
  /** What the last submit is about (`agent/presentation/submit-topic.ts`); clients theme their copy by it. */
  submitTopic: SubmitTopic | null;
  /** Talk mode of this conversation; `null` = off. */
  talk: TalkState | null;
  /** ask | accept-edits | full-auto | plan — how much this chat asks before acting. */
  approvalMode: ApprovalMode;
  canResumeGeneration: boolean;
  resumeUnavailableReason: string | undefined;
  activeSkills: Array<{ id: string; name: string }> | undefined;
  activeSubAgents: unknown[];
  /** `WireTodo[]` (`agent/presentation/todo-obligation-scope.ts`): each item carries `current` — whether it belongs to the active submit. */
  todos: unknown[];
  activeTodoObligationEpochId: string | null;
  isPaused: boolean;
  sessionId: string;
  /** Incognito chat: nothing of it is kept. Changes only with `sessionId`. */
  incognito: boolean;
  streamingText: string | null;
  streamingReasoning: string | null;
  liveTurnPresentation: unknown;
  toolCallRecords: unknown[];
  harnessObservability: unknown;
  harnessInlineNotice: string | null;
  promptProgress: number | undefined;
  tokensPerSecond: number | undefined;
  cacheHitRatio: number | undefined;
  completionTokens: number;
  taskBudget?: AgentState["taskBudget"];
  usageLedger?: AgentState["usageLedger"];
  isLoading: boolean;
  currentView: string;
  contextTokens: number;
  maxContextTokens: number;
  contextWindowSource: AgentState["contextWindowSource"];
  /** How full the window is, on the one user-facing scale; clients render it, never re-derive it. */
  contextUsageLevel: ContextUsageLevel;
  /** The served request by part, scaled to {@link contextTokens}; null before the first request. Clients render it, never re-derive it. */
  contextBreakdown: import("../agent/context-breakdown.js").ContextBreakdown | null;
  activeTool: string | null;
  activeToolCallId: string | null;
  skillsVersion: number;
  availableModels: string[];
  workspaceSummary: string;
  workspaceRoot: string;
  /** Folder a code chat works in instead of {@link workspaceRoot} (its git worktree); null when it is the project folder. */
  workingCopyRoot: string | null;
  /** Settled disk-change revision of the workspace; bumps once per burst. */
  workspaceFilesRevision: number;
  /** Folder index progress (stages, counts, measured ETA, reason, errors); null before the first pass. */
  folderIndexProgress: FolderIndexProgress | null;
  /** The design-system import in flight (phase, step of steps); null while none runs. */
  designSystemImportProgress: DesignSystemImportProgress | null;
  /** Chat-mode working folder for this session; null when unset. */
  workingFolder: string | null;
  /** Live session composer MCP pins — not AppSettings. */
  sessionChatMcpServers: string[];
  /** Whether the persistent-memory feature is active for this workspace (off in the generic chat space). */
  memoryEnabled: boolean;
  pendingPermission:
    | {
        toolCallId: string;
        toolName: string;
        reason: string;
        command?: string;
        commandSegments?: string[];
        suggestedPrefixes?: string[];
        safetyWarning?: string;
        safetyLevel?: string;
        rememberPathPrefix?: string;
        /** Sub-agent that made the call (`{ id, name }`); absent for the main agent. */
        requestedBy?: { id: string; name: string };
        /** The agent's stated reason for the call; `reason` stays the runtime's own description. */
        purpose?: string;
        /** Settings allow rule the dialog may offer as "always"; `label` names its scope. */
        rememberRule?: { rule: string; label: string };
        /** Present when one answer covers several calls; the first is `toolCallId`, which resolves them all. */
        toolCallIds?: string[];
        /** A dry run's question about one MCP tool: allow = run it for real, deny = skip it. */
        dryRun?: { hint?: "reads" | "destructive" };
        /** Title, tool label, command preview and "always" scopes, in the connection's language. */
        presentation: PermissionWirePresentation;
      }
    | undefined;
  pendingUserInput:
    | {
        id: string;
        kind?: string;
        question: string;
        reason?: string;
        options: Array<{ id: string; label: string; description?: string }>;
        allowFreeform: boolean;
        multiSelect?: boolean;
        placeholder?: string;
        tree?: Array<{
          name: string;
          value?: string;
          children?: unknown[];
        }>;
        allowFiles?: boolean;
        allowDirectories?: boolean;
        formFields?: Array<{
          id: string;
          kind: string;
          label: string;
          options?: Array<{ id: string; label: string; description?: string }>;
          allowFreeform?: boolean;
          placeholder?: string;
        }>;
        stepIndex?: number;
        stepCount?: number;
        /** The visible step's earlier answer, when the person went back to it (shown as chosen). */
        answered?: { answer: string; optionId?: string; optionIds?: string[]; customText?: string };
      }
    | undefined;
  toolDiagnostics: ReturnType<AgentController["getToolDiagnostics"]>;
  chatThinkingCapabilities: ReturnType<typeof resolveChatThinkingCapabilities>;
  /** Every live conversation of this runtime, by session id (sidebar status). */
  sessionActivity: Record<string, SessionActivity>;
  /** Chats whose run completed while not shown and that were not opened since (sidebar done dot). */
  unseenCompletions: readonly string[];
  /** Repo / branch / uncommitted lines / PR + CI of the focused code session; null without git. */
  gitStrip: GitStripSnapshot | null;
  /** The focused conversation's browser pane (null while no page is open). */
  browserPane: BrowserPaneState | null;
  /** Chapters / requests the client floats as a table of contents (null below 3 entries). */
  conversationOutline: ConversationOutline | null;
  /** Agent runs waiting on the user, next scheduled runs and whether the runtime must stay alive (null: not wired). */
  agentsStatus: AgentsStatusWire | null;
  /** The model's background commands, without command lines; only a companion server sets it (the Mac polls its own list). */
  backgroundTasks?: BackgroundTaskWire[];
}
