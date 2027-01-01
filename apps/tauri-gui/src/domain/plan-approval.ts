/** A plan awaiting approval: the steps it can leave out, and the answer to it. */

import { isRecord } from "./is-record.js";

/** One step of the plan (runtime `contracts/store-message.ts`). */
export interface PlanStepView {
  id: string;
  title: string;
}

export function readPlanSteps(value: unknown): PlanStepView[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((step) =>
    isRecord(step) && typeof step.id === "string" && typeof step.title === "string"
      ? [{ id: step.id, title: step.title }]
      : []
  );
}

export interface PlanApprovalAnswer {
  /** The marked plan turn being answered; the runtime refuses a newer plan's stale card. */
  messageId?: string;
  decision: "approve" | "request_changes";
  feedback?: string;
  /** The steps an approval leaves out. */
  leaveOut?: string[];
}
