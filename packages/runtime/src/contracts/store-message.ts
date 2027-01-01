import type { SubmitUntrustedInput } from "./untrusted-input.js";
import type { CompactionCheckpoint } from "./compaction-checkpoint-types.js";
import type { HarnessStopCode } from "./harness-stop-types.js";
import type { ToolOutcomePresentation } from "./tool-outcome.js";
import type {
  LiveTurnPresentation,
  MessagePresentation,
  SubAgentRunPresentation
} from "./presentation-types.js";
import type { HarnessTextBlock, NoticeArgs, NoticeKind, NoticePhraseArgs } from "./notice-types.js";
import type { MessageCitation } from "./message-citation.js";
import type { StoreDocumentAttachment } from "./attachment-types.js";
import type { InlineWidgetKind } from "./presentation-types.js";

export type StoreRole = "user" | "assistant" | "system" | "tool";

/** Who should see this store message in the chat UI (OpenCode synthetic analogue). */
export type StoreMessageAudience = "user" | "control";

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
   * that alone (AGENTS.md). On an answer: the text before its citation links
   * (`utils/authored-answer-text.ts`). Omitted when identical to `text`.
   */
  modelText?: string;
  /**
   * Sub-agent run record on the run's start notice — status, steps, activity
   * and usage, updated in place (`agent/event-bridge/event-bridge-child-added.ts`).
   */
  subAgentRun?: SubAgentRunPresentation;
  /**
   * The finished run's own chat, beside `subAgentRun`: its brief, thoughts, texts and tool rows.
   * Store-only like `untrustedInput`; clients read it with `fetchSubAgentChat`.
   */
  subAgentTranscript?: StoreMessage[];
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
  /**
   * This user message joined a run already under way (a steered queue item): the files
   * that run changes belong to the user message that started it, the last one without this mark.
   */
  continuesRun?: true;
  /** Said or answered inside a talk session that began at `startedAt` (`speech/talk/talk-stamp.ts`); clients draw one divider per session. */
  talk?: { startedAt: number };
  /**
   * A user-role message another conversation of this runtime sent
   * (`send_session_message`) — not typed by the user. `text` carries the
   * rendered envelope; this is the structured sender for clients and the hop
   * budget (`agent/session/session-messages.ts`).
   */
  fromSession?: SessionMessageOrigin;
  /** This user-role message is the runtime's: news on the pull request the chat looks after. Clients draw the items, not `text`. */
  pullRequestNews?: PullRequestNews;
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
   * Finished-turn step timeline. At most one assistant row per user turn carries it: the latest
   * one that has any, holding every step of the turn (`turn-rail-owner.ts`). Clients take it as
   * it is and never merge or dedupe rails. It survives session restore, so clients fold the same
   * steps that were shown live.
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
  /** The steps of that plan the user can leave out (`agent/presentation/plan-steps.ts`); gone with the marker. */
  planSteps?: PlanStep[];
};

/** One step of a plan awaiting approval; `id` is its item on the task list. */
export interface PlanStep {
  id: string;
  title: string;
}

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

/** What happened on a pull request, as the chat that looks after it shows it. */
export interface PullRequestNews {
  number: number;
  url: string;
  items: Array<
    | { kind: "check_failed"; name: string; url?: string }
    | {
        kind: "commented";
        author: string;
        /** The start of the comment. */
        text: string;
        url?: string;
        path?: string;
        line?: number;
      }
  >;
}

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

/** A transcript action a row offers while the chat is idle. */
export type MessageActionKind = "regenerate" | "edit" | "fork" | "rewind" | "undoRewind";
