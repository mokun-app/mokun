/**
 * Run origin — which agent started a chat and how, whether `mokun exec` did,
 * plus when the user first opened it. Metadata on the persisted session like
 * filing: it never touches the transcript and never bumps `updatedAt`. Absent on every chat the user
 * started themselves (and on every record written before agents existed).
 */
import {
  PULL_REQUEST_OCCASIONS,
  type PullRequestOccasion
} from "../contracts/pull-request-occasion.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";

export const SESSION_RUN_TRIGGERS = [
  "mention",
  "schedule",
  "folder",
  "pull_request",
  "manual",
  "test",
  "external"
] as const;

export type SessionRunTrigger = (typeof SESSION_RUN_TRIGGERS)[number];

/**
 * New-file paths an origin keeps: it travels on every row of the session list.
 * @provenance cap
 */
const ORIGIN_MAX_NEW_FILES = 200;

export interface SessionRunPullRequest {
  number: number;
  url: string;
  title: string;
  occasions: PullRequestOccasion[];
}

export interface SessionRunOrigin {
  agent: string;
  trigger: SessionRunTrigger;
  /** ISO time of the occurrence a schedule run was made for. */
  scheduledFor?: string;
  /** ISO time the run started; with `scheduledFor` a client can tell "caught up" from "on time". */
  startedAt?: string;
  /** A preview: built-in writes were only listed. */
  dryRun?: true;
  /** Paths of the new files a folder run was started for, as the run request carried them. */
  newFiles?: string[];
  /** The pull request a run was started for, and what happened on it. */
  pullRequest?: SessionRunPullRequest;
  /** What was typed after `@name`, or what an `external` start sent; outside content, shown only. */
  extraText?: string;
}

/** Where a chat came from when it was imported from another assistant; absent on a native chat. */
export interface SessionImportedFrom {
  /** The source assistant (`ImportApp`). */
  app: string;
  /** The import batch that wrote the chat (`import/import-ledger.ts`). */
  batchId: string;
}

export interface SessionRunFields {
  origin?: SessionRunOrigin;
  /** Metadata like filing: clients read it to show an imported chat without a composer. */
  importedFrom?: SessionImportedFrom;
  /** Started by `mokun exec`, with nobody at the screen. */
  headless?: true;
  /** ISO time the user first focused a run or headless chat; absent = never opened. */
  openedAt?: string;
}

function isoString(value: unknown): string | undefined {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : undefined;
}

function pathList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string" && entry.length > 0)
    .slice(0, ORIGIN_MAX_NEW_FILES);
}

function pullRequestOf(value: unknown): SessionRunPullRequest | undefined {
  const row = asRecord(value);
  if (!row || typeof row.number !== "number") return undefined;
  if (typeof row.url !== "string" || typeof row.title !== "string") return undefined;
  const named: unknown[] = Array.isArray(row.occasions) ? row.occasions : [];
  const occasions = PULL_REQUEST_OCCASIONS.filter((occasion) => named.includes(occasion));
  return { number: row.number, url: row.url, title: row.title, occasions };
}

/** A well-formed origin or undefined (garbage reads as "not a run chat"). */
export function readSessionRunOriginValue(value: unknown): SessionRunOrigin | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const { agent, trigger } = record;
  if (typeof agent !== "string" || !agent) return undefined;
  if (!SESSION_RUN_TRIGGERS.includes(trigger as SessionRunTrigger)) return undefined;
  const scheduledFor = isoString(record.scheduledFor);
  const startedAt = isoString(record.startedAt);
  const newFiles = pathList(record.newFiles);
  const pullRequest = pullRequestOf(record.pullRequest);
  const extraText = typeof record.extraText === "string" ? record.extraText.trim() : "";
  return {
    agent,
    trigger: trigger as SessionRunTrigger,
    ...(scheduledFor ? { scheduledFor } : {}),
    ...(startedAt ? { startedAt } : {}),
    ...(record.dryRun === true ? { dryRun: true as const } : {}),
    ...(newFiles.length > 0 ? { newFiles } : {}),
    ...(pullRequest ? { pullRequest } : {}),
    ...(extraText ? { extraText } : {})
  };
}

/** A well-formed imported-from marker or undefined. */
export function readSessionImportedFrom(value: unknown): SessionImportedFrom | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const { app, batchId } = record;
  if (typeof app !== "string" || !app || typeof batchId !== "string" || !batchId) return undefined;
  return { app, batchId };
}

/** Normalized run fields of a persisted record. */
export function readSessionRunOrigin(record: unknown): SessionRunFields {
  const obj = asRecord(record);
  if (!obj) return {};
  const origin = readSessionRunOriginValue(obj.origin);
  const openedAt = isoString(obj.openedAt);
  const importedFrom = readSessionImportedFrom(obj.importedFrom);
  return {
    ...(origin ? { origin } : {}),
    ...(openedAt ? { openedAt } : {}),
    ...(importedFrom ? { importedFrom } : {}),
    ...(obj.headless === true ? { headless: true as const } : {})
  };
}

function parseColumn(json: string | null): unknown {
  if (!json) return undefined;
  try {
    return JSON.parse(json);
  } catch (error) {
    noteSuppressedError("session-run-origin.columns", error, "probe");
    return undefined;
  }
}

/** Same, from the `sessions` list columns (`origin_json`, `opened_at`, `imported_from_json`, `headless`). */
export function readSessionRunOriginColumns(row: {
  originJson: string | null;
  openedAt: string | null;
  importedFromJson?: string | null;
  headless?: number | null;
}): SessionRunFields {
  return readSessionRunOrigin({
    origin: parseColumn(row.originJson),
    openedAt: row.openedAt,
    importedFrom: parseColumn(row.importedFromJson ?? null),
    headless: row.headless === 1
  });
}

/** Run fields to persist on a save: the existing ones survive every flush. */
export function carrySessionRunOrigin(existing: unknown): SessionRunFields {
  return readSessionRunOrigin(existing);
}

/** Mark a stored chat as a run of `origin`. False when the chat is not stored or the origin is malformed. */
export function applySessionRunOrigin(data: SessionRunFields, origin: SessionRunOrigin): boolean {
  const next = readSessionRunOriginValue(origin);
  if (!next) return false;
  if (JSON.stringify(data.origin) === JSON.stringify(next)) return false;
  data.origin = next;
  return true;
}

/** First-open stamp of a run or headless chat; true only when it changed. */
export function applySessionOpened(data: SessionRunFields, now: Date): boolean {
  if ((!data.origin && !data.headless) || data.openedAt) return false;
  data.openedAt = now.toISOString();
  return true;
}
