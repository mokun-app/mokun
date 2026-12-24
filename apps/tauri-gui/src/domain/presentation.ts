/**
 * Chat message contract for the timeline.
 *
 * Authority: runtime `contracts/presentation-types.ts` (`MessagePresentation`,
 * `TurnStepSnapshot`, `LiveTurnPresentation`, `PresentationIcon`) and
 * `agent/store/agent-store-types.ts` (`StoreMessage`). The runtime resolves labels
 * and icon IDs once (`formatToolLabel`, `resolveToolPresentationIcon`); this
 * client renders those scalars and never re-derives them. The readers are
 * local mirrors for the web bundle, split by view: `presentation-vocabulary`
 * (closed id sets), `-step`, `-turn` (steps + files changed), `-mcp-app` and
 * `-widget`; this module owns the message row and re-exports the rest.
 *
 * Validation posture: a malformed *message* is dropped (one bad row never
 * blanks the timeline); a malformed *optional* presentation is omitted and the
 * row degrades to text; an unknown icon id falls back to `"tool"` (icons are
 * additive wire novelty, not corruption).
 */

import { readAttachmentReference, type AttachmentReferenceView } from "./attachment-reference.js";
import { readSubAgentRun, type SubAgentRunView } from "./sub-agents.js";
import { readFavicon } from "./browser-favicon.js";
import {
  readCompactionCheckpoint,
  type CompactionCheckpointView
} from "./compaction-checkpoint.js";
import { isRecord } from "./is-record.js";
import { readEmailDraft, type EmailDraftView } from "./email-draft.js";
import { readFollowUps, type FollowUpsView } from "./follow-ups.js";
import { readPlaces, type PlacesView } from "./places.js";
import {
  readChapter,
  readSideTask,
  type ChapterView,
  type SideTaskView
} from "./conversation-outline.js";
import { readInlineWidget, type InlineWidgetView } from "./presentation-widget.js";
import { readStepDetail, type StepDetailView } from "./presentation-detail.js";
import { readTurnPresentation, type TurnPresentationView } from "./presentation-turn.js";
import { readOpenWorkCard, type OpenWorkCardView } from "./open-work-card.js";
import { readSessionSender, type SessionSender } from "./session-sender.js";
import { readTalkStamp, type TalkStamp } from "./talk-session-divider.js";
import {
  coerceIcon,
  isKind,
  isPhase,
  optionalString,
  type PresentationIcon,
  type PresentationKind,
  type PresentationPhase
} from "./presentation-vocabulary.js";

export {
  PRESENTATION_ICONS,
  PRESENTATION_KINDS,
  PRESENTATION_PHASES,
  type PresentationIcon,
  type PresentationKind,
  type PresentationPhase
} from "./presentation-vocabulary.js";
export type {
  StepDetailCheckView,
  StepDetailFactView,
  StepDetailListView,
  StepDetailOutputView,
  StepDetailRecordView,
  StepDetailView
} from "./presentation-detail.js";
export { readMcpAppBinding, type McpAppBindingView } from "./presentation-mcp-app.js";
export { readTurnStep, type ChatStepView, type TurnTodoView } from "./presentation-step.js";
export {
  readTurnPresentation,
  type TurnFilesChangedFileView,
  type TurnFilesChangedView,
  type TurnGroupChipView,
  type TurnGroupRunView,
  type TurnGroupView,
  type TurnRunRoundView,
  type TurnPresentationView
} from "./presentation-turn.js";
export {
  INLINE_WIDGET_KINDS,
  type InlineWidgetChoiceView,
  type InlineWidgetColumn,
  type InlineWidgetItem,
  type InlineWidgetKind,
  type InlineWidgetMetric,
  type InlineWidgetTone,
  type InlineWidgetView
} from "./presentation-widget.js";

export const MESSAGE_ROLES = ["user", "assistant", "system", "tool"] as const;

export type MessageRole = (typeof MESSAGE_ROLES)[number];

