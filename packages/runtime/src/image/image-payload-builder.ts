import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  DEFAULT_ENCODED_IMAGE_BYTES,
  type ImageAttachment,
  type ImageBudgetPolicy,
  type ImageValidationIssue,
  type PreparedMultimodalMessage
} from "./types.js";
import { isCredentialFilePath } from "../replay/redaction.js";
import { estimateImageTokens, ImageBudgetManager } from "./image-budget-manager.js";

export async function buildMultimodalPayload(input: {
  text: string;
  attachments: ImageAttachment[];
  policy?: ImageBudgetPolicy;
  allowSensitivePaths?: boolean;
}): Promise<{ payload?: PreparedMultimodalMessage; issues: ImageValidationIssue[] }> {
  const selection = selectImagePayloadCandidates(input);
  const issues = [...selection.issues];
  const candidates = selection.attachments;

  const content: PreparedMultimodalMessage["content"] = [{ type: "text", text: input.text }];

  const includedAttachmentIds: string[] = [];
  for (const attachment of candidates) {
    let imageBytes: Buffer;
    try {
      imageBytes = await readFile(attachment.tempPath);
    } catch (error) {
      issues.push({
        code: "file_not_found",
        message: `${attachment.tempPath} could not be read.`,
        remediation: isNodeFileError(error) ? error.message : "Check that the image still exists."
      });
      continue;
    }

    const dataUrl = `data:${attachment.mimeType};base64,${imageBytes.toString("base64")}`;
    const encodedBytes = Buffer.byteLength(dataUrl, "utf8");
    const encodedLimit = DEFAULT_ENCODED_IMAGE_BYTES;
    if (encodedBytes > encodedLimit) {
      issues.push({
        code: "transport_encoded_size_exceeded",
        message: `${attachment.originalPath} encoded image body is ${Math.ceil(encodedBytes / 1024)}KB, above the ${Math.ceil(encodedLimit / 1024)}KB provider limit.`,
        remediation: "Resize or compress the image before sending."
      });
      continue;
    }
    // Do NOT include the `detail` field. OpenAI accepts it, but local providers
    // (LM Studio, Ollama, llama.cpp) reject or silently drop image blocks that
    // contain unknown fields. Omitting it is universally compatible — OpenAI
    // defaults to "auto" when the field is absent, and local providers are happy.
    content.push({
      type: "image_url",
      image_url: { url: dataUrl }
    });
    includedAttachmentIds.push(attachment.id);
  }

  if (includedAttachmentIds.length === 0) return { issues };

  const included = candidates.filter((attachment) => includedAttachmentIds.includes(attachment.id));
  const estimatedTokenImpact = estimateImageTokens(included);

  return {
    payload: {
      text: input.text,
      content,
      estimatedTokenImpact,
      includedAttachmentIds
    },
    issues
  };
}

/**
 * Single metadata-level owner for the images that may reach a provider request.
 * The payload builder still verifies the live bytes, but callers can use this
 * projection without drifting on privacy, count, dimensions, or wire budgets.
 */
export function selectImagePayloadCandidates(input: {
  attachments: ImageAttachment[];
  policy?: ImageBudgetPolicy;
  allowSensitivePaths?: boolean;
}): { attachments: ImageAttachment[]; issues: ImageValidationIssue[] } {
  const issues: ImageValidationIssue[] = [];
  const policy = input.policy;
  const budget = policy ? new ImageBudgetManager(policy) : null;
  const candidates: ImageAttachment[] = [];
  for (const attachment of input.attachments) {
    const privacyPath = attachment.sourcePath ?? attachment.originalPath;
    if (!input.allowSensitivePaths && isCredentialFilePath(privacyPath)) {
      issues.push({
        code: "sensitive_path",
        message: `${privacyPath} looks like a sensitive path.`,
        remediation: "Move the image outside secret/config directories or opt into sensitive paths."
      });
      continue;
    }
    if (budget) {
      const perImageIssues = [
        ...budget.evaluate([attachment]).issues,
        ...budget.evaluateTransport([attachment]).issues
      ];
      if (perImageIssues.length > 0) {
        issues.push(...perImageIssues);
        continue;
      }
    }
    candidates.push(attachment);
  }
  return { attachments: candidates, issues };
}

export function normalizeAttachPath(workspaceRoot: string, userPath: string): string {
  if (path.isAbsolute(userPath)) {
    return userPath;
  }
  return path.resolve(workspaceRoot, userPath);
}

function isNodeFileError(error: unknown): error is NodeJS.ErrnoException {
  return typeof error === "object" && error !== null && "message" in error;
}
