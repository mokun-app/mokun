import type { ServingClass } from "../contracts/task-shape.js";
import type { DesignMoment, DesignMomentOutcome } from "./design-moments.js";

/**
 * One timed design moment (U1–U5 of the Design-Everywhere plan): how long the
 * user waited between an action and its visible result. The vocabulary and the
 * split by serving class are `design/design-moments.ts`; the report is
 * `replay/design-moment-report.ts`.
 */
export interface ReplayDesignMomentEventV1 {
  type: "design_moment";
  sequence: number;
  recordedAt: string;
  submitId?: string;
  moment: DesignMoment;
  /** Which kind of the moment (e.g. `undo` / `redo`); a bounded token. */
  variant?: string;
  outcome: DesignMomentOutcome;
  durationMs: number;
  servingClass?: ServingClass;
}