export interface MessagePresentationView {
  kind: PresentationKind;
  phase: PresentationPhase;
  title: string;
  summary: string;
  subtitle?: string;
  icon: PresentationIcon;
  command?: string;
  argsPreview?: string;
  /** Workspace path for read/write tools (drives previews + open-in-editor). */
  targetPath?: string;
  /** The short result phrase of a finished step ("8 results"), localized on the wire. */
  outcome?: string;
  /** The program a shell step runs (`npm`, `pytest`), also while it runs. */
  program?: string;
  /** `spawn_subagent` / `subagent_task` rows: the agent the call started or addressed. */
  subAgentId?: string;
  /** Capped unified diff for expand-in-UI (human only). */
  diff?: string;
  /** Unified-diff line adds (green +N). */
  additions?: number;
  /** Unified-diff line deletes (red −N). */
  deletions?: number;
  /** Expand-only action lines from dual-channel tool results (`path:` etc.). */
  actions?: string[];
  /** Expand body of the tool step: facts, output, failure, pictures (absent: no chevron). */
  detail?: StepDetailView;
  /** Files the runtime attests this tool wrote (chat store or a granted folder). */
  writtenFiles?: string[];
  /** Web/search query (research preview header). */
  query?: string;
  /** `mark_chapter` row: drawn as a chapter divider (`conversation-outline.ts`). */
  chapter?: ChapterView;
  /** `suggest_side_task` row: drawn as a side-task chip. */
  sideTask?: SideTaskView;
  /** `draft_email` row: drawn as an editable email card (`email-draft.ts`). */
  emailDraft?: EmailDraftView;
  /** `suggest_followups` row: chips under the newest turn (`follow-ups.ts`). */
  followUps?: FollowUpsView;
  /** `show_places` row: a numbered place card with map buttons (`places.ts`). */
  places?: PlacesView;
}

/** Bounded tool outcome metadata (status + fidelity notes). */
export interface ToolOutcomeView {
  status?: string;
  fidelity?: {
    dropped: Array<{ what: string; why: string }>;
  };
}

export interface ChatCitation {
  url: string;
  title?: string;
  snippet?: string;
  /** The site's icon (`readFavicon`) — the runtime sets it only on a page it loaded. */
  favicon?: string;
}

/**
 * User-message document chip (runtime `StoreDocumentAttachment`,
 * `agent/store/agent-store-types.ts`). Only the display scalars the chip needs;
 * extracted text never rides the store message.
 */
export interface ChatDocumentAttachment {
  id: string;
  filename: string;
  chars?: number;
  originalPath?: string;
  sourceBytes?: number;
  /** A picked reference (browser element) — rendered as a reference chip. */
  reference?: AttachmentReferenceView;
}

export type MessageRuntimeAction = "regenerate" | "edit" | "fork" | "rewind";

const MESSAGE_RUNTIME_ACTIONS: readonly string[] = ["regenerate", "edit", "fork", "rewind"];

export interface ChatMessage {
  id: string;
  order: number;
  role: MessageRole;
  text: string;
  reasoning?: string;
  createdAt: number;
  /** `"control"` rows are harness-only and must not render in the timeline. */
  audience: "user" | "control";
  toolName?: string;
  toolCallId?: string;
  isError?: boolean;
  /** Checkpoint run started by this user message (enables per-message rewind). */
  checkpointRunId?: string;
  /** What the runtime offers on this row while idle (`agent/presentation/message-actions.ts`). */
  actions?: MessageRuntimeAction[];
  presentation?: MessagePresentationView;
  turnPresentation?: TurnPresentationView;
  citations?: ChatCitation[];
  /** Harness-rendered structured UI (tables/cards/checklists) from safe data. */
  inlineWidget?: InlineWidgetView;
  /** Bounded tool outcome metadata (status/fidelity) for the tool row. */
  toolOutcome?: ToolOutcomeView;
  /** Documents attached to a user message (chips above the bubble). */
  documentAttachments?: ChatDocumentAttachment[];
  /** Durable runtime paths of images attached to a user message. */
  attachmentPaths?: string[];
  reasoningDeferred?: boolean;
  textDeferred?: boolean;
  /** Sub-agent run record on a run's start notice (`domain/sub-agents.ts`). */
  subAgentRun?: SubAgentRunView;
  /** Compaction checkpoint on a `context_compacted` row (`domain/compaction-checkpoint.ts`). */
  compaction?: CompactionCheckpointView;
  /** The talk session this row was spoken in (`domain/talk-session-divider.ts`). */
  talk?: TalkStamp;
  /** The chat that sent this user-role message, with the message minus its model-facing envelope. */
  fromSession?: SessionSender;
  /** What the answer still leaves open, already taken out of `text` (`domain/open-work-card.ts`). */
  openWorkCard?: OpenWorkCardView;
  /** Plan-mode answer awaiting the card's approve / request-changes decision. */
  planApproval?: true;
  /** Answer cards (e-mail draft, places, side task) drawn inside this assistant row (`timeline-outline.ts`). */
  attachedCards?: ChatMessage[];
  [key: string]: unknown;
}

