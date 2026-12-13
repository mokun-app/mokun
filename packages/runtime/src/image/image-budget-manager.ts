import {
  DEFAULT_ENCODED_IMAGE_BYTES,
  type ImageAttachment,
  type ImageBudgetEvaluation,
  type ImageBudgetPolicy,
  type ImageValidationIssue
} from "./types.js";

export class ImageBudgetManager {
  constructor(private readonly policy: ImageBudgetPolicy) {}

  evaluate(attachments: ImageAttachment[]): ImageBudgetEvaluation {
    const issues: ImageBudgetEvaluation["issues"] = [];
    const recommendations = new Set<ImageBudgetEvaluation["recommendations"][number]>();

    for (const attachment of attachments) {
      if (attachment.sizeBytes > this.policy.maxImageSizeBytes) {
        issues.push({
          code: "budget_size_exceeded",
          message: `${attachment.originalPath} exceeds the image size budget.`,
          remediation: "Compress the image before sending."
        });
        recommendations.add("compress");
      }

      const longEdge = Math.max(attachment.width, attachment.height);
      if (longEdge > this.policy.maxLongEdgePixels) {
        issues.push({
          code: "budget_dimension_exceeded",
          message: `${attachment.originalPath} exceeds the image dimension budget.`,
          remediation: "Resize the image before sending."
        });
        recommendations.add("resize");
      }
    }

    return {
      allowed: issues.length === 0,
      estimatedTokenImpact: estimateImageTokens(attachments),
      issues,
      recommendations: [...recommendations]
    };
  }

  /**
   * Check transport bytes separately from ingestion/context limits. The
   * estimate is conservative because base64 expands source bytes by 4/3.
   */
  evaluateTransport(attachments: ImageAttachment[]): ImageBudgetEvaluation {
    const limit = DEFAULT_ENCODED_IMAGE_BYTES;
    const issues: ImageValidationIssue[] = [];
    const recommendations = new Set<ImageBudgetEvaluation["recommendations"][number]>();
    for (const attachment of attachments) {
      const estimatedEncodedBytes = Math.ceil(attachment.sizeBytes * (4 / 3));
      if (estimatedEncodedBytes <= limit) continue;
      issues.push({
        code: "transport_encoded_size_exceeded",
        message: `${attachment.originalPath} would use about ${Math.ceil(estimatedEncodedBytes / 1024)}KB on the provider wire, above the ${Math.ceil(limit / 1024)}KB image limit.`,
        remediation:
          "Resize or compress the image, or use a provider that accepts larger image bodies."
      });
      recommendations.add("compress");
      recommendations.add("resize");
      recommendations.add("remove");
    }
    return {
      allowed: issues.length === 0,
      estimatedTokenImpact: estimateImageTokens(attachments),
      issues,
      recommendations: [...recommendations]
    };
  }
}

/** Token impact of the attachments: about 850 tokens per megapixel, at least 250 each. */
export function estimateImageTokens(attachments: ImageAttachment[]): number {
  return attachments.reduce((sum, attachment) => {
    const megapixels = (attachment.width * attachment.height) / 1_000_000;
    return sum + Math.max(250, Math.round(megapixels * 850));
  }, 0);
}
