import type { HtmlArtifactComment } from "../../chat/artifact-comments.js";
import type { DesignErrorCode } from "../../design/design-error.js";

/** Pins of one HTML artifact as the clients receive them. */
export interface ArtifactCommentsResult {
  success: boolean;
  conflict?: boolean;
  revision?: number;
  comments?: HtmlArtifactComment[];
  /** The pins a Send would carry (`sendArtifactComments`); null when none is sendable. */
  send?: { ids: string[] } | null;
  error?: string;
}

/** Attach params: a desktop-local `path`, or inline base64 `data` for remote clients. */
export interface AttachParams {
  path?: string;
  data?: string;
  filename?: string;
}

/** Unified attach result (see `attachmentWireResult`). */
export type AttachResult =
  | {
      success: true;
      id: string;
      filename: string;
      attachment: import("../../attachments/attachment-types.js").AttachmentSummary;
    }
  | { success: false; code: string; reason: string; error: string };

/**
 * Measured OS-sandbox readiness (`sandbox/os-sandbox-readiness.ts`)
 * plus the effective mode. `required` means local execution fails closed until
 * `ready`; `remediation` is the user-facing fix; `canSetUp` offers the Windows
 * one-time setup; `loopbackClosed` marks a ready Windows sandbox whose install
 * keeps local servers out of reach (the same setup upgrades it).
 */
export interface OsSandboxStatus {
  platform: string;
  helper: "sandbox-exec" | "bwrap" | "srt-win" | null;
  helperPath: string | null;
  mode: "off" | "prefer" | "require";
  required: boolean;
  ready: boolean;
  reason?: string;
  remediation?: string;
  canSetUp: boolean;
  loopbackClosed?: boolean;
  checkedAt: number;
}

/**
 * A failed design method result also carries `code` (stable, language-free) and
 * `error` in the caller's UI language (`design/design-error.ts`). Errors that
 * come from a dependency (a fetch, an import) have no `code` yet.
 */
export type DesignResultCode = { code?: DesignErrorCode };
