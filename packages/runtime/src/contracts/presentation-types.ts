/**
 * Turn presentation plane — canonical structured metadata for chat steps.
 * Runtime emits these fields once; Swift renders without re-parsing glyph strings.
 */

import type { DisplayLocale } from "../utils/display-locale.js";

export type PresentationPhase = "pending" | "running" | "completed" | "failed" | "cancelled";

export type PresentationKind = "thinking" | "tool" | "answer";

/** Icon tokens mapped to SF Symbols in the Swift host. */
export type PresentationIcon =
  | "read"
  | "write"
  | "terminal"
  | "web"
  | "search"
  | "git"
  | "document"
  | "browser"
  | "memory"
  | "mcp"
  | "image"
  | "tool";

/**
 * Display text as data: a display-catalog key and its data args. The
 * field it belongs to holds the base-language rendering; the wire shows it in
 * each client's UI language (`display-catalog/step-phrases.ts`).
 */
export interface DisplayPhrase {
  /** A catalog key, or `text` for data shown as is (`args.text`). */
  key: string;
  /** Data args; a nested phrase renders in the same language (a title inside a count). */
  args?: Record<string, string | number | DisplayPhrase>;
  /** Upper-case the first letter (an activity label used as a heading). */
  capitalize?: boolean;
  /** Cut the rendered text to this many characters — the formatter's own budget, applied in every language. */
  truncate?: number;
}

/**
 * The display fields of a step that come from the catalog (absent = data,
 * shown as is). A list renders its parts joined by " · ".
 */
export interface StepPhrases {
  title?: DisplayPhrase;
  subtitle?: DisplayPhrase;
  summary?: DisplayPhrase | DisplayPhrase[];
  /** The result phrase at the collapsed row's right edge (`outcome`), joined like `summary`. */
  outcome?: DisplayPhrase | DisplayPhrase[];
  /** The live `activity` line of a running tool (`reportToolProgress`). */
  activity?: DisplayPhrase;
  /** A tool message's result body (`StoreMessage.text`), where it holds Mokun prose around tool data. */
  body?: DisplayPhrase;
  /** Lines of `actions` the catalog wrote: each shows in the client's language where the line still holds its base rendering. */
  actions?: DisplayPhrase[];
}

/** A question option's catalog phrases (absent = data, shown as is). */
export interface UserInputOptionPhrases {
  label?: DisplayPhrase;
  description?: DisplayPhrase;
}

/**
 * The catalog phrases behind a question step the runtime itself authors
 * (`pendingUserInput`): runtime-only, never on the wire — each client's frame
 * shows them in its UI language (`ipc/localized-state.ts`).
 */
export interface UserInputStepPhrases {
  question?: DisplayPhrase;
  reason?: DisplayPhrase;
  placeholder?: DisplayPhrase;
  /** By option id. */
  options?: Readonly<Record<string, UserInputOptionPhrases>>;
}

/** The catalog phrases behind a permission dialog's runtime text (runtime-only, never on the wire). */
export interface PermissionPromptPhrases {
  reason?: DisplayPhrase;
  safetyWarning?: DisplayPhrase;
  /** The call's arguments as read-only form fields (`mcp-argument-fields.ts`). */
  fields?: PermissionFieldPhrases[];
  /** What the call does in one sentence per language (`mcp-tool-sentences.ts`). */
  sentences?: Partial<Record<DisplayLocale, string>>;
  /** The card's own text (`permission-card.ts`), re-rendered in each connection's language. */
  card?: PermissionCardPhrases;
}

/** What a remembered "always" answer covers; the client calls the channel of its kind. */
export type PermissionAlwaysKind = "path" | "rule" | "prefix" | "mcpTool" | "mode";

/** One remembered scope as the dialog shows it. */
export interface PermissionAlwaysOption {
  /** One option per kind, so the kind names it. */
  id: PermissionAlwaysKind;
  kind: PermissionAlwaysKind;
  label: string;
  /** What choosing it does, for a tooltip. */
  help: string;
  /** The folder (`path`), the settings rule (`rule`), the approval mode to switch this chat to (`mode`) or the first name of `values`. */
  value: string;
  /** Every command prefix (`prefix`) or tool name (`mcpTool`) the choice saves. */
  values?: string[];
}

