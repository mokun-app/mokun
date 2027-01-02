/** The pull request a chat looks after: what the user chose and what was seen so far, as it is stored. */

import {
  readSessionPullRequestCare,
  writeSessionPullRequestCare
} from "../../sessions/session-pull-request-care.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { asNonEmptyString, asRecord, asRecordOrEmpty } from "../../utils/unknown-record.js";
import type { PullRequestMemory } from "./pull-request-events.js";

export interface PullRequestCareOptions {
  /** Work on failing checks. */
  fixChecks: boolean;
  /** Work on review comments. */
  answerComments: boolean;
  /** Push to the pull request's branch without asking. */
  pushWithoutAsking: boolean;
}

export interface PullRequestCare {
  number: number;
  url: string;
  /** The pull request's own branch: the only one `pushWithoutAsking` covers. */
  branch: string;
  options: PullRequestCareOptions;
  memory: PullRequestMemory;
}

export function parseCareOptions(value: unknown): PullRequestCareOptions | undefined {
  const row = asRecord(value);
  if (!row) return undefined;
  const { fixChecks, answerComments, pushWithoutAsking } = row;
  return typeof fixChecks === "boolean" &&
    typeof answerComments === "boolean" &&
    typeof pushWithoutAsking === "boolean"
    ? { fixChecks, answerComments, pushWithoutAsking }
    : undefined;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry) => typeof entry === "string") : [];
}

/** A stored memory; whatever cannot be read counts as not seen. */
export function parsePullRequestMemory(value: unknown): PullRequestMemory {
  const row = asRecordOrEmpty(value);
  const readyFor = asNonEmptyString(row.readyFor);
  return {
    commentIds: strings(row.commentIds),
    failedChecks: Object.fromEntries(
      Object.entries(asRecordOrEmpty(row.failedChecks)).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string"
      )
    ),
    stuckChecks: strings(row.stuckChecks),
    ...(readyFor ? { readyFor } : {}),
    ...(row.conflicted === true ? { conflicted: true as const } : {})
  };
}

function parseCare(json: string): PullRequestCare | undefined {
  try {
    const row = asRecord(JSON.parse(json));
    const options = parseCareOptions(row?.options);
    const url = asNonEmptyString(row?.url);
    const branch = asNonEmptyString(row?.branch);
    const number = row?.number;
    if (!options || !url || !branch || typeof number !== "number") return undefined;
    return { number, url, branch, options, memory: parsePullRequestMemory(row?.memory) };
  } catch (error) {
    noteSuppressedError("pull-request-care.parse", error, "probe");
    return undefined;
  }
}

export function loadPullRequestCare(sessionId: string): PullRequestCare | undefined {
  const json = readSessionPullRequestCare(sessionId);
  return json ? parseCare(json) : undefined;
}

/** False when the chat is not stored. */
export function savePullRequestCare(sessionId: string, care: PullRequestCare | null): boolean {
  return writeSessionPullRequestCare(sessionId, care ? JSON.stringify(care) : null);
}
