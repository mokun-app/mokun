/**
 * What the last submit is about, for the client's playful copy around it —
 * the composer's empty-field placeholder and the "working…" status line pick
 * their phrase pool by it (clients own the phrases; the runtime owns the
 * reading). Read from the submit's `TaskHarnessContext`: act class, web
 * intent and deliverable family come from structure and the calibrated
 * contrastive views, so the topic is the same in every language. Clients never
 * classify the user's words for it; no topic means the surface's general pool.
 */

import type { UserActClass } from "../../contracts/task-shape.js";
import type { SubmitTopic } from "../../contracts/agent-state.js";

/** The fields of a submit's task context the topic is read from. */
export interface SubmitTopicFacts {
  actClass: UserActClass;
  webIntent: string;
  deliverableFamily?: string | undefined;
}

export function submitTopicOf(context: SubmitTopicFacts): SubmitTopic | undefined {
  if (context.actClass === "bug_report") return "bug";
  if (context.deliverableFamily === "dashboard") return "data";
  if (context.deliverableFamily !== undefined) return "plan";
  if (context.webIntent !== "none") return "research";
  if (context.actClass === "ask") return "explain";
  return undefined;
}

export type { SubmitTopic };