/**
 * The text of a permission dialog, owned by the runtime so every client reads
 * the same title, tool label, command preview and "always" scopes. Sent on
 * `pendingPermission.presentation` in the connection's UI language.
 */
export interface PermissionPresentation {
  title: string;
  /** "" when the card has nothing to say beside its title and preview. */
  subtitle: string;
  /** What will run (command, input, path); absent for a dry run's question. */
  preview?: string;
  /**
   * The call's arguments as a read-only form, for a tool whose preview is not
   * a command (an MCP tool): what the user is asked to let it send.
   */
  fields?: PermissionField[];
  /** What the call does in one sentence, in this language; absent when none was learned. */
  sentence?: string;
  /** The button text: the scope itself when one rule is offered, else "Always". */
  alwaysLabel: string;
  /** All scopes in one order (path, rule, prefix or MCP tool); empty when nothing may be remembered. */
  alwaysOptions: PermissionAlwaysOption[];
}

/** One argument of a call as the approval dialog shows it: a form field, read-only. */
export interface PermissionField {
  label: string;
  /** "" for a group: the label heads the fields one level deeper. */
  value: string;
  /** The connector's own description of the field, for a tooltip. */
  hint?: string;
  /** Multi-line or long: shown as a block in a monospaced box. */
  block?: true;
  /** Nesting level; 0 for a top-level argument. */
  depth: number;
}

/** `PermissionField` as catalog phrases (runtime-only). */
export interface PermissionFieldPhrases {
  label: DisplayPhrase;
  value: DisplayPhrase;
  hint?: DisplayPhrase;
  block?: true;
  depth: number;
}

export interface PermissionAlwaysOptionPhrases {
  kind: PermissionAlwaysKind;
  value: string;
  values?: string[];
  label: DisplayPhrase;
  help: DisplayPhrase;
}

/** `PermissionPresentation` as catalog phrases (runtime-only). */
export interface PermissionCardPhrases {
  title: DisplayPhrase;
  /** Absent when the tool has no phrase for its pending action. */
  subtitle?: DisplayPhrase;
  preview?: DisplayPhrase;
  fields?: PermissionFieldPhrases[];
  sentences?: Partial<Record<DisplayLocale, string>>;
  alwaysLabel: DisplayPhrase;
  alwaysOptions: PermissionAlwaysOptionPhrases[];
}

/** Structured presentation attached to committed transcript messages. */
export interface MessagePresentation {
  kind: PresentationKind;
  phase: PresentationPhase;
  /** Primary line — e.g. "Reading src/auth.ts" */
  title: string;
  /** Secondary detail — path tail, command preview, query */
  subtitle?: string;
  /** Rich collapsed header — e.g. "Read auth.ts · wrote index.html" */
  summary: string;
  /**
   * One short result phrase ("8 results", "5 of 6 passed", "exit 1") the collapsed row shows at its
   * right edge; set when the result arrives, never while the step runs.
   */
  outcome?: string;
  /** Catalog keys behind `title` / `subtitle` / `summary` / `outcome`. */
  phrases?: StepPhrases;
  icon: PresentationIcon;
  /** Partial or final serialized tool arguments (for streaming + expand). */
  argsPreview?: string;
  targetPath?: string;
  /** MCP tools: the display name of the server that owns the call. */
  mcpServer?: string;
  command?: string;
  /** The program a shell step runs (`npm`, `pytest`): the command's argv0 brief, set as soon as the command is known. */
  program?: string;
  query?: string;
  /** `spawn_subagent` / `subagent_task`: the run (`SubAgentRunPresentation.agentId`) this call started or addressed. */
  subAgentId?: string;
  startedAt?: number;
  completedAt?: number;
  thinkingDurationMs?: number;
  /** Unified-diff line adds — Cursor/Claude green +N. */
  additions?: number;
  /** Unified-diff line deletes — Cursor/Claude red −N. */
  deletions?: number;
  /** A call that changed several files: what each changed; `additions` / `deletions` are their sums. */
  fileChanges?: FileChangeStat[];
  /** Capped unified diff for expand-in-UI (human only). */
  diff?: string;
  /**
   * Expand-only action lines from dual-channel tool results (`actions[]`).
   * Never written into model history.
   */
  actions?: string[];
  /**
   * Files this call wrote (the result's `writtenPaths`, spec sidecars dropped):
   * display paths — `artifacts/…` or absolute paths in the working folder.
   * Clients build "created file" cards from this, not from result text.
   */
  writtenFiles?: string[];
  /**
   * MCP App view of this result (`contracts/mcp-app-meta.ts`). `result` is the
   * preserved `CallToolResult` — store-only: the light wire drops it and
   * clients fetch the rendered page with `getMcpAppView`.
   */
  mcpApp?: McpAppStepBinding & { result?: import("./mcp-app-meta.js").McpAppToolResult };
  /**
   * What the expanded tool row shows beyond its title: labelled facts, the
   * verbatim output, the whole failure, pictures (`airlock/display-detail.ts`).
   * Absent when the tool has nothing to add — the row then has no chevron.
   * Display data only: never model history, never the KV prefix.
   */
  detail?: StepDetail;
  /** An outline row (chapter, suggested side task) by the handler the call ran, not its raw name. */
  outline?: true;
  /** `mark_chapter`: clients draw a chapter divider; the outline lists it. */
  chapter?: import("../agent/presentation/conversation-outline.js").ChapterPresentation;
  /** `suggest_side_task`: a chip offering to start the task in a new session. */
  sideTask?: import("../agent/presentation/conversation-outline.js").SideTaskPresentation;
  /** `draft_email`: an editable e-mail card with an Open-in-Mail button. */
  emailDraft?: import("../agent/presentation/email-draft.js").EmailDraftPresentation;
  /** `suggest_followups`: chips that send their text as the next user message. */
  followUps?: import("../agent/presentation/follow-ups.js").FollowUpsPresentation;
  /** `show_places`: a map card with a numbered list and Apple / Google Maps buttons. */
  places?: import("../agent/presentation/places.js").PlacesPresentation;
}

