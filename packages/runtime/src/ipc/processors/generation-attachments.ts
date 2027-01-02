/**
 * Attachment plumbing for the generation processor: one id list per message
 * (kind-agnostic), `@path` references admitted like any other attachment, a
 * loud failure for ids the registry no longer knows, and release after the
 * run that consumed them.
 */

import path from "node:path";

import type { DocumentAttachmentContext } from "../../agent/composer/composer-resume.js";
import {
  ATTACHMENT_LIMITS,
  AttachmentAdmissionError
} from "../../attachments/attachment-limits.js";
import type { AttachmentPort } from "../../attachments/attachment-types.js";
import type { ImageAttachment } from "../../image/types.js";
import { isWorkspaceVisionImagePath } from "../../tools/tool-result-vision.js";
import { validateSandbox } from "../../workspace/guards.js";
import { replaceLiteral } from "../../utils/literal-string.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export interface ComposerAttachmentParams {
  /** Kind-agnostic ids. */
  attachments?: string[];
}

export function collectComposerAttachmentIds(params: ComposerAttachmentParams): string[] {
  const ids = (Array.isArray(params.attachments) ? params.attachments : []).filter(
    (id): id is string => typeof id === "string" && id.trim().length > 0
  );
  return [...new Set(ids)];
}

/**
 * `@relative/path.png` (or `#…`, or quoted: `@"my shot.png"`) in composer text
 * attaches that workspace image. An `@` counts at the start of a word only, so an
 * e-mail address is none. The reference stays sandboxed to the workspace; an unresolved reference is left
 * as typed so the model still sees the user's words.
 */
export async function admitComposerReferences(input: {
  attachments: AttachmentPort;
  sessionId: string;
  workspaceRoot: string;
  text: string;
}): Promise<{ text: string; ids: string[] }> {
  let text = input.text;
  const ids: string[] = [];
  for (const match of [...input.text.matchAll(/(?:#|(?<!\S)@)(?:"([^"\n]+)"|(\S+))/g)]) {
    const refPath = match[1] ?? match[2];
    if (!refPath || !isWorkspaceVisionImagePath(refPath)) continue;
    let fullPath: string;
    try {
      fullPath = validateSandbox(input.workspaceRoot, refPath, []);
    } catch (error) {
      console.warn(
        `[attachments] ${refPath} is outside the workspace: ${unknownErrorMessage(error)}`
      );
      continue;
    }
    try {
      const summary = await input.attachments.admit({
        sessionId: input.sessionId,
        path: fullPath,
        origin: "reference"
      });
      ids.push(summary.id);
      text = replaceLiteral(text, match[0], `[Image: ${path.basename(refPath)}]`);
    } catch (error) {
      if (!(error instanceof AttachmentAdmissionError)) throw error;
      console.warn(`[attachments] ${refPath} not attached: ${error.message}`);
    }
  }
  return { text, ids };
}

export type ResolvedForSend =
  | { ok: true; images: ImageAttachment[]; documents: DocumentAttachmentContext[] }
  | { ok: false; result: { success: false; code: string; reason: string; missing: string[] } };

/** Unknown ids fail the send (the client restores its draft) — never a silent drop. */
export async function resolveAttachmentsForSend(
  attachments: AttachmentPort | undefined,
  ids: readonly string[]
): Promise<ResolvedForSend> {
  if (ids.length === 0) return { ok: true, images: [], documents: [] };
  if (ids.length > ATTACHMENT_LIMITS.maxPerMessage) {
    return {
      ok: false,
      result: {
        success: false,
        code: "attachment_message_limit",
        reason: `A message can carry at most ${ATTACHMENT_LIMITS.maxPerMessage} attachments.`,
        missing: []
      }
    };
  }
  if (!attachments) {
    return {
      ok: false,
      result: {
        success: false,
        code: "attachment_unavailable",
        reason: "Attachments are not available in this runtime.",
        missing: [...ids]
      }
    };
  }
  const resolved = await attachments.resolve(ids);
  if (resolved.missing.length > 0) {
    return {
      ok: false,
      result: {
        success: false,
        code: "attachment_missing",
        reason: "An attachment is no longer available — please attach it again.",
        missing: resolved.missing
      }
    };
  }
  return { ok: true, images: resolved.images, documents: resolved.documents };
}

/** Split ids by kind for the composer queue's legacy two-list shape. */
export function splitIdsByKind(
  attachments: AttachmentPort | undefined,
  ids: readonly string[]
): { imageAttachmentIds: string[]; documentAttachmentIds: string[] } {
  const summaries = new Map((attachments?.describe(ids) ?? []).map((s) => [s.id, s.kind]));
  return {
    imageAttachmentIds: ids.filter((id) => summaries.get(id) === "image"),
    documentAttachmentIds: ids.filter((id) => summaries.get(id) !== "image")
  };
}

/** Free pixels / records once the run that consumed them settles. */
export function releaseAfterRun(
  attachments: AttachmentPort | undefined,
  ids: readonly string[],
  run: Promise<unknown>
): void {
  if (!attachments || ids.length === 0) return;
  const release = (): Promise<void> =>
    attachments.releaseRun(ids).catch((error: unknown) => {
      console.warn(`[attachments] release after run failed: ${unknownErrorMessage(error)}`);
    });
  void run.then(release, release);
}
