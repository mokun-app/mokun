import {
  readTurnStep,
  readTurnTodo,
  type ChatStepView,
  type TurnTodoView
} from "./presentation-step.js";
import { optionalString } from "./presentation-vocabulary.js";
import { isRecord } from "./is-record.js";

export interface TurnFilesChangedFileView {
  path: string;
  displayName: string;
  additions: number;
  deletions: number;
}

export interface TurnFilesChangedView {
  files: TurnFilesChangedFileView[];
  totalAdditions: number;
  totalDeletions: number;
}

export interface TurnGroupChipView {
  /** Catalog key of the chip's phrase; the client keys on it only for the running thinking chip. */
  phrase: { key: string };
  text: string;
  failed?: boolean;
}

/** Runtime `TurnRunRound`: one edit → check round of a run. */
export interface TurnRunRoundView {
  stepIds: string[];
  edits: number;
  lookups: number;
  checks: number;
  retries: number;
  thoughts: number;
  checked: boolean;
  checkMs?: number;
}

/** Runtime `TurnGroupRun`: an edit → check loop on one file, drawn as one rail row. */
export interface TurnGroupRunView {
  id: string;
  stepIds: string[];
  targetPath: string;
  targetLabel: string;
  title: string;
  rounds: TurnRunRoundView[];
}

/** Runtime `TurnGroup`: a run of non-answer steps, with its header already localized. */
export interface TurnGroupView {
  id: string;
  stepIds: string[];
  collapses: boolean;
  headlineText?: string;
  chips: TurnGroupChipView[];
  runs?: TurnGroupRunView[];
  recoveredStepIds?: string[];
  /** The run was stopped in the group's last step: its work is not done. */
  stopped?: boolean;
  todo?: TurnTodoView;
}

/** Runtime `TurnDeliverableFile`: one created-file card under the answer. */
export interface TurnDeliverableFileView {
  path: string;
  displayName: string;
  kind: "html" | "pdf" | "document" | "presentation" | "spreadsheet" | "image" | "archive";
}

export interface TurnPresentationView {
  turnId: string;
  steps: ChatStepView[];
  startedAt: number;
  collapseSummary?: string;
  groups?: TurnGroupView[];
  filesChanged?: TurnFilesChangedView;
  deliverableFiles?: TurnDeliverableFileView[];
  bodiesDeferred?: boolean;
}

const DELIVERABLE_KINDS: ReadonlySet<string> = new Set([
  "html",
  "pdf",
  "document",
  "presentation",
  "spreadsheet",
  "image",
  "archive"
]);

/** A malformed entry is dropped on its own: the other cards still show. */
function readDeliverableFiles(value: unknown): TurnDeliverableFileView[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const files: TurnDeliverableFileView[] = [];
  for (const raw of value) {
    if (!isRecord(raw) || typeof raw.path !== "string" || typeof raw.displayName !== "string") {
      continue;
    }
    if (typeof raw.kind !== "string" || !DELIVERABLE_KINDS.has(raw.kind)) continue;
    files.push({
      path: raw.path,
      displayName: raw.displayName,
      kind: raw.kind as TurnDeliverableFileView["kind"]
    });
  }
  return files.length > 0 ? files : undefined;
}

