/**
 * Browser workflows: named, replayable sequences of pane actions, stored one
 * JSON file per workflow under `<workspace>/.mokun/workflows/`. A workflow is
 * a recorded path through a page — the agent's or the user's own clicks and
 * keystrokes turned into steps — that can be replayed against the live pane.
 * It is workspace-global (every session may run it) and harness-owned: written
 * with fs, never through a model file tool.
 *
 * Only page-affecting actions are recorded: a read (snapshot, read_text,
 * console, …) adds nothing to replay and would only age the file.
 *
 * Typed text is never stored. The recorder sees a field by role / name or a raw
 * key event, not by its type, so a password cannot be told from a search box;
 * a `type` step (or a `set_value` of text rather than a checkbox state) keeps
 * its target and is marked `redacted`, and replay stops there for the user to
 * type it.
 */

import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { openHarnessOwnedDir, readPlainWorkspaceFile } from "../workspace-write/harness-fs.js";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import { parseAriaLine } from "./browser-pane-snapshot.js";
import type { BrowserPaneUserInput } from "./browser-pane-types.js";

import { unicodeSlug } from "../../utils/text-segmentation.js";
/** Workspace-relative folder holding one file per workflow. */
export const BROWSER_WORKFLOWS_REL_DIR = ".mokun/workflows";

/** Actions a workflow records and replays (order is the tool's canonical order). */
export const BROWSER_WORKFLOW_ACTIONS = [
  "navigate",
  "click",
  "hover",
  "drag",
  "type",
  "set_value",
  "press",
  "scroll",
  "wait",
  "back",
  "forward",
  "reload",
  "new_tab",
  "switch_tab",
  "close_tab"
] as const;

export type BrowserWorkflowAction = (typeof BROWSER_WORKFLOW_ACTIONS)[number];

const WORKFLOW_ACTION_SET: ReadonlySet<string> = new Set(BROWSER_WORKFLOW_ACTIONS);

export interface BrowserWorkflowStep {
  action: BrowserWorkflowAction;
  /** The tool arguments as the handler resolved them, replayed through `resolveBrowserPaneCall`. */
  args: Record<string, unknown>;
  /** The page the step ran on, for a human reading the file (not used by replay). */
  url?: string;
}

export interface BrowserWorkflow {
  name: string;
  createdAt: number;
  updatedAt: number;
  steps: BrowserWorkflowStep[];
}

export interface BrowserWorkflowSummary {
  name: string;
  stepCount: number;
  updatedAt: number;
}

/**
 * Longest workflow name a request or an automation may carry; the file name is cut shorter by the slug.
 * @provenance cap
 */
export const BROWSER_WORKFLOW_NAME_MAX_CHARS = 120;

const MAX_SLUG_CHARS = 60; // @provenance cap

/** A filename-safe slug: lowercase, non-alphanumerics collapsed to `-`. */
export function slugifyWorkflowName(name: string): string {
  return unicodeSlug(name, "workflow", MAX_SLUG_CHARS);
}

/** Absolute path of a workflow file; `name` is slugified, so it can never escape the folder. */
export function workflowFilePath(workspaceRoot: string, name: string): string {
  return path.join(workspaceRoot, BROWSER_WORKFLOWS_REL_DIR, `${slugifyWorkflowName(name)}.json`);
}

/**
 * Largest workflow file read, and most steps one replays: a file is untrusted
 * input (the agent or a cloned repository wrote it), and a replay past this is
 * scripting, not a recorded path.
 * @provenance cap
 */
export const BROWSER_WORKFLOW_MAX_BYTES = 256 * 1024;
/** @provenance cap */
export const BROWSER_WORKFLOW_MAX_STEPS = 200;

/** A step is a known action with record arguments that cannot re-name the action. */
function parseStep(value: unknown): BrowserWorkflowStep | null {
  if (!isRecord(value)) return null;
  const action = typeof value.action === "string" ? value.action : "";
  if (!WORKFLOW_ACTION_SET.has(action)) return null;
  if (value.args !== undefined && (!isRecord(value.args) || "action" in value.args)) return null;
  return {
    action: action as BrowserWorkflowAction,
    args: isRecord(value.args) ? value.args : {},
    ...(typeof value.url === "string" && value.url ? { url: value.url } : {})
  };
}

