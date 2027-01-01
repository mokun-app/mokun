/**
 * Shared composer view types — kept out of `Composer.tsx` so the extracted
 * modules (bar, strip, dock, draft hook) do not import their own parent.
 */

import type { ReactNode } from "react";
import type { RecallSource } from "./use-message-recall.js";
import type { ComposerProjectTagProps } from "./ComposerProjectTag.js";
import type { AttachmentDraft } from "../../application/attachment-store.js";
import type {
  ComposerQueueActions,
  ComposerQueueItemView
} from "../../application/composer-queue.js";
import type { ApprovalMode, ApprovalModeResult } from "../../domain/approval-mode.js";
import type { AgentView } from "../../domain/agents.js";
import type { ClientCapabilities } from "../../domain/capabilities.js";
import type {
  ComposerCommandPage,
  ComposerCommandView,
  ComposerSurface
} from "../../domain/composer-commands.js";
import type { SessionPinsPatch, ToolDiagnosticsView } from "../../domain/composer-tool-surface.js";
import type { FolderTranscriptionPort } from "../../domain/folder-transcription.js";
import type { TodoItemView } from "../../domain/todo.js";
import type { SubmitTopic } from "../../domain/submit-topic.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { ComposerPrompts } from "../interactions/ComposerPromptCards.js";
import type { ProviderModelOption } from "../providers/model-catalog.js";
import type { ChatAttachmentActions } from "./Attachments.js";
import type { ContextBreakdown } from "../../domain/context-breakdown.js";
import type { ContextUsageLevel } from "./ContextMeter.js";
import type { ProviderRemedy } from "../../domain/failure-notice.js";
import type { FileMentionSearch } from "./use-file-mention.js";

/** A sent message the composer is rewriting. */
export interface ComposerEditing {
  messageId: string;
  onCancel: () => void;
}

export interface ComposerSendResult {
  ok: boolean;
  queued: boolean;
  reason?: string;
  /** A refusal the composer fixes by opening Providers or the model picker, keeping the draft. */
  remedy?: ProviderRemedy;
}

export interface SkillCatalogEntry {
  id: string;
  name: string;
  description: string;
}

export type McpServerEntry = { name: string; enabled: boolean };

export type ComposerCapabilities = Pick<ClientCapabilities, "dictation">;

