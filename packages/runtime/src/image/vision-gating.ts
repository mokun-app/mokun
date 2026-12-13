import type { CapabilityRegistry } from "../models/capability-registry.js";
import { isVisionServingUnavailable } from "../models/vision-serving-capability.js";
import type { VisionGateResult } from "./types.js";

export function gateVisionModel(
  modelId: string,
  capabilityRegistry: CapabilityRegistry
): VisionGateResult {
  const gate = capabilityRegistry.gateVision(modelId);
  if (!gate.enabled) {
    return {
      allowed: false,
      ...(gate.reason ? { reason: gate.reason } : {}),
      ...(gate.remediation ? { remediation: gate.remediation } : {})
    };
  }
  if (isVisionServingUnavailable(modelId)) {
    return {
      allowed: false,
      reason: `${modelId} serving load rejected image input (e.g. missing mmproj)`,
      remediation:
        "Reload the model with a vision projector (mmproj), or continue text-only — screenshot paths in tool results remain available"
    };
  }
  return { allowed: true };
}