/**
 * One labelled fact of a tool result. A label or value that is Mokun's own word
 * holds its base-language rendering with the phrase behind it (the wire shows
 * it in the client's language); data (a page title, a check name) has no phrase.
 */
export interface StepDetailFact {
  label: string;
  value: string;
  labelPhrase?: DisplayPhrase;
  valuePhrase?: DisplayPhrase;
}

/**
 * Verbatim output in a monospace block, cut to a preview; `fetchMessageDetails` returns it whole.
 * Clients show it behind a control iff `detail.list` exists or `rawLabel` is set (label =
 * `rawLabel ?? list.rawLabel`); an output with neither is shown directly. They never parse
 * `preview` to build a view of their own.
 */
export interface StepDetailOutput {
  preview: string;
  /** The preview is shorter than the output. */
  truncated: boolean;
  /** The command that produced it (shell tools). */
  command?: string;
  exitCode?: number;
  /** Verbatim data, not something a person reads: the control that reveals it. */
  rawLabel?: string;
  rawLabelPhrase?: DisplayPhrase;
}

/** One record of a listed result: its name and a few readable values (data, never ids). */
export interface StepDetailRecord {
  title: string;
  /** The page this record opens; clients draw the title as a link to it. */
  url?: string;
  /** The page's host without `www.`, shown quietly beside the title. */
  site?: string;
  /** A label that is Mokun's own word (a display card's) carries its phrase; a result's own key does not. */
  fields?: { label: string; value: string; labelPhrase?: DisplayPhrase }[];
}

/**
 * A result that lists records, read for people (MCP JSON). When present it is
 * the body's default view and `output` is the verbatim text behind `rawLabel`.
 */
export interface StepDetailList {
  records: StepDetailRecord[];
  /** "+3 more" when the result lists more records than shown. */
  moreLabel?: string;
  moreLabelPhrase?: DisplayPhrase;
  /** The control that reveals the verbatim output. */
  rawLabel: string;
  rawLabelPhrase?: DisplayPhrase;
}

/**
 * One check a verifying tool ran, drawn as a pass / fail line. `label` is the
 * check's own name when it has one; `code` marks a label that is a selector or
 * an expression (drawn in monospace). `note` says why a failed check failed.
 */
export interface StepDetailCheck {
  label: string;
  passed: boolean;
  code?: boolean;
  note?: string;
}