function readCitation(value: unknown): ChatCitation | null {
  if (!isRecord(value)) return null;
  if (typeof value.url !== "string" || value.url.length === 0) return null;
  return {
    url: value.url,
    ...(typeof value.title === "string" ? { title: value.title } : {}),
    ...(typeof value.snippet === "string" ? { snippet: value.snippet } : {}),
    ...(readFavicon(value.favicon) ? { favicon: readFavicon(value.favicon)! } : {})
  };
}

/** Tolerant reader: rows without an id or filename are dropped, not fatal. */
export function readDocumentAttachments(value: unknown): ChatDocumentAttachment[] {
  if (!Array.isArray(value)) return [];
  const out: ChatDocumentAttachment[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    if (typeof entry.id !== "string" || entry.id.length === 0) continue;
    if (typeof entry.filename !== "string" || entry.filename.trim().length === 0) continue;
    const doc: ChatDocumentAttachment = { id: entry.id, filename: entry.filename };
    if (typeof entry.chars === "number" && Number.isFinite(entry.chars)) doc.chars = entry.chars;
    const originalPath = optionalString(entry.originalPath);
    if (originalPath !== undefined) doc.originalPath = originalPath;
    if (typeof entry.sourceBytes === "number" && Number.isFinite(entry.sourceBytes)) {
      doc.sourceBytes = entry.sourceBytes;
    }
    const reference = readAttachmentReference(entry.reference);
    if (reference) doc.reference = reference;
    out.push(doc);
  }
  return out;
}

function readMessagePresentation(value: unknown): MessagePresentationView | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return undefined;
  if (!isKind(value.kind) || !isPhase(value.phase)) return undefined;
  if (typeof value.title !== "string" || typeof value.summary !== "string") return undefined;
  const presentation: MessagePresentationView = {
    kind: value.kind,
    phase: value.phase,
    title: value.title,
    summary: value.summary,
    icon: coerceIcon(value.icon)
  };
  const subtitle = optionalString(value.subtitle);
  if (subtitle !== undefined) presentation.subtitle = subtitle;
  const command = optionalString(value.command);
  if (command !== undefined) presentation.command = command;
  const argsPreview = optionalString(value.argsPreview);
  if (argsPreview !== undefined) presentation.argsPreview = argsPreview;
  const query = optionalString(value.query);
  if (query !== undefined) presentation.query = query;
  const targetPath = optionalString(value.targetPath);
  if (targetPath !== undefined) presentation.targetPath = targetPath;
  const outcome = optionalString(value.outcome);
  if (outcome !== undefined) presentation.outcome = outcome;
  const program = optionalString(value.program);
  if (program !== undefined) presentation.program = program;
  const subAgentId = optionalString(value.subAgentId);
  if (subAgentId !== undefined) presentation.subAgentId = subAgentId;
  const diff = optionalString(value.diff);
  if (diff !== undefined) presentation.diff = diff;
  if (typeof value.additions === "number") presentation.additions = value.additions;
  if (typeof value.deletions === "number") presentation.deletions = value.deletions;
  if (Array.isArray(value.actions)) {
    const actions = value.actions.filter((action): action is string => typeof action === "string");
    if (actions.length > 0) presentation.actions = actions;
  }
  if (Array.isArray(value.writtenFiles)) {
    const written = value.writtenFiles.filter(
      (path): path is string => typeof path === "string" && path.trim().length > 0
    );
    if (written.length > 0) presentation.writtenFiles = written;
  }
  const detail = readStepDetail(value.detail);
  if (detail) presentation.detail = detail;
  const chapter = readChapter(value.chapter);
  if (chapter) presentation.chapter = chapter;
  const sideTask = readSideTask(value.sideTask);
  if (sideTask) presentation.sideTask = sideTask;
  const emailDraft = readEmailDraft(value.emailDraft);
  if (emailDraft) presentation.emailDraft = emailDraft;
  const followUps = readFollowUps(value.followUps);
  if (followUps) presentation.followUps = followUps;
  const places = readPlaces(value.places);
  if (places) presentation.places = places;
  return presentation;
}

function readToolOutcome(value: unknown): ToolOutcomeView | undefined {
  if (!isRecord(value)) return undefined;
  const outcome: ToolOutcomeView = {};
  const status = optionalString(value.status);
  if (status !== undefined) outcome.status = status;
  if (isRecord(value.fidelity) && Array.isArray(value.fidelity.dropped)) {
    const dropped: Array<{ what: string; why: string }> = [];
    for (const entry of value.fidelity.dropped) {
      if (isRecord(entry) && typeof entry.what === "string" && typeof entry.why === "string") {
        dropped.push({ what: entry.what, why: entry.why });
      }
    }
    outcome.fidelity = { dropped };
  }
  return outcome.status !== undefined || outcome.fidelity !== undefined ? outcome : undefined;
}

