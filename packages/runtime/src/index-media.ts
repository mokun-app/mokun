// ---------------------------------------------------------------------------
// Image ingestion and multimodal payloads
// ---------------------------------------------------------------------------
export {
  DEFAULT_IMAGE_BUDGET_POLICY,
  type ImageAttachment,
  type ImageBudgetEvaluation,
  type ImageBudgetPolicy,
  type ImageValidationIssue,
  type PreparedMultimodalMessage,
  type VisionGateResult
} from "./image/types.js";
export { ImageBudgetManager } from "./image/image-budget-manager.js";
export {
  ImageIngestionService,
  type ImageIngestionOptions
} from "./image/image-ingestion-service.js";
export { gateVisionModel } from "./image/vision-gating.js";
export { buildMultimodalPayload, normalizeAttachPath } from "./image/image-payload-builder.js";