export interface StepDetail {
  /** Labelled facts about the result, from the tool's data. */
  facts?: StepDetailFact[];
  /** The checks a verify run made, failed ones first. */
  checks?: StepDetailCheck[];
  list?: StepDetailList;
  output?: StepDetailOutput;
  /** The human-readable failure text; the light wire cuts it past a cap and sets `failureTruncated`. */
  failure?: string;
  /** Mokun's own wording of a failure that gave no reason; `failure` holds its base rendering. */
  failurePhrase?: DisplayPhrase;
  failureTruncated?: boolean;
  /** Pictures this step read, made or captured: absolute or workspace-relative paths. */
  images?: string[];
}

/** A completed MCP tool step that carries an interactive view (`ui://` resource). */
export interface McpAppStepBinding {
  serverId: string;
  /** Server-native tool name. */
  toolName: string;
  resourceUri: string;
}

/** One tool step of a sub-agent run — same labels and icons as a parent step. */
export interface SubAgentRunStep {
  /** The sub-agent's tool-call id (stable key). */
  id: string;
  toolName: string;
  /** `buildToolPresentation` title, e.g. "Read battle.py". */
  title: string;
  subtitle?: string;
  /** Catalog keys behind `title` / `subtitle`. */
  phrases?: StepPhrases;
  icon: PresentationIcon;
  phase: "running" | "completed" | "failed";
  startedAt: number;
  completedAt?: number;
  /**
   * The page this write call is streaming, readable before the file lands —
   * the same record a parent step carries (`TurnStepSnapshot.designDraft`).
   * Present only while the call's arguments stream; the step then stands for
   * the streaming call, and the executing step replaces it.
   */
  designDraft?: StepDesignDraft;
}

export type SubAgentRunStatus = "running" | "completed" | "failed" | "interrupted";

/**
 * One sub-agent run (a spawn or a resume), kept on the run's start notice
 * (`StoreMessage.subAgentRun`) and updated in place as the agent works. Clients
 * render the run from this record; they never parse progress strings.
 */
export interface SubAgentRunPresentation {
  agentId: string;
  name: string;
  /** Icon key of the agent's cup (`subAgentIconKey`), e.g. "cortado"; clients draw it, never derive it. */
  icon?: string;
  /** Tool call (`spawn_subagent` / `subagent_task`) that started this run: the step it anchors to. */
  spawnToolCallId?: string;
  agentType: "explore" | "general";
  /** Short label: the spawn `description`, else a preview of the brief. */
  title: string;
  /** Full brief (spawn) or the main agent's message (resume). */
  brief: string;
  status: SubAgentRunStatus;
  resumed?: boolean;
  startedAt: number;
  endedAt?: number;
  /** What the agent does right now (step title or its own prose); cleared at the end. */
  activity?: string;
  /** Catalog phrase behind `activity` when it is a step title (absent for the agent's prose). */
  activityPhrase?: DisplayPhrase;
  steps: SubAgentRunStep[];
  /** The report the run handed the main agent, set when it finishes. */
  report?: string;
  /** Oldest steps dropped past the cap. */
  omittedSteps?: number;
  /** Model turns this run took. */
  turns?: number;
  /** Host-reported usage summed over the run's turns (absent when never reported). */
  usage?: { promptTokens?: number; completionTokens?: number; costUsd?: number };
}

