/**
 * Attachment contracts shared by the registry, the decoder and the wiring.
 */

import type { ImageAttachment } from "../image/types.js";
import type { DocumentArtifact, DocumentKind, DocumentUnit } from "../tools/document/types.js";
import type { AttachmentKind, AttachmentMediaClass } from "./attachment-classify.js";
import type { AttachmentStoreLayout } from "./attachment-durable-store.js";
import type {
  StoreAttachment,
  StoreAttachmentReference,
  StoreDocumentAttachment
} from "../contracts/attachment-types.js";

export type AttachmentOrigin = "path" | "inline" | "reference" | "resubmit";

/** A picked context reference (browser element), not a file — see `StoreAttachmentReference`. */
export type AttachmentReference = StoreAttachmentReference;

export interface AttachmentLimitation {
  code: string;
  message: string;
}

/** The one wire/store shape for an admitted attachment (all kinds). */
export interface AttachmentSummary {
  id: string;
  kind: AttachmentKind;
  mediaClass: AttachmentMediaClass;
  mediaType: string;
  label: string;
  /** Durable, runtime-owned path (never a client temp file). */
  originalPath: string;
  bytes: number;
  sourceHash: string;
  status: "ready" | "limited";
  chars?: number;
  unitCount?: number;
  extractionOutcome?: "complete" | "partial" | "failed" | "unavailable";
  limitation?: AttachmentLimitation;
  /** Set for a picked reference: a reference chip, never one of the chat's files. */
  reference?: AttachmentReference;
}

export interface ResolvedAttachmentSet {
  images: ImageAttachment[];
  documents: DocumentAttachmentContext[];
  /** Ids the registry does not know (expired session, runtime restart). */
  missing: string[];
}

export interface ReadmitFailure {
  label: string;
  path: string;
  code: string;
  message: string;
}

export interface ReadmitResult {
  images: ImageAttachment[];
  documents: DocumentAttachmentContext[];
  /** Ids created for this re-admission — release them after the run. */
  ids: string[];
  failures: ReadmitFailure[];
}

export interface AttachmentRegistryDeps {
  layout: AttachmentStoreLayout;
  /** Pixel ingestion for the user lane (MediaService). */
  ingestImage(sessionId: string, storedPath: string): Promise<ImageAttachment>;
  releaseImage(imageId: string): Promise<void>;
}

export interface AttachmentRecord {
  summary: AttachmentSummary;
  sessionId: string;
  origin: AttachmentOrigin;
  pending: boolean;
  /** This admission wrote the durable file (safe to delete on detach). */
  createdFile: boolean;
  /** Client-side source path, kept for sensitive-path privacy checks. */
  clientPath?: string;
  image?: ImageAttachment;
  document?: DocumentArtifact;
}

/** Pending summary → `state.attachments` row (the shape every client renders). */
export function toStoreAttachment(summary: AttachmentSummary): StoreAttachment {
  return {
    id: summary.id,
    label: summary.label,
    originalPath: summary.originalPath,
    kind: summary.kind,
    mediaClass: summary.mediaClass,
    mediaType: summary.mediaType,
    bytes: summary.bytes,
    status: summary.status,
    ...(summary.chars !== undefined ? { chars: summary.chars } : {}),
    ...(summary.limitation ? { limitation: summary.limitation } : {}),
    ...(summary.reference ? { reference: summary.reference } : {})
  };
}

/** What the IPC / controller layers need from the registry (stub-friendly port). */
export interface AttachmentPort {
  admit(input: {
    sessionId: string;
    path?: string;
    data?: string;
    filename?: string;
    origin?: AttachmentOrigin;
  }): Promise<AttachmentSummary>;
  /** A picked reference: its Markdown context is stored out of the chat's file list. */
  admitReference(input: {
    sessionId: string;
    label: string;
    markdown: string;
    reference: AttachmentReference;
  }): Promise<AttachmentSummary>;
  resolve(ids: readonly string[]): Promise<ResolvedAttachmentSet>;
  describe(ids: readonly string[]): AttachmentSummary[];
  markSent(ids: readonly string[]): void;
  releaseRun(ids: readonly string[]): Promise<void>;
  detach(id: string): Promise<void>;
  readmitStored(
    sessionId: string,
    message: {
      attachmentPaths?: readonly string[];
      documentAttachments?: ReadonlyArray<{
        filename: string;
        originalPath?: string;
        sourceHash?: string;
        reference?: AttachmentReference;
      }>;
    }
  ): Promise<ReadmitResult>;
}

export interface DocumentAttachmentContext extends StoreDocumentAttachment {
  text: string;
  /** Citation label for the current submit (`A1`, …). */
  sourceLabel?: string;
  kind?: DocumentKind;
  units?: DocumentUnit[];
  visionCapable?: boolean;
  truncated?: boolean;
}

export type { StoreAttachment, StoreAttachmentReference, StoreDocumentAttachment };