export interface ComposerProps {
  /** The open chat's transcript: ArrowUp in the empty field brings sent messages back. */
  recall?: RecallSource | undefined;
  mode: ThemeMode;
  /** Pending permission / ask-user bodies; the dock hosts them above the card. */
  prompts?: ComposerPrompts;
  /** Transport ready. False disables input with a connecting hint. */
  ready: boolean;
  /** The runtime was put to sleep: the chat column says so, the composer only waits. */
  asleep?: boolean;
  generating: boolean;
  /** The chat's todo plan; the dock shows it as its lowest section. */
  todos?: ReadonlyArray<TodoItemView> | undefined;
  /** The plan item the live rail shows as a group header; the dock line then names the next item. */
  railPlanItemId?: string | null | undefined;
  /** Runtime `composerQueue` (FIFO); empty hides the list. */
  queue?: ReadonlyArray<ComposerQueueItemView>;
  onSend: (
    text: string,
    options?: {
      commandHint?: ComposerCommandView;
      chatMcpServers?: string[];
    }
  ) => Promise<ComposerSendResult>;
  onCancel: () => Promise<void>;
  /** Steer / edit / remove for queued follow-ups; absent hides the list. */
  queueActions?: ComposerQueueActions | undefined;
  /** Session approval mode (runtime `approvalMode`); the menu needs `onSetApprovalMode`. */
  approvalMode?: ApprovalMode | undefined;
  onSetApprovalMode?: ((mode: ApprovalMode) => Promise<ApprovalModeResult>) | undefined;
  /** Slash-command palette source; empty hides the palette. */
  commands?: ComposerCommandView[];
  /** Agents an `@` at the start of the draft completes; empty = no `@` palette. */
  agents?: ReadonlyArray<AgentView>;
  /** Link card of the last `@agent` start, above the composer (ephemeral). */
  agentCard?: ReactNode;
  /** Runtime file search for `#file` references; absent disables the popup. */
  onSearchFiles?: FileMentionSearch | undefined;
  surface?: ComposerSurface;
  /** A sent message the draft rewrites: the strip shows its chip and Esc cancels. */
  editing?: ComposerEditing | null;
  /** External draft fill (empty-state suggestion cards). Applied on nonce bump. */
  seedDraft?: { text: string; nonce: number } | null;
  /** The empty field's hint; absent: the composer's own rotating line. */
  placeholder?: string | undefined;
  /** The focused chat: each chat keeps its own unsent draft. */
  sessionId?: string | null;
  /** Opens the model picker whenever this changes (the "Choose another model" fix of a notice). */
  modelPickerRequest?: number;
  activeModel?: string | null;
  activeProvider?: string | null | undefined;
  availableModels?: ReadonlyArray<string>;
  modelOptions?: ReadonlyArray<ProviderModelOption>;
  onSelectModel?: ((model: string, provider?: string) => void) | undefined;
  onAttach?: (() => void) | undefined;
  /** Files pasted from the clipboard (screenshots, copied files). */
  onPasteFiles?: ((files: File[]) => void) | undefined;
  /** A draft attachment is still uploading — sending waits instead of dropping it. */
  attachmentsPending?: boolean;
  /** Admitted attachments; any makes an empty-text (attachment-only) send valid. */
  attachmentsReady?: number;
  /** Opens the changes the waiting comments are on. */
  onShowChanges?: (() => void) | undefined;
  /** Send is off for a reason the page already shows; the button stays disabled and nothing repeats it. */
  sendBlocked?: boolean;
  sessionChatMcpServers?: ReadonlyArray<string>;
  /** Persists the session MCP pins (Swift MCP picker). */
  onPatchPins?: ((patch: SessionPinsPatch) => void) | undefined;
  onLoadSkills?: (() => Promise<SkillCatalogEntry[]>) | undefined;
  onLoadMcpServers?: (() => Promise<McpServerEntry[]>) | undefined;
  onPickWorkingFolder?: (() => Promise<boolean>) | undefined;
  onClearWorkingFolder?: (() => Promise<boolean>) | undefined;
  onShowWorkingFolder?: (() => void) | undefined;
  /** The project of the open chat (Chat tab, a chat project): the strip's first chip. */
  projectTag?: ComposerProjectTagProps | null | undefined;
  /** Whose working folder the chat has: its own, or its project's. */
  workingFolderOrigin?: "chat" | "project" | undefined;
  /** Opens the project's settings (a project's working folder is edited there). */
  onOpenProjectSettings?: (() => void) | undefined;
  workingFolder?: string | null;
  /** Runtime `folderIndexProgress` scalar for the folder chip (rendered as-is). */
  folderIndexProgress?: unknown;
  onSetFolderIndexPaused?: ((paused: boolean) => void) | undefined;
  onOpenFolderFile?: ((absolutePath: string) => void) | undefined;
  folderTranscription?: FolderTranscriptionPort | undefined;
  thinkingVariants?: ReadonlyArray<{ id: string; label: string }>;
  thinkingMode?: string | null;
  onSelectThinkingMode?: ((mode: string) => void) | undefined;
  /** Swift `showTokenCounts` — when false, hide the context meter. */
  showTokenCounts?: boolean;
  contextTokens?: number | null;
  maxContextTokens?: number | null;
  /** Runtime `contextWindowSource === "assumed"`: the window size is a guess. */
  contextWindowAssumed?: boolean;
  /** Runtime `contextUsageLevel`: tints the context ring. */
  contextUsageLevel?: ContextUsageLevel;
  /** Live `usageLedger` scalar: the context popover's session tokens and cost. */
  usageLedger?: unknown;
  /** Runtime `contextBreakdown`, decoded; null before the chat's first request. */
  contextBreakdown?: ContextBreakdown | null;
  /** Runtime `cacheHitRatio` (0..1): the popover's "From cache" row. */
  cacheHitRatio?: number | null;
  /** Runtime `providerHealth`: `down` shows a notice in the dock. */
  providerHealth?: string | null | undefined;
  /** Opens Providers from the model popover footer (Swift Manage models…). */
  onOpenProviders?: (() => void) | undefined;
  /** Opens a page of the project: from a picker's footer, or for a command like `/hooks`. */
  onOpenPage?: ((page: ComposerCommandPage) => void) | undefined;
  /** MCP picker diagnostics. */
  toolDiagnostics?: ToolDiagnosticsView;
  /** Names of the skills working in the live turn (Swift `ComposerSkillsChip`). */
  activeSkillNames?: readonly string[];
  /** What the last submit is about (runtime `submitTopic`) — themes the placeholder. */
  submitTopic?: SubmitTopic | null;
  /** Platform capability plane (dictation). */
  capabilities?: ComposerCapabilities;
  /** Stands on the card's top-trailing edge in its own strip (desk pet). */
  perch?: ReactNode;
  /** Row at the top of the composer column, same width (code-mode git strip). */
  topStrip?: ReactNode;
  /** Outcome note from a composer-column control (e.g. a refused git action). */
  notice?: string | null;
  onDismissNotice?: (() => void) | undefined;
  /** In the mode slot of the bar (the design chat's design-system chip). */
  modeSlot?: ReactNode;
  /** Above the field while it is empty (the design chat's jobs on the shown page). */
  suggestions?: ReactNode;
  /** Draft attachments, shown as chips of the context strip. */
  attachments?: AttachmentDraft[];
  attachmentActions?: Pick<ChatAttachmentActions, "retry" | "remove">;
}

/** What the host wires into the composer past the chat view's own props. */
export type ComposerExtras = Pick<
  ComposerProps,
  | "capabilities"
  | "onOpenPage"
  | "onSearchFiles"
  | "onShowChanges"
  | "asleep"
  | "prompts"
  | "modeSlot"
  | "suggestions"
  | "onShowWorkingFolder"
  | "projectTag"
  | "workingFolderOrigin"
  | "onOpenProjectSettings"
  | "agents"
  | "agentCard"
>;
