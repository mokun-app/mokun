import { readMcpAppBinding, type McpAppBindingView } from "./presentation-mcp-app.js";
import {
  coerceIcon,
  isKind,
  isPhase,
  optionalString,
  type PresentationIcon,
  type PresentationKind,
  type PresentationPhase
} from "./presentation-vocabulary.js";
import { isRecord } from "./is-record.js";
import { readStepDetail, type StepDetailView } from "./presentation-detail.js";
import { readBrowserStep, type BrowserStepView } from "./presentation-browser-step.js";

/** A plan item as a step or group carries it (runtime `TurnStepTodo`). */
export interface TurnTodoView {
  id: string;
  content: string;
}

export function readTurnTodo(value: unknown): TurnTodoView | undefined {
  if (!isRecord(value)) return undefined;
  if (typeof value.id !== "string" || typeof value.content !== "string") return undefined;
  return { id: value.id, content: value.content };
}

export interface ChatStepView {
  id: string;
  kind: PresentationKind;
  phase: PresentationPhase;
  title: string;
  summary: string;
  subtitle?: string;
  icon: PresentationIcon;
  reasoning?: string;
  toolCallId?: string;
  toolName?: string;
  /** `answer` steps: the transcript message whose prose the rail paints (runtime `TurnStepSnapshot.messageId`). */
  messageId?: string;
  argsPreview?: string;
  command?: string;
  /** Path the tool read or wrote, as the model named it (runtime `extractToolPath`). */
  targetPath?: string;
  /** The short result phrase of a finished step ("8 results"), localized on the wire. */
  outcome?: string;
  /** A finished step that did its job and still asks for a look (a test run with failed tests). */
  tone?: "warning";
  /** The program a shell step runs (`npm`, `pytest`), also while it runs. */
  program?: string;
  /** `spawn_subagent` / `subagent_task` steps: the agent the call started or addressed. */
  subAgentId?: string;
  /** MCP tools: the display name of the server that owns the call (runtime `mcpServer`). */
  mcpServer?: string;
  /** Absolute file a running step reads or writes (runtime `resolve-step-target.ts`); live-only. */
  resolvedPath?: string;
  /** Whether the step writes `resolvedPath` or only reads it; set with it, live-only. */
  resolvedAccess?: "read" | "write";
  /** What a running tool does right now (runtime `display-catalog/tool-progress.ts`); live-only. */
  activity?: string;
  /** The last lines a running tool printed so far (runtime `liveOutputTail`); live-only. */
  liveOutput?: string;
  /** The shell task a running call waits on, stoppable on its own; live-only. */
  shellTaskId?: string;
  /** The pages a running tool has read so far; live-only. */
  detail?: StepDetailView;
  startedAt?: number;
  completedAt?: number;
  thinkingDurationMs?: number;
  additions?: number;
  deletions?: number;
  /** The step's counts belong in a diff total (runtime `withDiffCounts`); clients sum, never decide. */
  countsInDiff?: true;
  /** Completed MCP tool step with an inline view (runtime `contracts/mcp-app-meta.ts`). */
  mcpApp?: McpAppBindingView;
  /** `browser` steps: the page the call ended on and the card of its stretch (`presentation-browser-step.ts`). */
  browser?: BrowserStepView;
  /** The plan item in progress when the step started. */
  todo?: TurnTodoView;
}

export function readTurnStep(value: unknown): ChatStepView | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.length === 0) return null;
  if (!isKind(value.kind) || !isPhase(value.phase)) return null;
  if (typeof value.title !== "string" || typeof value.summary !== "string") return null;
  const step: ChatStepView = {
    id: value.id,
    kind: value.kind,
    phase: value.phase,
    title: value.title,
    summary: value.summary,
    icon: coerceIcon(value.icon)
  };
  for (const key of [
    "subtitle",
    "reasoning",
    "toolCallId",
    "toolName",
    "messageId",
    "argsPreview",
    "command",
    "targetPath",
    "outcome",
    "program",
    "subAgentId",
    "mcpServer",
    "activity",
    "liveOutput",
    "shellTaskId",
    "resolvedPath"
  ] as const) {
    const text = optionalString(value[key]);
    if (text !== undefined) step[key] = text;
  }
  for (const key of [
    "startedAt",
    "completedAt",
    "thinkingDurationMs",
    "additions",
    "deletions"
  ] as const) {
    if (typeof value[key] === "number") step[key] = value[key];
  }
  if (value.tone === "warning") step.tone = value.tone;
  if (value.countsInDiff === true) step.countsInDiff = true;
  if (value.resolvedAccess === "read" || value.resolvedAccess === "write") {
    step.resolvedAccess = value.resolvedAccess;
  }
  const mcpApp = readMcpAppBinding(value.mcpApp);
  if (mcpApp) step.mcpApp = mcpApp;
  const browser = readBrowserStep(value.browser);
  if (browser) step.browser = browser;
  const detail = readStepDetail(value.detail);
  if (detail) step.detail = detail;
  const todo = readTurnTodo(value.todo);
  if (todo) step.todo = todo;
  return step;
}