/** Validate untrusted JSON into a workflow; null when it has no usable name or any step is not a replayable one. */
export function parseWorkflow(value: unknown): BrowserWorkflow | null {
  if (!isRecord(value)) return null;
  const name = typeof value.name === "string" ? value.name.trim() : "";
  if (!name) return null;
  const raw = Array.isArray(value.steps) ? value.steps : [];
  if (raw.length > BROWSER_WORKFLOW_MAX_STEPS) return null;
  const steps = raw.map(parseStep);
  if (steps.some((step) => step === null)) return null;
  const createdAt = typeof value.createdAt === "number" ? value.createdAt : 0;
  const updatedAt = typeof value.updatedAt === "number" ? value.updatedAt : createdAt;
  return { name, createdAt, updatedAt, steps: steps as BrowserWorkflowStep[] };
}

/** What names one element across snapshots; `nth` only when several elements share the exact role and name. */
export interface StableRefTarget {
  role: string;
  name: string;
  nth?: number;
}

/**
 * The stable target of every named element in a snapshot, by ref. A ref is
 * absent when no role+name pair would find only that element again (no name,
 * or another element of the role has a name that contains it).
 */
export function stableTargetsByRef(snapshot: string): Map<string, StableRefTarget> {
  const nodes: Array<{ ref: string; role: string; name: string }> = [];
  for (const line of snapshot.split("\n")) {
    const node = parseAriaLine(line);
    if (node?.ref && node.name) nodes.push({ ref: node.ref, role: node.role, name: node.name });
  }
  const stable = new Map<string, StableRefTarget>();
  for (const node of nodes) {
    const lower = node.name.toLowerCase();
    const sameRole = nodes.filter((other) => other.role === node.role);
    const overlaps = sameRole.some((other) => {
      const otherLower = other.name.toLowerCase();
      return otherLower !== lower && otherLower.includes(lower);
    });
    if (overlaps) continue;
    const twins = sameRole.filter((other) => other.name.toLowerCase() === lower);
    const index = twins.findIndex((other) => other.ref === node.ref);
    stable.set(node.ref, {
      role: node.role,
      name: node.name,
      ...(twins.length > 1 ? { nth: index } : {})
    });
  }
  return stable;
}

/** Every stored workflow, newest first; unreadable files are skipped. */
export async function listWorkflows(workspaceRoot: string): Promise<BrowserWorkflowSummary[]> {
  const dir = path.join(workspaceRoot, BROWSER_WORKFLOWS_REL_DIR);
  let names: string[];
  try {
    names = (await readdir(dir)).filter((entry) => entry.endsWith(".json"));
  } catch (error) {
    noteSuppressedError("browser-workflows.list", error, "probe");
    return [];
  }
  const summaries: BrowserWorkflowSummary[] = [];
  for (const entry of names) {
    const workflow = readWorkflowFile(workspaceRoot, entry);
    if (workflow) {
      summaries.push({
        name: workflow.name,
        stepCount: workflow.steps.length,
        updatedAt: workflow.updatedAt
      });
    }
  }
  return summaries.sort((a, b) => b.updatedAt - a.updatedAt);
}

export type WorkflowLoad =
  | { ok: true; workflow: BrowserWorkflow }
  | { ok: false; reason: "missing" | "unreadable" };

/** One workflow by name (or slug), told apart from a file that exists but cannot be used. */
export function loadWorkflow(workspaceRoot: string, name: string): Promise<WorkflowLoad> {
  const entry = path.basename(workflowFilePath(workspaceRoot, name));
  const read = readPlainWorkspaceFile(
    workspaceRoot,
    `${BROWSER_WORKFLOWS_REL_DIR}/${entry}`,
    BROWSER_WORKFLOW_MAX_BYTES
  );
  if (!read.ok && read.reason === "missing")
    return Promise.resolve({ ok: false, reason: "missing" });
  const workflow = read.ok ? parseWorkflowText(read.text) : null;
  return Promise.resolve(workflow ? { ok: true, workflow } : { ok: false, reason: "unreadable" });
}

