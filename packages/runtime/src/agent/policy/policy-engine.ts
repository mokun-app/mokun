import { getGuardDefinition } from "./guard-registry.js";
import type {
  GuardDecision,
  GuardIncident,
  GuardRemedy,
  GuardVerdict,
  PermissionRequest
} from "./types.js";
import type { SteeringVerbosity } from "../../models/model-runtime-profile.js";
import { recordIntervention } from "../intervention-telemetry.js";
import { resolveEffectiveGuardTier, type GuardEvidenceContext } from "../harness-strictness.js";
import type { ServingClass } from "../task-harness-types.js";
import {
  formatSteeringGuidance,
  renderRefusalForVerdict,
  type PolicyRefusal
} from "../steering-render.js";

/**
 * Identical rejections of the same `[guardId, subject]` before a non-security
 * sticky recoverable block grants its single exit lane. Three says "the model
 * has now tried and been refused three times"; security guards stay armed.
 */
const STICKY_EXIT_LANE_AFTER = 3;

export interface GuardEvaluationContext {
  servingClass?: ServingClass;
  evidence?: GuardEvidenceContext;
}

export interface GuardEvaluationInput {
  guardId: string;
  subject: string;
  refusal: PolicyRefusal;
  remedy?: GuardRemedy;
  permission?: PermissionRequest;
  context?: GuardEvaluationContext;
  /**
   * Identity of the evidence that justified this block. Same
   * `[guardId, subject]` with a *changed* fingerprint is a new situation
   * (count resets). Omitted → `remedy.description`. Sticky thrash brakes
   * ignore this and keep counting by subject only.
   */
  evidenceKey?: string;
  /**
   * Per-detection strictness when the same guard owns both an adaptive generic
   * case and an evidence-authoritative case. This changes neither the registry
   * default nor the concern owner; it only supplies the live evidence class.
   */
  strictnessOverride?: import("./types.js").StrictnessClass;
}

export class HarnessPolicyEngine {
  private readonly recoverableBlocks = new Map<string, number>();
  /** Last evidence fingerprint per `[guardId, subject]` (non-sticky). */
  private readonly recoverableEvidence = new Map<string, string>();
  /** `[guardId, subject]` keys that already spent their one sticky exit lane. */
  private readonly stickyExitLanesUsed = new Set<string>();
  private readonly emittedNudges = new Set<string>();
  /** Steer ladder: steer emissions per guard before local-serving escalation. */
  private readonly steerEmissions = new Map<string, number>();
  private readonly incidentLog: GuardIncident[] = [];
  private steering: SteeringVerbosity = "verbose";

  constructor(private readonly onDecision?: (decision: GuardDecision) => void) {}

  /** Adapt steer/nudge verbosity from ModelRuntimeProfile. */
  setSteering(steering: SteeringVerbosity): void {
    this.steering = steering;
  }

  /** Current steering verbosity — run-control render reads this. */
  getSteering(): SteeringVerbosity {
    return this.steering;
  }

  evaluate(input: GuardEvaluationInput): GuardDecision {
    const definition = getGuardDefinition(input.guardId);
    const key = JSON.stringify([input.guardId, input.subject]);
    const servingClass = input.context?.servingClass ?? "local_fragile";
    const evidence = input.context?.evidence;
    const steerCount = this.steerEmissions.get(input.guardId) ?? 0;
    const effectiveTier = resolveEffectiveGuardTier({
      definition,
      servingClass,
      ...(evidence ? { evidence } : {}),
      steerEmissions: steerCount,
      ...(input.strictnessOverride ? { strictnessOverride: input.strictnessOverride } : {})
    });
    if (effectiveTier === null) {
      const pass: GuardDecision = {
        guardId: input.guardId,
        subject: input.subject,
        configuredTier: definition.tier,
        verdict: { kind: "pass" }
      };
      this.onDecision?.(pass);
      return pass;
    }
    const guidanceNote = formatSteeringGuidance(
      renderRefusalForVerdict("steer", input.refusal),
      this.steering
    );
    const note = renderRefusalForVerdict("deny", input.refusal);
    let verdict: GuardVerdict;
    let incident: GuardIncident | undefined;

    switch (effectiveTier) {
      case "deny":
        verdict = { kind: "deny", reason: note };
        break;
      case "await_authorization":
        verdict = {
          kind: "await_authorization",
          request: input.permission ?? { reason: note }
        };
        break;
      case "nudge":
        if (this.emittedNudges.has(key)) verdict = { kind: "pass" };
        else {
          this.emittedNudges.add(key);
          verdict = { kind: "nudge", systemNote: guidanceNote };
        }
        break;
      case "recoverable_block": {
        if (!input.remedy?.verifiable()) {
          incident = this.incident(input, "unverifiable_remedy");
          verdict = { kind: "steer", note: guidanceNote };
          break;
        }
        if (!definition.stickyRecoverable) {
          const fingerprint = input.evidenceKey ?? input.remedy.description;
          const last = this.recoverableEvidence.get(key);
          if (last !== undefined && last !== fingerprint) {
            this.recoverableBlocks.set(key, 0);
          }
          this.recoverableEvidence.set(key, fingerprint);
        }
        const count = (this.recoverableBlocks.get(key) ?? 0) + 1;
        this.recoverableBlocks.set(key, count);
        if (count > 1 && !definition.stickyRecoverable) {
          incident = this.incident(input, "repeated_recoverable_block");
          verdict = { kind: "steer", note: guidanceNote };
        } else if (
          definition.stickyRecoverable &&
          definition.strictnessClass !== "universal" &&
          count > STICKY_EXIT_LANE_AFTER &&
          !this.stickyExitLanesUsed.has(key)
        ) {
          // The third stage between sticky and non-sticky.
          //
          // Sticky recoverable blocks keep their thrash brake; evidence-based demotion
          // is the non-sticky path.
          // Only non-security guards get the one guidance occurrence. Universal
          // security guards never enter this lane, even when sticky.
          this.stickyExitLanesUsed.add(key);
          incident = this.incident(input, "sticky_exit_lane_granted");
          verdict = { kind: "steer", note: guidanceNote };
        } else {
          verdict = { kind: "recoverable_block", reason: note, remedy: input.remedy };
        }
        break;
      }
      case "steer":
        if (definition.tier === "recoverable_block" && input.remedy && !input.remedy.verifiable()) {
          incident = this.incident(input, "unverifiable_remedy");
        }
        verdict = { kind: "steer", note: guidanceNote };
        break;
    }

    if (verdict.kind === "steer" || verdict.kind === "nudge") {
      this.steerEmissions.set(input.guardId, steerCount + 1);
    }

    if (verdict.kind !== "pass") {
      recordIntervention({ guardId: input.guardId });
    }

    const decision: GuardDecision = {
      guardId: input.guardId,
      subject: input.subject,
      configuredTier: definition.tier,
      effectiveTier,
      verdict,
      ...(incident ? { incident } : {})
    };
    this.onDecision?.(decision);
    return decision;
  }

  incidents(): readonly GuardIncident[] {
    return this.incidentLog;
  }

  reset(): void {
    this.recoverableBlocks.clear();
    this.recoverableEvidence.clear();
    this.stickyExitLanesUsed.clear();
    this.emittedNudges.clear();
    this.steerEmissions.clear();
    this.incidentLog.length = 0;
  }

  private incident(
    input: Pick<GuardEvaluationInput, "guardId" | "subject">,
    reason: GuardIncident["reason"]
  ): GuardIncident {
    const incident = { ...input, reason, at: Date.now() };
    this.incidentLog.push(incident);
    return incident;
  }
}
