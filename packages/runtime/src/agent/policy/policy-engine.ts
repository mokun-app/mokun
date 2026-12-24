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
import { resolveEffectiveGuardTier } from "../harness-strictness.js";
import type { ServingClass } from "../task-harness/task-harness-types.js";
import {
  formatSteeringGuidance,
  renderRefusalForVerdict,
  type PolicyRefusal
} from "../steering-render.js";

export interface GuardEvaluationContext {
  servingClass?: ServingClass;
}

export interface GuardEvaluationInput {
  guardId: string;
  subject: string;
  refusal: PolicyRefusal;
  remedy?: GuardRemedy;
  permission?: PermissionRequest;
  context?: GuardEvaluationContext;
}

export class HarnessPolicyEngine {
  private readonly incidentLog: GuardIncident[] = [];
  private steering: SteeringVerbosity = "verbose";

  constructor(private readonly onDecision?: (decision: GuardDecision) => void) {}

  /** Adapt steer verbosity from ModelRuntimeProfile. */
  setSteering(steering: SteeringVerbosity): void {
    this.steering = steering;
  }

  /** Current steering verbosity — run-control render reads this. */
  getSteering(): SteeringVerbosity {
    return this.steering;
  }

  evaluate(input: GuardEvaluationInput): GuardDecision {
    const definition = getGuardDefinition(input.guardId);
    const servingClass = input.context?.servingClass ?? "local_fragile";
    const effectiveTier = resolveEffectiveGuardTier({
      definition,
      servingClass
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
      case "recoverable_block": {
        if (!input.remedy?.verifiable()) {
          incident = this.incident(input, "unverifiable_remedy");
          verdict = { kind: "steer", note: guidanceNote };
          break;
        }
        verdict = { kind: "recoverable_block", reason: note, remedy: input.remedy };
        break;
      }
      case "steer":
        if (definition.tier === "recoverable_block" && input.remedy && !input.remedy.verifiable()) {
          incident = this.incident(input, "unverifiable_remedy");
        }
        verdict = { kind: "steer", note: guidanceNote };
        break;
    }

    recordIntervention({ guardId: input.guardId });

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