export function readChatMessage(value: unknown): ChatMessage | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.length === 0) return null;
  if (typeof value.order !== "number") return null;
  if (
    typeof value.role !== "string" ||
    !(MESSAGE_ROLES as readonly string[]).includes(value.role)
  ) {
    return null;
  }
  if (typeof value.text !== "string") return null;
  // Validated fields are re-attached below; the raw presentation, turn,
  // citation, widget, and outcome payloads never ride the spread into the result.
  const {
    presentation: _presentation,
    turnPresentation: _turn,
    citations: _citations,
    inlineWidget: _inlineWidget,
    toolOutcome: _toolOutcome,
    documentAttachments: _documentAttachments,
    attachmentPaths: _attachmentPaths,
    subAgentRun: _subAgentRun,
    compaction: _compaction,
    planApproval: _planApproval,
    actions: _actions,
    talk: _talk,
    fromSession: _fromSession,
    openWorkCard: _openWorkCard,
    ...rest
  } = value;
  void _presentation;
  void _turn;
  void _citations;
  void _inlineWidget;
  void _toolOutcome;
  void _documentAttachments;
  void _attachmentPaths;
  void _subAgentRun;
  void _compaction;
  void _planApproval;
  void _actions;
  void _talk;
  void _fromSession;
  void _openWorkCard;
  const message: ChatMessage = {
    ...rest,
    id: value.id,
    order: value.order,
    role: value.role as MessageRole,
    text: value.text,
    createdAt: typeof value.createdAt === "number" ? value.createdAt : 0,
    audience: value.audience === "control" ? "control" : "user"
  };
  const presentation = readMessagePresentation(value.presentation);
  if (presentation) message.presentation = presentation;
  if (value.turnPresentation !== undefined) {
    const turn = readTurnPresentation(value.turnPresentation);
    // A malformed turn presentation degrades the row to text — it never drops
    // a well-formed message.
    if (turn) message.turnPresentation = turn;
  }
  if (Array.isArray(value.citations)) {
    const citations: ChatCitation[] = [];
    for (const citation of value.citations) {
      const parsed = readCitation(citation);
      if (parsed) citations.push(parsed);
    }
    if (citations.length > 0) message.citations = citations;
  }
  const inlineWidget = readInlineWidget(value.inlineWidget);
  if (inlineWidget) message.inlineWidget = inlineWidget;
  const toolOutcome = readToolOutcome(value.toolOutcome);
  if (toolOutcome) message.toolOutcome = toolOutcome;
  const subAgentRun = readSubAgentRun(value.subAgentRun);
  if (subAgentRun) message.subAgentRun = subAgentRun;
  const compaction = readCompactionCheckpoint(value.compaction);
  if (compaction) message.compaction = compaction;
  const talk = readTalkStamp(value.talk);
  if (talk) message.talk = talk;
  const fromSession = readSessionSender(value.fromSession);
  if (fromSession) message.fromSession = fromSession;
  const openWorkCard = readOpenWorkCard(value.openWorkCard);
  if (openWorkCard) message.openWorkCard = openWorkCard;
  if (value.planApproval === true) message.planApproval = true;
  if (Array.isArray(value.actions)) {
    const actions = value.actions.filter((action): action is MessageRuntimeAction =>
      MESSAGE_RUNTIME_ACTIONS.includes(action)
    );
    if (actions.length > 0) message.actions = actions;
  }
  const documents = readDocumentAttachments(value.documentAttachments);
  if (documents.length > 0) message.documentAttachments = documents;
  const imagePaths = Array.isArray(value.attachmentPaths)
    ? value.attachmentPaths.filter(
        (path): path is string => typeof path === "string" && path.trim().length > 0
      )
    : [];
  if (imagePaths.length > 0) message.attachmentPaths = imagePaths;
  return message;
}

const parsedByWire = new WeakMap<object, ChatMessage | null>();

/**
 * `readChatMessage` memoized per wire-message object: the reducer keeps the
 * object identity of unchanged messages, so their parsed rows keep identity
 * too (memoized rows skip re-rendering). Wire objects are immutable.
 */
export function readCachedChatMessage(value: unknown): ChatMessage | null {
  if (typeof value !== "object" || value === null) return readChatMessage(value);
  const cached = parsedByWire.get(value);
  if (cached !== undefined) return cached;
  const parsed = readChatMessage(value);
  parsedByWire.set(value, parsed);
  return parsed;
}

export function isUserVisible(message: ChatMessage): boolean {
  return message.audience !== "control";
}