/** One workflow by name (or slug); null when it is absent or unusable. */
export async function readWorkflow(
  workspaceRoot: string,
  name: string
): Promise<BrowserWorkflow | null> {
  const loaded = await loadWorkflow(workspaceRoot, name);
  return loaded.ok ? loaded.workflow : null;
}

/** A key that types a character (shift aside) rather than acting as a shortcut. */
function isTypedCharacterKey(args: Record<string, unknown>): boolean {
  const key = typeof args.key === "string" ? args.key : "";
  return /^(?:Shift\+)?[^+]$|^(?:Shift\+)?\+$/u.test(key);
}

/** Typed content out, the rest of the step kept (see the module note); a `set_value` that only flips a state keeps it. */
function withoutTypedText(step: BrowserWorkflowStep): BrowserWorkflowStep {
  if (step.action === "press" && isTypedCharacterKey(step.args)) {
    return { action: "type", args: { redacted: true }, ...(step.url ? { url: step.url } : {}) };
  }
  if (step.action === "set_value" && typeof step.args.value === "boolean") return step;
  if (step.action !== "type" && step.action !== "set_value") return step;
  const args: Record<string, unknown> = { ...step.args, redacted: true };
  delete args.value;
  delete args.text;
  return { ...step, args };
}

/** Consecutive keystrokes of one field collapse into the one redacted step. */
function persistableSteps(steps: readonly BrowserWorkflowStep[]): BrowserWorkflowStep[] {
  const kept: BrowserWorkflowStep[] = [];
  for (const step of steps.map(withoutTypedText)) {
    const previous = kept[kept.length - 1];
    const bare = step.action === "type" && Object.keys(step.args).join() === "redacted";
    if (bare && previous?.action === "type" && Object.keys(previous.args).join() === "redacted") {
      continue;
    }
    kept.push(step);
  }
  return kept;
}

/** Write (create or replace) a workflow, stamping `updatedAt`; returns the stored shape. */
export async function saveWorkflow(
  workspaceRoot: string,
  workflow: {
    name: string;
    createdAt?: number;
    steps: readonly BrowserWorkflowStep[];
    now?: number;
  }
): Promise<BrowserWorkflow> {
  const now = workflow.now ?? Date.now();
  const stored: BrowserWorkflow = {
    name: workflow.name.trim() || "workflow",
    createdAt: workflow.createdAt ?? now,
    updatedAt: now,
    steps: persistableSteps(workflow.steps).map((step) => ({
      action: step.action,
      args: step.args,
      ...(step.url ? { url: step.url } : {})
    }))
  };
  const file = workflowFilePath(workspaceRoot, stored.name);
  await openHarnessOwnedDir(workspaceRoot, BROWSER_WORKFLOWS_REL_DIR);
  await writeFileAtomicAsync(file, `${JSON.stringify(stored, null, 2)}\n`);
  return stored;
}

/** Remove a workflow; false when there was nothing to remove. */
export async function deleteWorkflow(workspaceRoot: string, name: string): Promise<boolean> {
  try {
    await rm(workflowFilePath(workspaceRoot, name));
    return true;
  } catch (error) {
    noteSuppressedError("browser-workflows.delete", error, "probe");
    return false;
  }
}

function parseWorkflowText(text: string): BrowserWorkflow | null {
  try {
    return parseWorkflow(JSON.parse(text));
  } catch (error) {
    noteSuppressedError("browser-workflows.read", error, "probe");
    return null;
  }
}

function readWorkflowFile(workspaceRoot: string, entry: string): BrowserWorkflow | null {
  const read = readPlainWorkspaceFile(
    workspaceRoot,
    `${BROWSER_WORKFLOWS_REL_DIR}/${entry}`,
    BROWSER_WORKFLOW_MAX_BYTES
  );
  return read.ok ? parseWorkflowText(read.text) : null;
}