/** Live step snapshot broadcast while a turn is in progress. */
export interface TurnStepSnapshot {
  id: string;
  kind: PresentationKind;
  phase: PresentationPhase;
  title: string;
  summary: string;
  subtitle?: string;
  /** The collapsed row's result phrase (`MessagePresentation.outcome`); absent while the step runs. */
  outcome?: string;
  /** Catalog keys behind `title` / `subtitle` / `summary` / `outcome`. */
  phrases?: StepPhrases;
  icon: PresentationIcon;
  reasoning?: string;
  toolCallId?: string;
  toolName?: string;
  /** An outline row (`MessagePresentation.outline`): a timeline row that no turn group holds or counts. */
  outline?: true;
  /**
   * `answer` steps: the transcript message whose prose this step paints. The rail draws it, so
   * clients leave that row out — they never match step text against message text.
   */
  messageId?: string;
  argsPreview?: string;
  /** Workspace path for write/read tools — used by the Files Changed card. */
  targetPath?: string;
  /** MCP tools: the display name of the server that owns the call. */
  mcpServer?: string;
  /**
   * Absolute path of the one file this running step reads or writes, resolved
   * through the grant plane like the tool does (`resolve-step-target.ts`).
   * Live-only: set once the call's arguments are complete, absent for steps
   * that name no or several files, a path outside every root, and once the
   * step settles. Clients highlight it; they never resolve `targetPath`.
   */
  resolvedPath?: string;
  /** Whether the step writes `resolvedPath` (the write registry names it) or only reads it; set with it. */
  resolvedAccess?: "read" | "write";
  /** Shell command body — expand-only (collapsed rail stays Running/Ran). */
  command?: string;
  /** The program a shell step runs (`MessagePresentation.program`), set while it runs too. */
  program?: string;
  /** `spawn_subagent` / `subagent_task`: the run (`SubAgentRunPresentation.agentId`) this call started or addressed. */
  subAgentId?: string;
  /** The plan item in progress when the step started, as it read then; groups split where it changes. */
  todo?: TurnStepTodo;
  /**
   * What a running tool does right now (`display-catalog/tool-progress.ts`), e.g.
   * "Round 2 · searching …". Live-only: absent once the step leaves `running`.
   */
  activity?: string;
  /**
   * The last lines a running tool printed so far (`display-catalog/tool-progress.ts`),
   * terminal escapes removed. Live-only: absent once the step leaves `running`,
   * where the tool message's `detail.output` takes over.
   */
  liveOutput?: string;
  startedAt?: number;
  completedAt?: number;
  thinkingDurationMs?: number;
  additions?: number;
  deletions?: number;
  /** A write that changed several files: what each changed; the Files Changed card lists one row per entry. */
  fileChanges?: FileChangeStat[];
  /**
   * Set on the steps whose `additions` / `deletions` belong in a diff total (`+N −M` of a group
   * header or the Files Changed card): a step that writes a file, or a git diff. Clients sum the
   * counts of the steps carrying it and never decide which steps write.
   */
  countsInDiff?: true;
  /** Capped unified diff for expand-in-UI (human only). */
  diff?: string;
  /**
   * Expand-only action lines from dual-channel tool results (`actions[]`).
   * Never written into model history.
   */
  actions?: string[];
  /** Completed MCP tool step with an inline view — clients call `getMcpAppView`. */
  mcpApp?: McpAppStepBinding;
  /**
   * A design page this running write is drafting (`agent/design-page-draft.ts`):
   * the design view serves it at `?view=design&draft=1` once `visible`, and the
   * source streamed so far at `&source=1`. Live-only: absent once the call's
   * arguments are complete.
   */
  designDraft?: StepDesignDraft;
  /** A `browser` step: the page it ended on, its picture, and the card its stretch folds into (`browser-step-card.ts`). */
  browser?: import("../agent/presentation/browser-step-card.js").BrowserStepFacts;
}

/** The live draft a streaming write step publishes; clients reload the draft view when `revision` changes. */
export interface StepDesignDraft {
  /** Chat file the write targets, as the page route names it (`artifacts/<name>/<name>.html`). */
  ref: string;
  /** Changes whenever the served page changes; 0 until the draft is `visible`. */
  revision: number;
  /** When the first draft was published (ms since epoch). */
  startedAt: number;
  /** The served draft renders something; false while the page is a head or an unfinished script. */
  visible: boolean;
  /** Length of the source streamed so far. */
  chars: number;
}

/** What one file of a multi-file write changed. */
export interface FileChangeStat {
  path: string;
  additions: number;
  deletions: number;
}

/** One file row in the Cursor-style “N Files Changed” card under the final answer. */
export interface TurnFilesChangedFile {
  path: string;
  displayName: string;
  additions: number;
  deletions: number;
}

/** Aggregated write/edit stats for a finished turn (persisted on turnPresentation). */
export interface TurnFilesChangedSummary {
  files: TurnFilesChangedFile[];
  totalAdditions: number;
  totalDeletions: number;
}

/** What a created-file card is for: the user-facing file kinds, never source, data or text. */
export type DeliverableKind =
  "html" | "pdf" | "document" | "presentation" | "spreadsheet" | "image" | "archive";

