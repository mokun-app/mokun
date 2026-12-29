/**
 * The write path of a chat save: everything derivable from the in-memory
 * session (message JSON, activity keys, the row split, the transcript diff)
 * is computed against a read snapshot with no lock held; the write lock covers
 * only a generation check and the row writes. A peer runtime shares the file,
 * and its busy handler blocks its event loop for as long as we hold the lock.
 */
import type { DatabaseSync } from "node:sqlite";
import {
  getSessionRow,
  upsertSessionRow,
  withReadTx,
  withSessionTx,
  type SessionRow
} from "./session-db.js";
import {
  deleteMessagesFrom,
  selectSessionMessageCount,
  selectSessionMessageJsonAt,
  selectSessionMessageJsons,
  selectSessionMessageLayouts,
  upsertMessages,
  type SessionMessageLayout,
  type SessionMessageRow
} from "./session-db-messages.js";
import {
  messageRowsFor,
  splitMatchesRow,
  splitSessionRecord,
  toSessionRow,
  type SplitSessionRecord
} from "./session-db-record.js";
import { writeSessionPreview } from "./session-db-preview.js";
import { previewOfMessages } from "./session-preview.js";
import {
  markTranscriptStored,
  transcriptActivity,
  transcriptMessageIsStored,
  type PreparedTranscript,
  type StoredTranscript
} from "./session-prepared-messages.js";
import { restoreIndexByPosition } from "./session-restore.js";
import type { SessionData } from "./session-store.js";

/** A computed write, valid for the stored generation it was derived from. */
export interface PersistPlan {
  split: SplitSessionRecord;
  /** Message rows to write: new positions and stored positions whose row changed. */
  rows: SessionMessageRow[];
  /** Stored rows from this position on are gone from the transcript; null = none. */
  truncateFrom: number | null;
  /** The whole transcript as it will be stored. */
  transcript: PreparedTranscript;
  /** The list row's preview line, derived from the transcript (`session-preview.ts`). */
  preview: string | null;
}

/** Names one stored state of a chat: every write changes it, a deleted and re-created chat included. */
export function generationOf(row: SessionRow): string {
  return `${row.rev}:${row.createdAt}:${row.byteSize}`;
}

/**
 * A few differing messages are read by key; more than this, the whole transcript is cheaper.
 * @provenance design
 */
const KEYED_READS = 16;

/** Row and stored transcript as of the current transaction. */
export function readStoredTranscriptIn(db: DatabaseSync, id: string): StoredTranscript | undefined {
  const row = getSessionRow(db, id);
  if (!row) return undefined;
  let jsons: string[] | undefined;
  let keyedReads = 0;
  const all = () => (jsons ??= selectSessionMessageJsons(db, id));
  return {
    row,
    origin: { db, sessionId: id, generation: generationOf(row) },
    count: selectSessionMessageCount(db, id),
    jsons: all,
    jsonAt: (seq) => {
      if (jsons || keyedReads >= KEYED_READS) return all()[seq];
      keyedReads += 1;
      return selectSessionMessageJsonAt(db, id, seq);
    },
    layoutsFrom: (seq) => selectSessionMessageLayouts(db, id, seq)
  };
}

/** First position where the new transcript and the stored one differ; null when identical. */
function firstDivergence(
  transcript: PreparedTranscript,
  stored: StoredTranscript | undefined
): number | null {
  const storedCount = stored?.count ?? 0;
  const total = transcript.messageJsons.length;
  const shared = Math.min(storedCount, total);
  for (let index = 0; stored && index < shared; index += 1) {
    if (transcriptMessageIsStored(transcript, stored, index)) continue;
    if (stored.jsonAt(index) !== transcript.messageJsons[index]) return index;
  }
  return storedCount === total ? null : shared;
}

function sameLayout(layout: SessionMessageLayout | undefined, row: SessionMessageRow): boolean {
  return (
    layout !== undefined &&
    layout.seq === row.seq &&
    layout.restoreIndex === row.restoreIndex &&
    layout.orderValue === row.orderValue &&
    layout.role === row.role &&
    layout.createdAt === row.createdAt
  );
}

/**
 * The rows from `from` on that the database does not hold yet: appended
 * positions and stored ones whose index columns or JSON differ. An edit
 * writes the edited rows, not every row behind it.
 */
