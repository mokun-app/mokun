import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import type { RecoveryModeState } from "../../policy/recovery/recovery-mode.js";
import type { RunGoal } from "../../policy/run-goal-policy.js";
import type { ProviderControlBlock } from "../../../provider/history-message-sanitizer.js";

/** Facts a control may consult to decide it is resolved. Deliberately narrow —
 *  widen only with a named reason. */
export interface ControlResolutionContext {
  anchorRecoveryRequired: boolean;
  filesModifiedCount: number;
  /** Sticky RecoveryMode kind, or null after `clearRecoveryMode`. */
  activeRecoveryKind?: string | null;
  /** Current submit goal, when a control needs to retire after a goal switch. */
  runGoal?: RunGoal;
  /** Current stagnant explore streak, used by deferred explore nudges. */
  exploreOnlyTurns?: number;
}

/** One model-facing control served through the active provider renderer. */
export interface RunControlEntry {
  control: ProviderControlBlock;
  message: ProviderMessage;
  state?: RunControlState;
  signal?: import("../control-arbitration.js").ControlSignal;
  oneShot?: boolean;
  ttlTurns?: number;
  timesServed: number;
  /**
   * Turns this entry has been *eligible* to serve (survived arbitration).
   * Serve-time arbitration is non-destructive, so a control silenced by a
   * stronger recovery must not burn this clock, or it would be deleted as
   * stale without ever speaking.
   */
  turnsAlive?: number;
  /**
   * Resolved / retired — deleted on the next `withRunControls` pass.
   * Dominant recovery controls use this when the recovery condition clears
   * (write landed, anchor cleared) so they stop occupying the single
   * dominant slot.
   */
  resolved?: boolean;
  /**
   * Channel-owned resolution: evaluated by withRunControls EVERY turn (pure,
   * cheap). When it returns true the entry is retired this turn, whether or
   * not any registrar remembered to call retireRecoveryRunControl (which
   * remains as the fast path).
   */
  isResolved?: (ctx: ControlResolutionContext) => boolean;
}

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
      family?: import("../control-arbitration.js").ControlSignalKind;
    }
  | {
      kind: "text";
      summary: string;
      family?: import("../control-arbitration.js").ControlSignalKind;
    };

/** The advisory variant of a run-control state: a steer that arms no recovery contract. */
export type AdvisoryRunControl = Extract<RunControlState, { kind: "advisory" }>;
