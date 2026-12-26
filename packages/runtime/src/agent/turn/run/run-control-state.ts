import type { ControlSignalKind } from "../../../contracts/task-shape.js";
import type { RecoveryModeState } from "../../policy/recovery/recovery-mode.js";

export type RunControlState =
  | {
      kind: "recovery-mode";
      mode: RecoveryModeState;
      /**
       * Observation that justifies the recovery (router diagnosis, read count,
       * failing check). Rendered after the contract as evidence — never as a
       * second imperative.
       */
      evidence?: string;
    }
  | {
      kind: "advisory";
      summary: string;
      requiredNextAction?: string;
      allowedToolFamilies?: string[];
      forbiddenPatterns?: string[];
      exitCondition?: string;
      evidenceScope?: string;
      family?: ControlSignalKind;
    }
  | {
      kind: "text";
      summary: string;
      family?: ControlSignalKind;
    };

/** The advisory variant of a run-control state: a steer that arms no recovery contract. */
export type AdvisoryRunControl = Extract<RunControlState, { kind: "advisory" }>;
