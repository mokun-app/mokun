export interface ImageBudgetPolicy {
  maxImageSizeBytes: number;
  maxLongEdgePixels: number;
}

export interface ImageAttachment {
  id: string;
  sessionId: string;
  originalPath: string;
  /** Original client path retained for privacy checks after durable workspace copying. */
  sourcePath?: string;
  tempPath: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  extension: ".png" | ".jpg" | ".jpeg" | ".webp";
  sizeBytes: number;
  width: number;
  height: number;
  createdAt: number;
}

export interface ImageValidationIssue {
  code:
    | "unsupported_format"
    | "file_not_found"
    | "budget_size_exceeded"
    | "budget_dimension_exceeded"
    | "transport_encoded_size_exceeded"
    | "sensitive_path";
  message: string;
  remediation?: string;
}

export interface ImageBudgetEvaluation {
  allowed: boolean;
  estimatedTokenImpact: number;
  issues: ImageValidationIssue[];
  recommendations: Array<"compress" | "resize" | "remove">;
}

export interface PreparedMultimodalMessage {
  text: string;
  content: Array<
    { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }
  >;
  estimatedTokenImpact: number;
  includedAttachmentIds: string[];
}

export interface VisionGateResult {
  allowed: boolean;
  reason?: string;
  remediation?: string;
}

export const DEFAULT_IMAGE_BUDGET_POLICY: ImageBudgetPolicy = {
  maxImageSizeBytes: 20 * 1024 * 1024, // 20MB — covers Retina screenshots
  maxLongEdgePixels: 8192 // covers 4K/5K/Retina displays
};

/** Conservative pre-base64 encoded-image cap. */
export const DEFAULT_ENCODED_IMAGE_BYTES = 5 * 1024 * 1024; // @provenance contract rendered to the model as the "provider limit"