/**
 * The workflow step for a raw pane input event, so a user's own demonstration
 * records too. Pointer moves are not steps; a click while picking is a
 * reference pick, handled by the caller. A paste never records: the clipboard
 * may hold a secret the workflow file would keep.
 */
export function browserWorkflowStepFromUserInput(
  event: BrowserPaneUserInput
): BrowserWorkflowStep | null {
  switch (event.kind) {
    case "click":
      return { action: "click", args: { x: event.x, y: event.y } };
    case "text":
      return { action: "type", args: { text: event.text } };
    case "key":
      return {
        action: "press",
        args: { key: [...(event.modifiers ?? []), event.key].join("+") }
      };
    case "wheel":
      return { action: "scroll", args: { delta_y: event.deltaY } };
    default:
      return null;
  }
}

/**
 * Farthest a pointer may travel between press and release and still be a
 * click, in CSS px (Chromium's own drag threshold).
 * @provenance external
 */
const CLICK_SLOP_PX = 4;

/** A press and its release as one step: a click where the pointer stayed, else a drag. */
export function browserWorkflowStepFromGesture(
  down: { x: number; y: number },
  up: { x: number; y: number }
): BrowserWorkflowStep {
  if (Math.hypot(up.x - down.x, up.y - down.y) <= CLICK_SLOP_PX) {
    return { action: "click", args: { x: down.x, y: down.y } };
  }
  return { action: "drag", args: { x: down.x, y: down.y, to: { x: up.x, y: up.y } } };
}

/** The recording in progress on one pane: a named step buffer. */
export class BrowserWorkflowRecorder {
  private current: { name: string; steps: BrowserWorkflowStep[] } | null = null;
  private readonly snapshotRefs = new Map<string, StableRefTarget>();
  /** Where the pointer button went down, until its release is recorded. */
  private pressedAt: { x: number; y: number } | null = null;

  isActive(): boolean {
    return this.current !== null;
  }

  /** Begin a recording under `name`; a running recording is replaced. */
  start(name: string): void {
    this.current = { name, steps: [] };
  }

  /** Remembers what a snapshot's refs name (a scoped snapshot leaves the other refs valid); refs are read before or after `record_start`. */
  noteSnapshot(snapshot: string): void {
    for (const [ref, target] of stableTargetsByRef(snapshot)) this.snapshotRefs.set(ref, target);
  }

  /** What `ref` named in the latest snapshot; undefined when nothing stable names it. */
  stableTargetOf(ref: string): StableRefTarget | undefined {
    return this.snapshotRefs.get(ref);
  }

  /** The recording so far, left running (a save that fails keeps it for a retry). */
  peek(): { name: string; steps: BrowserWorkflowStep[] } | null {
    return this.current;
  }

  /** End the recording and hand back its steps; null when nothing was recording. */
  stop(): { name: string; steps: BrowserWorkflowStep[] } | null {
    const recorded = this.current;
    this.current = null;
    return recorded;
  }

  /** Append a step while recording; a no-op otherwise. */
  add(step: BrowserWorkflowStep): void {
    this.current?.steps.push(step);
  }

  /** Record the user's own page interaction (`browserWorkflowStepFromUserInput`) with the page it hit. */
  addUserInput(event: BrowserPaneUserInput, url: string | undefined): void {
    if (!this.current) return;
    let step: BrowserWorkflowStep | null;
    if (event.kind === "down") {
      this.pressedAt = { x: event.x, y: event.y };
      step = null;
    } else if (event.kind === "up") {
      step = this.pressedAt ? browserWorkflowStepFromGesture(this.pressedAt, event) : null;
      this.pressedAt = null;
    } else {
      step = browserWorkflowStepFromUserInput(event);
    }
    if (step) this.current.steps.push({ ...step, ...(url ? { url } : {}) });
  }
}