function rowsToWrite(
  data: SessionData,
  transcript: PreparedTranscript,
  stored: StoredTranscript | undefined,
  from: number
): SessionMessageRow[] {
  const rows = messageRowsFor(
    data.messages,
    transcript.messageJsons,
    from,
    restoreIndexByPosition(data.messages)
  );
  if (!stored || from >= stored.count) return rows;
  const layouts = stored.layoutsFrom(from);
  return rows.filter(
    (row, index) =>
      row.seq >= stored.count ||
      !sameLayout(layouts[index], row) ||
      !(
        transcriptMessageIsStored(transcript, stored, row.seq) ||
        stored.jsonAt(row.seq) === row.json
      )
  );
}

/**
 * Plan the write of `data` over what is `stored`: the row-diff of the
 * transcript and the row split. Null when the row already carries exactly this.
 * `keys` are the transcript's activity keys when the caller already has them.
 */
export function planPersist(
  data: SessionData,
  transcript: PreparedTranscript,
  stored: StoredTranscript | undefined,
  keys: string[] = transcriptActivity(transcript, stored).keys
): PersistPlan | null {
  const { messageJsons } = transcript;
  const split = splitSessionRecord(data, messageJsons, keys);
  const divergence = firstDivergence(transcript, stored);
  if (stored && divergence === null && splitMatchesRow(stored.row, split)) return null;
  const rows = divergence === null ? [] : rowsToWrite(data, transcript, stored, divergence);
  const truncateFrom = stored && stored.count > messageJsons.length ? messageJsons.length : null;
  return { split, rows, truncateFrom, transcript, preview: previewOfMessages(data.messages) };
}

/**
 * True when `current` is the row `seen` was read from. Every write bumps
 * `rev`; `createdAt` and `byteSize` tell a deleted-and-recreated chat apart.
 */
function sameGeneration(current: SessionRow | undefined, seen: SessionRow | undefined): boolean {
  if (!current || !seen) return current === seen;
  return (
    current.rev === seen.rev &&
    current.createdAt === seen.createdAt &&
    current.byteSize === seen.byteSize
  );
}

/** The row a committed plan left behind, with the transcript it stored. */
interface AppliedPlan {
  transcript: PreparedTranscript;
  row: SessionRow | undefined;
}

function applyPlan(db: DatabaseSync, plan: PersistPlan): AppliedPlan {
  const { split } = plan;
  upsertSessionRow(db, toSessionRow(split.id, split, 1));
  if (plan.truncateFrom !== null) deleteMessagesFrom(db, split.id, plan.truncateFrom);
  upsertMessages(db, split.id, plan.rows);
  writeSessionPreview(db, split.id, plan.preview);
  return { transcript: plan.transcript, row: getSessionRow(db, split.id) };
}

/**
 * Planning from a snapshot that goes stale this often is given up on: the last plan runs under the lock.
 * @provenance cap
 */
const SNAPSHOT_ATTEMPTS = 3;

/**
 * Plan a write of chat `id` from a lock-free read snapshot, then take the
 * write lock and apply it. If a peer wrote the chat in between, plan again
 * from a fresh snapshot; only after repeated misses is the plan made under
 * the lock, so a busy chat still converges. `makePlan` can therefore run
 * several times and must not have side effects beyond the plan; it returns
 * null for "nothing to write", which also needs no lock. True when a write
 * happened.
 */
export function writePlanned(
  db: DatabaseSync,
  id: string,
  makePlan: (stored: StoredTranscript | undefined) => PersistPlan | null
): boolean {
  let applied: AppliedPlan | null | undefined;
  for (let attempt = 0; attempt < SNAPSHOT_ATTEMPTS && applied === undefined; attempt += 1) {
    const seen = withReadTx(db, () => readStoredTranscriptIn(db, id));
    const plan = makePlan(seen);
    if (!plan) return false;
    applied = withSessionTx(db, () =>
      sameGeneration(getSessionRow(db, id), seen?.row) ? applyPlan(db, plan) : undefined
    );
  }
  applied ??= withSessionTx(db, () => {
    const plan = makePlan(readStoredTranscriptIn(db, id));
    return plan ? applyPlan(db, plan) : null;
  });
  if (!applied) return false;
  // Remembered only once the transaction committed.
  if (applied.row) {
    markTranscriptStored(applied.transcript, {
      db,
      sessionId: id,
      generation: generationOf(applied.row)
    });
  }
  return true;
}