/** One file a finished turn shows as a card under its answer (`buildDeliverableFiles`). */
export interface TurnDeliverableFile {
  /** As the write reported it: a chat ref (`artifacts/…`, `skill_output/…`, `library/…`) or an absolute path. */
  path: string;
  displayName: string;
  kind: DeliverableKind;
}

/** One chip of a group's collapsed header; `text` is the base-language rendering of `phrase`. */
export interface TurnGroupChip {
  phrase: DisplayPhrase;
  text: string;
  /** A failed-count chip (drawn in the danger tone). */
  failed?: boolean;
}

/**
 * A run of non-answer steps between answer steps (`buildTurnGroups`): the unit a client folds under
 * one header. `id` is anchored on the first step, so a later step never changes it.
 */
export interface TurnGroup {
  id: string;
  /** The group's steps in rail order — thinking and tool steps, running ones included. */
  stepIds: string[];
  /** Two or more tool steps: the group folds under its header; fewer stay plain rows. */
  collapses: boolean;
  /** The model's own description of the step now running, else of the last step done; absent when no step is described. */
  headline?: DisplayPhrase;
  /** Base-language rendering of `headline`. */
  headlineText?: string;
  /** Activity counts of the settled steps, in header order; empty when the group has none. */
  chips: TurnGroupChip[];
  /** Edit → check loops on one file; each folds into one rail chip (`contracts/rail-beats.json`). */
  runs?: TurnGroupRun[];
  /**
   * Failed tool steps a later step of the group retried with success. Clients draw them as a quiet
   * retry on the row after them, never in the danger tone.
   */
  recoveredStepIds?: string[];
  /** The plan item every step of the group ran under; its content is the group's headline. */
  todo?: TurnStepTodo;
}

/** A plan item (`update_todo_list`) as a step or group carries it. */
export interface TurnStepTodo {
  id: string;
  content: string;
}

/** One edit → check round of a run: the steps up to and including the checks that close it. */
export interface TurnRunRound {
  /** Tool steps of the round in rail order: edits, lookups, checks, retried failures. */
  stepIds: string[];
  edits: number;
  /** Reads and searches between the edits. */
  lookups: number;
  checks: number;
  /** Failed steps of the round a later step retried with success. */
  retries: number;
  /** Finished thoughts that led into the round's steps. */
  thoughts: number;
  /** The round ends with a successful check; false for a trailing round nobody checked yet. */
  checked: boolean;
  /** How long the round's last check took (ms). */
  checkMs?: number;
}

/**
 * A loop of edits and checks on one file (`build-turn-runs.ts`): at least two edits and one check.
 * `id` is anchored on its first step.
 */
export interface TurnGroupRun {
  id: string;
  /** Every tool step of the run in rail order; thinking steps are counted on the rounds instead. */
  stepIds: string[];
  targetPath: string;
  /** The file as every row of the turn names it. */
  targetLabel: string;
  /** What the run did — the title of its last edit (e.g. "Edited board"). */
  title: string;
  /** Catalog phrase behind `title`, when it is one. */
  titlePhrase?: DisplayPhrase;
  rounds: TurnRunRound[];
}

export interface LiveTurnPresentation {
  turnId: string;
  steps: TurnStepSnapshot[];
  startedAt: number;
  /** The turn's step groups (`buildTurnGroups`): clients render them, never re-derive them. */
  groups?: TurnGroup[];
  /** One-line Claude/Cursor-style collapse header once the turn finishes. */
  collapseSummary?: string;
  /** Catalog phrases behind `collapseSummary` (joined by " · "). */
  collapsePhrases?: DisplayPhrase[];
  /** Cursor-style file list under the answer — only set when the turn wrote files. */
  filesChanged?: TurnFilesChangedSummary;
  /** Created-file cards under the answer, set when the turn finishes; clients draw them as listed. */
  deliverableFiles?: TurnDeliverableFile[];
  /**
   * Wire-only flag set by the Turn-Fidelity Plane when step bodies on this
   * turn were truncated for the open/snapshot payload. Clients must call
   * `fetchTurnDetails` before painting expand detail. Never set on the
   * store/persist path (full fidelity stays in the AgentStore).
   */
  bodiesDeferred?: boolean;
}

/** The shapes an inline widget in an answer can take. */
export type InlineWidgetKind =
  "table" | "cards" | "checklist" | "metric-strip" | "timeline" | "image-gallery" | "chart";
