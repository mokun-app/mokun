/** Which automation started a chat, as a session row carries it (runtime `sessions/session-run-origin.ts`). */

import { readOccasions, type PullRequestOccasion } from "./agent-trigger-wire.js";
import { isRecord } from "./is-record.js";

/** The pull request of a run chat. */
export interface RunPullRequest {
  number: number;
  title: string;
  occasions: PullRequestOccasion[];
}

/** Which agent started a chat and how; absent on chats the user started. */
export interface SessionRunOrigin {
  agent: string;
  /** `unknown`: a kind newer than this client; shown neutrally. */
  trigger:
    "mention" | "schedule" | "folder" | "pull_request" | "manual" | "test" | "external" | "unknown";
  /** ISO time of the occurrence a schedule run was made for. */
  scheduledFor?: string;
  /** ISO time the run started; with `scheduledFor` it tells "caught up" from "on time". */
  startedAt?: string;
  /** A preview: built-in writes were only listed. */
  dryRun?: true;
  /** Paths of the new files a folder run was started for. */
  newFiles?: string[];
  /** The pull request a run was started for, and what happened on it. */
  pullRequest?: RunPullRequest;
  /** What was typed after `@name`, or what an outside start sent. */
  extraText?: string;
}

const RUN_TRIGGERS = [
  "mention",
  "schedule",
  "folder",
  "pull_request",
  "manual",
  "test",
  "external"
];

function readRunPullRequest(value: unknown): RunPullRequest | undefined {
  if (!isRecord(value) || typeof value.number !== "number" || typeof value.title !== "string") {
    return undefined;
  }
  return { number: value.number, title: value.title, occasions: readOccasions(value.occasions) };
}

export function readRunOrigin(value: unknown): SessionRunOrigin | undefined {
  if (!isRecord(value) || typeof value.agent !== "string" || value.agent.length === 0) {
    return undefined;
  }
  if (typeof value.trigger !== "string") return undefined;
  // An origin kind this client has no wording for keeps the record, shown neutrally.
  const pullRequest = readRunPullRequest(value.pullRequest);
  const trigger = RUN_TRIGGERS.includes(value.trigger) ? value.trigger : "unknown";
  return {
    agent: value.agent,
    trigger: trigger as SessionRunOrigin["trigger"],
    ...(typeof value.scheduledFor === "string" ? { scheduledFor: value.scheduledFor } : {}),
    ...(typeof value.startedAt === "string" ? { startedAt: value.startedAt } : {}),
    ...(value.dryRun === true ? { dryRun: true as const } : {}),
    ...(Array.isArray(value.newFiles)
      ? { newFiles: value.newFiles.filter((path): path is string => typeof path === "string") }
      : {}),
    ...(pullRequest ? { pullRequest } : {}),
    ...(typeof value.extraText === "string" ? { extraText: value.extraText } : {})
  };
}