function readFilesChanged(value: unknown): TurnFilesChangedView | undefined {
  if (!isRecord(value) || !Array.isArray(value.files)) return undefined;
  const files: TurnFilesChangedFileView[] = [];
  for (const file of value.files) {
    if (!isRecord(file)) return undefined;
    if (typeof file.path !== "string" || typeof file.displayName !== "string") return undefined;
    if (typeof file.additions !== "number" || typeof file.deletions !== "number") return undefined;
    files.push({
      path: file.path,
      displayName: file.displayName,
      additions: file.additions,
      deletions: file.deletions
    });
  }
  if (typeof value.totalAdditions !== "number" || typeof value.totalDeletions !== "number") {
    return undefined;
  }
  return { files, totalAdditions: value.totalAdditions, totalDeletions: value.totalDeletions };
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function readRound(raw: unknown): TurnRunRoundView | null {
  if (!isRecord(raw) || !isStringList(raw.stepIds) || typeof raw.checked !== "boolean") return null;
  const counts = [raw.edits, raw.lookups, raw.checks, raw.retries, raw.thoughts];
  if (!counts.every((count) => typeof count === "number")) return null;
  const [edits, lookups, checks, retries, thoughts] = counts as number[];
  return {
    stepIds: raw.stepIds,
    edits: edits!,
    lookups: lookups!,
    checks: checks!,
    retries: retries!,
    thoughts: thoughts!,
    checked: raw.checked,
    ...(typeof raw.checkMs === "number" ? { checkMs: raw.checkMs } : {})
  };
}

/** A malformed run is dropped on its own: the group's steps stay plain rows. */
function readRuns(value: unknown): TurnGroupRunView[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const runs: TurnGroupRunView[] = [];
  for (const raw of value) {
    if (!isRecord(raw) || typeof raw.id !== "string" || !isStringList(raw.stepIds)) continue;
    if (typeof raw.targetPath !== "string" || typeof raw.targetLabel !== "string") continue;
    if (typeof raw.title !== "string" || !Array.isArray(raw.rounds)) continue;
    const rounds = raw.rounds.map(readRound);
    if (rounds.some((round) => round === null)) continue;
    runs.push({
      id: raw.id,
      stepIds: raw.stepIds,
      targetPath: raw.targetPath,
      targetLabel: raw.targetLabel,
      title: raw.title,
      rounds: rounds as TurnRunRoundView[]
    });
  }
  return runs.length > 0 ? runs : undefined;
}

/** A malformed group drops the whole list: groups are all-or-nothing, a half list would hide steps. */
export function readTurnGroups(value: unknown): TurnGroupView[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const groups: TurnGroupView[] = [];
  for (const raw of value) {
    if (!isRecord(raw) || typeof raw.id !== "string" || typeof raw.collapses !== "boolean") {
      return undefined;
    }
    if (!Array.isArray(raw.stepIds) || !raw.stepIds.every((id) => typeof id === "string")) {
      return undefined;
    }
    if (!Array.isArray(raw.chips)) return undefined;
    const chips: TurnGroupChipView[] = [];
    for (const chip of raw.chips) {
      if (!isRecord(chip) || typeof chip.text !== "string") return undefined;
      if (!isRecord(chip.phrase) || typeof chip.phrase.key !== "string") return undefined;
      chips.push({
        phrase: { key: chip.phrase.key },
        text: chip.text,
        ...(chip.failed === true ? { failed: true } : {})
      });
    }
    const headlineText = optionalString(raw.headlineText);
    const runs = readRuns(raw.runs);
    const todo = readTurnTodo(raw.todo);
    groups.push({
      id: raw.id,
      stepIds: raw.stepIds as string[],
      collapses: raw.collapses,
      ...(headlineText ? { headlineText } : {}),
      chips,
      ...(runs ? { runs } : {}),
      ...(isStringList(raw.recoveredStepIds) && raw.recoveredStepIds.length > 0
        ? { recoveredStepIds: raw.recoveredStepIds }
        : {}),
      ...(raw.stopped === true ? { stopped: true } : {}),
      ...(todo ? { todo } : {})
    });
  }
  return groups;
}

const stepsByWire = new WeakMap<object, ChatStepView | null>();

/** A step keeps its parsed identity while its wire object does, so memoized step rows skip when a sibling step changes. */
function readCachedTurnStep(value: unknown): ChatStepView | null {
  if (typeof value !== "object" || value === null) return readTurnStep(value);
  const cached = stepsByWire.get(value);
  if (cached !== undefined) return cached;
  const parsed = readTurnStep(value);
  stepsByWire.set(value, parsed);
  return parsed;
}

function parseTurnPresentation(value: unknown): TurnPresentationView | null {
  if (!isRecord(value)) return null;
  if (typeof value.turnId !== "string" || value.turnId.length === 0) return null;
  if (!Array.isArray(value.steps)) return null;
  const steps: ChatStepView[] = [];
  for (const step of value.steps) {
    const parsed = readCachedTurnStep(step);
    if (!parsed) return null;
    steps.push(parsed);
  }
  const turn: TurnPresentationView = {
    turnId: value.turnId,
    steps,
    startedAt: typeof value.startedAt === "number" ? value.startedAt : 0
  };
  const summary = optionalString(value.collapseSummary);
  if (summary !== undefined) turn.collapseSummary = summary;
  const groups = readTurnGroups(value.groups);
  if (groups) turn.groups = groups;
  const filesChanged =
    value.filesChanged === undefined ? undefined : readFilesChanged(value.filesChanged);
  if (value.filesChanged !== undefined && filesChanged === undefined) return null;
  if (filesChanged) turn.filesChanged = filesChanged;
  const deliverableFiles = readDeliverableFiles(value.deliverableFiles);
  if (deliverableFiles) turn.deliverableFiles = deliverableFiles;
  if (value.bodiesDeferred === true) turn.bodiesDeferred = true;
  return turn;
}

const turnsByWire = new WeakMap<object, TurnPresentationView | null>();

/**
 * `parseTurnPresentation` memoized per wire object, the way
 * `readCachedChatMessage` does for messages: the reducer keeps the identity of
 * an unchanged rail, so its parsed view keeps identity too and every consumer
 * keyed on it (memoized rail, derived segments) skips. Wire objects are
 * immutable; the result must not be mutated.
 */
export function readTurnPresentation(value: unknown): TurnPresentationView | null {
  if (typeof value !== "object" || value === null) return parseTurnPresentation(value);
  const cached = turnsByWire.get(value);
  if (cached !== undefined) return cached;
  const parsed = parseTurnPresentation(value);
  turnsByWire.set(value, parsed);
  return parsed;
}
