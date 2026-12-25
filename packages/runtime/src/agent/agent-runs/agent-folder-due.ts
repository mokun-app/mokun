// ── Due folder files ────────────────────────────────────────────────────────
// What a folder trigger does with a file that arrived: note it in the ledger as
// due, wait until its size and mtime hold still, hand the stable ones to one
// run, and retry what a busy or blocked agent could not take. The watcher and
// the diagnostics stay in `agent-folder-triggers.ts`.
import { dueStep, fileIsStable, retryDelayMs } from "./due-policy.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

import { fileSignature } from "./agent-folder-scan.js";
import type { AgentRunRequest, AgentRunStart } from "./agent-run-start.js";
import type { AgentRunLedger } from "./agent-run-ledger.js";
import type { DueKey, DueOccurrence } from "./agent-run-ledger-due.js";
import type { FileSignature } from "./agent-run-ledger-bookkeeping.js";
import type { ScheduledAgent } from "./agent-scheduler.js";

export type FolderLedger = Pick<
  AgentRunLedger,
  | "batch"
  | "dueOccurrences"
  | "failedDue"
  | "handOverFiles"
  | "hasFolderBaseline"
  | "isSeen"
  | "markSeen"
  | "noteDueFile"
  | "recordFolderBaseline"
  | "settleDue"
>;

/** One folder trigger as the due logic sees it. */
export interface FolderTarget {
  agent: ScheduledAgent;
  projectRoot: string;
  folder: string;
  /** `folderTriggerKey` of the trigger. */
  key: string;
}

const idOf = (target: FolderTarget): Omit<DueKey, "target"> => ({
  projectRoot: target.projectRoot,
  agent: target.agent.entry.name,
  triggerKey: target.key
});

const rowKey = (target: FolderTarget, file: string): DueKey => ({ ...idOf(target), target: file });

/** Notes files the watcher or a scan saw: new or changed ones are due, handled and vanished ones are not. */
export function noteFiles(
  ledger: FolderLedger,
  target: FolderTarget,
  files: Iterable<string>,
  now: number
): void {
  ledger.batch(() => {
    for (const file of files) {
      const sig = fileSignature(file);
      if (!sig || ledger.isSeen(target.key, file, sig)) ledger.settleDue([rowKey(target, file)]);
      else ledger.noteDueFile({ ...idOf(target), file }, sig, now);
    }
  });
}

/** A paused agent drops its files: they count as seen, so neither a rescan nor a resume brings them back. */
export function forgetFiles(
  ledger: FolderLedger,
  target: FolderTarget,
  files: Iterable<string>
): void {
  ledger.batch(() => {
    const dropped: Array<readonly [string, FileSignature]> = [];
    for (const file of files) {
      const sig = fileSignature(file);
      if (sig) dropped.push([file, sig]);
      ledger.settleDue([rowKey(target, file)]);
    }
    ledger.markSeen(target.key, dropped);
  });
}

/**
 * A watcher that just started looks at what is in the folder. The first time
 * the ledger sees the trigger, nothing there is taken; afterwards the files
 * that came while no runtime watched are due.
 */
export function enrollFolder(
  ledger: FolderLedger,
  target: FolderTarget,
  files: readonly string[],
  options: { paused: boolean; now: number }
): void {
  if (!ledger.hasFolderBaseline(target.key)) {
    const existing = files.flatMap((file) => {
      const sig = fileSignature(file);
      return sig ? [[file, sig] as const] : [];
    });
    if (ledger.recordFolderBaseline(target.key, existing, options.now)) return;
  }
  if (options.paused) forgetFiles(ledger, target, files);
  else noteFiles(ledger, target, files, options.now);
}

export interface FolderPassDeps {
  ledger: FolderLedger;
  startRun(request: AgentRunRequest): Promise<AgentRunStart>;
}

export interface FolderPass {
  /** A run took files. */
  started: boolean;
  /** Some file was still changing; look again after a settle window. */
  unstable: boolean;
}

/** The ready rows: stable, and (unless forced) past their retry wait. Changed ones restart their clock. */
function readyRows(
  deps: FolderPassDeps,
  target: FolderTarget,
  rows: readonly DueOccurrence[],
  options: { force: boolean; now: number }
): { ready: DueOccurrence[]; unstable: boolean } {
  const { ledger } = deps;
  const ready: DueOccurrence[] = [];
  let unstable = false;
  for (const row of rows) {
    const sig = fileSignature(row.target);
    if (!sig || ledger.isSeen(target.key, row.target, sig)) {
      ledger.settleDue([row]);
    } else if (!row.file || row.file.size !== sig.size || row.file.mtimeMs !== sig.mtimeMs) {
      ledger.noteDueFile({ ...idOf(target), file: row.target }, sig, options.now);
      unstable = true;
    } else if (!fileIsStable(row.file, sig, options.now)) {
      unstable = true;
    } else if (options.force || row.nextAttemptAt <= options.now) {
      ready.push(row);
    }
  }
  return { ready, unstable };
}

/** One pass: the stable, due files of the trigger go to one run. */
export async function serveFolderPass(
  deps: FolderPassDeps,
  target: FolderTarget,
  options: { force: boolean; now: number }
): Promise<FolderPass> {
  const { ledger } = deps;
  const rows = ledger.dueOccurrences({ kind: "folder", triggerKey: target.key });
  const { ready, unstable } = readyRows(deps, target, rows, options);
  if (ready.length === 0) return { started: false, unstable };
  let answer: AgentRunStart | undefined;
  try {
    answer = await deps.startRun({
      entry: target.agent.entry,
      project: target.agent.project,
      kind: "folder",
      files: ready.map((row) => row.target).sort(),
      readFolders: [target.folder]
    });
  } catch (error) {
    noteSuppressedError("agent-folder-triggers.start", error, "best-effort");
  }
  const step = answer
    ? dueStep(answer, false)
    : ({ action: "retry", reason: "start_failed" } as const);
  if (step.action === "retry") {
    const wait = retryDelayMs(Math.max(...ready.map((row) => row.attempts)) + 1);
    ledger.failedDue(ready, { nextAttemptAt: options.now + wait, reason: step.reason });
    return { started: false, unstable };
  }
  const taken = ready.map(
    (row) => [row.target, { size: row.file!.size, mtimeMs: row.file!.mtimeMs }] as const
  );
  ledger.handOverFiles(idOf(target), taken);
  // A file that changed while the run was starting is due again with its new signature.
  noteFiles(
    ledger,
    target,
    ready.map((row) => row.target),
    Date.now()
  );
  return { started: true, unstable };
}
