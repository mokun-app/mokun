/**
 * Attachment registry — the single admission owner for user attachments.
 *
 * Every client path (Mac picker / drop / paste, Tauri, iOS base64, `#ref`,
 * resume / regenerate / edit re-admission) lands here:
 *
 *   admit → classify by content → durable content-addressed copy → decode
 *   (image pixels via the ingestion engine, documents via the document plane)
 *   → one record with one contract shape.
 *
 * Ids are kind-agnostic: `resolve()` returns images and documents from one id
 * list, so no client has to know which endpoint a file belongs to. Pending
 * records (attached, not yet sent) are what `state.attachments` shows; sent
 * records are released after the run and only their durable file remains.
 */

import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import path from "node:path";

import type { DocumentAttachmentContext } from "../agent/composer/composer-resume.js";
import type { ImageAttachment } from "../image/types.js";
import { safeUploadFilename } from "../chat/upload-files.js";
import { classifyAttachmentFile } from "./attachment-classify.js";
import { AttachmentDocumentDecoder, toDocumentContext } from "./attachment-decode.js";
import { assertAdmissibleSource, storeDurableCopy } from "./attachment-durable-store.js";
import { withDecodedInlinePayload } from "./attachment-inline.js";
import {
  ATTACHMENT_LIMITS,
  AttachmentAdmissionError,
  formatAttachmentBytes
} from "./attachment-limits.js";
import type {
  AttachmentOrigin,
  AttachmentPort,
  AttachmentReference,
  AttachmentRecord,
  AttachmentRegistryDeps,
  AttachmentSummary,
  ReadmitResult,
  ResolvedAttachmentSet
} from "./attachment-types.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Picked references live beside the session's uploads in a dot folder: chat
 * file listings skip dot entries, so the Markdown context never shows up as
 * a file of the chat (it is context, not a deliverable or an upload).
 */
const REFERENCE_SUBDIRECTORY = ".references";

/** Images tools produced, in a dot folder for the same reason: context, not an upload of the chat. */
const TOOL_IMAGE_SUBDIRECTORY = ".tool-images";

export class AttachmentRegistry implements AttachmentPort {
  private readonly records = new Map<string, AttachmentRecord>();
  private readonly hashIndexBySession = new Map<string, Map<string, string>>();
  private readonly storedBytesBySession = new Map<string, Map<string, number>>();
  private readonly generationBySession = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private queue: Promise<void> = Promise.resolve();

  private readonly decoder: AttachmentDocumentDecoder;

  constructor(private readonly deps: AttachmentRegistryDeps) {
    this.decoder = new AttachmentDocumentDecoder();
  }

  /** Subscribe to pending-set changes (drives `state.attachments`). */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  admit(input: {
    sessionId: string;
    path?: string;
    data?: string;
    filename?: string;
    origin?: AttachmentOrigin;
  }): Promise<AttachmentSummary> {
    const generation = this.generation(input.sessionId);
    const run = async (): Promise<AttachmentSummary> => {
      if (typeof input.data === "string" && input.data.length > 0) {
        const label = safeUploadFilename(input.filename ?? "", "attachment");
        return await withDecodedInlinePayload(input.data, label, (tempPath) =>
          this.admitPathSerialized(input.sessionId, tempPath, label, "inline", generation, true)
        );
      }
      if (!input.path) {
        throw new AttachmentAdmissionError(
          "attachment_missing",
          "An attachment needs a file path or inline data."
        );
      }
      const label = safeUploadFilename(input.filename?.trim() || input.path, "attachment");
      return await this.admitPathSerialized(
        input.sessionId,
        input.path,
        label,
        input.origin ?? "path",
        generation,
        true
      );
    };
    const operation = this.queue.then(run);
    this.queue = operation.then(
      () => undefined,
      () => undefined
    );
    return operation;
  }

  admitReference(input: {
    sessionId: string;
    label: string;
    markdown: string;
    reference: AttachmentReference;
  }): Promise<AttachmentSummary> {
    const generation = this.generation(input.sessionId);
    const label = safeUploadFilename(input.label, "reference");
    const data = Buffer.from(input.markdown, "utf8").toString("base64");
    const operation = this.queue.then(() =>
      withDecodedInlinePayload(data, "reference.md", (tempPath) =>
        this.admitPathSerialized(
          input.sessionId,
          tempPath,
          label,
          "reference",
          generation,
          true,
          input.reference
        )
      )
    );
    this.queue = operation.then(
      () => undefined,
      () => undefined
    );
    return operation;
  }

  async resolve(ids: readonly string[]): Promise<ResolvedAttachmentSet> {
    const images: ImageAttachment[] = [];
    const documents: DocumentAttachmentContext[] = [];
    const missing: string[] = [];
    for (const id of new Set(ids)) {
      const record = this.records.get(id);
      if (!record) {
        missing.push(id);
        continue;
      }
      if (record.summary.kind === "image") {
        const image = await this.livePixels(record);
        if (image) images.push(image);
        else documents.push(toDocumentContext(record));
        continue;
      }
      documents.push(toDocumentContext(record));
    }
    return { images, documents, missing };
  }

  /** Summaries in id order; unknown ids are skipped. */
  describe(ids: readonly string[]): AttachmentSummary[] {
    return ids.flatMap((id) => {
      const record = this.records.get(id);
      return record ? [{ ...record.summary }] : [];
    });
  }

  /** The message carrying these ids was dispatched — they stop being pending. */
  markSent(ids: readonly string[]): void {
    let changed = false;
    for (const id of ids) {
      const record = this.records.get(id);
      if (record?.pending) {
        record.pending = false;
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  /**
   * The run that consumed these ids finished: free pixel temp copies and drop
   * non-pending records. The durable files stay — messages reference them.
   */
  async releaseRun(ids: readonly string[]): Promise<void> {
    for (const id of new Set(ids)) {
      const record = this.records.get(id);
      if (!record || record.pending) continue;
      await this.releasePixels(record);
      this.records.delete(id);
    }
  }

  /** User removed a chip before sending. */
  async detach(id: string): Promise<void> {
    const record = this.records.get(id);
    if (!record) return;
    this.records.delete(id);
    await this.releasePixels(record);
    await this.deleteOrphanFile(record);
    this.emit();
  }

  pending(sessionId: string): AttachmentSummary[] {
    return [...this.records.values()]
      .filter((record) => record.pending && record.sessionId === sessionId)
      .map((record) => ({ ...record.summary }));
  }

  /**
   * Re-admit a stored user message's attachments (resume / regenerate / edit).
   * Durable files are reused in place; anything unreadable or changed is a
   * structured failure the model is told about — never a silent drop.
   */
  async readmitStored(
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
  ): Promise<ReadmitResult> {
    const result: ReadmitResult = { images: [], documents: [], ids: [], failures: [] };
    const readmit = async (
      storedPath: string,
      label: string,
      expectedHash?: string,
      reference?: AttachmentReference
    ) => {
      try {
        const summary = await this.admitResubmit(sessionId, storedPath, label, reference);
        result.ids.push(summary.id);
        const record = this.records.get(summary.id)!;
        if (expectedHash && summary.sourceHash !== expectedHash) {
          result.failures.push({
            label,
            path: storedPath,
            code: "attachment_source_changed",
            message: "The file at the saved attachment path changed since it was attached."
          });
          return;
        }
        if (record.summary.kind === "image") {
          const image = await this.livePixels(record);
          if (image) result.images.push(image);
          else result.documents.push(toDocumentContext(record));
        } else {
          result.documents.push(toDocumentContext(record));
        }
      } catch (error) {
        result.failures.push({
          label,
          path: storedPath,
          code: error instanceof AttachmentAdmissionError ? error.code : "attachment_unavailable",
          message: unknownErrorMessage(error)
        });
      }
    };
    for (const storedPath of message.attachmentPaths ?? []) {
      await readmit(storedPath, labelFromPath(storedPath));
    }
    for (const doc of message.documentAttachments ?? []) {
      if (!doc.originalPath) {
        result.failures.push({
          label: doc.filename,
          path: "",
          code: "attachment_missing",
          message: "The attachment has no saved path."
        });
        continue;
      }
      await readmit(doc.originalPath, doc.filename, doc.sourceHash, doc.reference);
    }
    return result;
  }

  /**
   * A durable copy of an image a tool produced (a screenshot in a pruned
   * folder) beside the session's uploads, so a step that shows it stays
   * viewable for the chat's lifetime and goes with it. Tool images are not
   * attachments: no record, no chip, no share of the user's attachment limits.
   * Any failure keeps the original path.
   */
  async retainToolImage(sessionId: string, sourcePath: string): Promise<string> {
    try {
      await assertAdmissibleSource(sourcePath);
      const label = path.basename(sourcePath);
      const classification = await classifyAttachmentFile(sourcePath, label);
      if (classification.kind !== "image") return sourcePath;
      const stored = await storeDurableCopy({
        sessionId,
        sourcePath,
        label,
        classification,
        layout: this.deps.layout,
        hashIndex: this.sessionMap(this.hashIndexBySession, sessionId),
        subdirectory: TOOL_IMAGE_SUBDIRECTORY,
        copyManaged: true
      });
      return stored.storedPath;
    } catch (error) {
      noteSuppressedError("attachment-registry.retainToolImage", error, "best-effort");
      return sourcePath;
    }
  }

  /** Session switch / new chat: pending chips of the old session are void. */
  async clearSession(sessionId: string): Promise<void> {
    this.generationBySession.set(sessionId, this.generation(sessionId) + 1);
    const operation = this.queue.then(async () => {
      for (const [id, record] of this.records) {
        if (record.sessionId !== sessionId) continue;
        this.records.delete(id);
        await this.releasePixels(record);
        if (record.pending) await this.deleteOrphanFile(record);
      }
      this.hashIndexBySession.delete(sessionId);
      this.storedBytesBySession.delete(sessionId);
    });
    this.queue = operation.then(
      () => undefined,
      () => undefined
    );
    await operation;
    this.emit();
  }

  // ── internals ────────────────────────────────────────────────────────────

  private admitResubmit(
    sessionId: string,
    storedPath: string,
    label: string,
    reference?: AttachmentReference
  ): Promise<AttachmentSummary> {
    const generation = this.generation(sessionId);
    const operation = this.queue.then(() =>
      this.admitPathSerialized(
        sessionId,
        storedPath,
        label,
        "resubmit",
        generation,
        false,
        reference
      )
    );
    this.queue = operation.then(
      () => undefined,
      () => undefined
    );
    return operation;
  }

  private async admitPathSerialized(
    sessionId: string,
    sourcePath: string,
    label: string,
    origin: AttachmentOrigin,
    generation: number,
    pending: boolean,
    reference?: AttachmentReference
  ): Promise<AttachmentSummary> {
    this.assertGeneration(sessionId, generation);
    if (pending && this.pending(sessionId).length >= ATTACHMENT_LIMITS.maxPendingPerSession) {
      throw new AttachmentAdmissionError(
        "attachment_pending_limit",
        `At most ${ATTACHMENT_LIMITS.maxPendingPerSession} attachments can wait to be sent — send or remove some first.`
      );
    }
    // Existence / regular-file / size gate before any byte is read.
    await assertAdmissibleSource(sourcePath);
    // A reference's label is a chip caption; on disk it is Markdown in the hidden folder.
    const diskLabel = reference ? `${label}.md` : label;
    const classification = await classifyAttachmentFile(sourcePath, diskLabel);
    const hashIndex = this.sessionMap(this.hashIndexBySession, sessionId);
    const durable = await storeDurableCopy({
      sessionId,
      sourcePath,
      label: diskLabel,
      classification,
      layout: this.deps.layout,
      hashIndex,
      ...(reference ? { subdirectory: REFERENCE_SUBDIRECTORY } : {})
    });
    const storedBytes = this.sessionMap(this.storedBytesBySession, sessionId);
    if (!storedBytes.has(durable.sourceHash)) {
      const total = [...storedBytes.values()].reduce((sum, bytes) => sum + bytes, durable.bytes);
      if (total > ATTACHMENT_LIMITS.maxSessionStoredBytes) {
        if (!durable.reused)
          await unlink(durable.storedPath).catch((error: unknown) => {
            noteSuppressedError("attachment-registry.admitPathSerialized", error, "best-effort");
            return undefined;
          });
        throw new AttachmentAdmissionError(
          "attachment_session_budget",
          `This chat already stores ${formatAttachmentBytes(total - durable.bytes)} of attachments — the limit is ${formatAttachmentBytes(ATTACHMENT_LIMITS.maxSessionStoredBytes)}.`
        );
      }
      storedBytes.set(durable.sourceHash, durable.bytes);
    }

    const record: AttachmentRecord = {
      summary: {
        id: `att-${randomUUID()}`,
        kind: classification.kind,
        mediaClass: classification.mediaClass,
        mediaType: classification.mediaType,
        label,
        originalPath: durable.storedPath,
        bytes: durable.bytes,
        sourceHash: durable.sourceHash,
        status: "ready",
        ...(reference ? { reference } : {})
      },
      sessionId,
      origin,
      pending,
      createdFile: !durable.reused,
      ...(origin === "path" ? { clientPath: sourcePath } : {})
    };

    if (classification.kind === "image") {
      await this.decodeImage(record);
    } else {
      await this.decoder.decode(record, classification);
    }

    if (generation !== this.generation(sessionId)) {
      await this.releasePixels(record);
      await this.deleteOrphanFile(record);
      throw new AttachmentAdmissionError(
        "attachment_session_changed",
        "The chat changed while the attachment was being processed."
      );
    }
    this.records.set(record.summary.id, record);
    if (pending) this.emit();
    return { ...record.summary };
  }

  private async decodeImage(record: AttachmentRecord): Promise<void> {
    try {
      record.image = await this.ingest(record);
    } catch (error) {
      // Undecodable pixels stay attached as a file the model can reach by path.
      record.summary.kind = "document";
      record.summary.status = "limited";
      record.summary.extractionOutcome = "unavailable";
      record.summary.limitation = {
        code: "attachment_image_unreadable",
        message: `The image could not be decoded for vision: ${unknownErrorMessage(error)}`
      };
    }
  }

  private async ingest(record: AttachmentRecord): Promise<ImageAttachment> {
    const image = await this.deps.ingestImage(record.sessionId, record.summary.originalPath);
    return record.clientPath ? { ...image, sourcePath: record.clientPath } : image;
  }

  private async livePixels(record: AttachmentRecord): Promise<ImageAttachment | null> {
    if (record.summary.kind !== "image") return null;
    if (record.image) return record.image;
    try {
      record.image = await this.ingest(record);
      return record.image;
    } catch (error) {
      record.summary.status = "limited";
      record.summary.limitation = {
        code: "attachment_image_unreadable",
        message: unknownErrorMessage(error)
      };
      return null;
    }
  }

  private async releasePixels(record: AttachmentRecord): Promise<void> {
    const image = record.image;
    if (!image) return;
    delete record.image;
    await this.deps.releaseImage(image.id);
  }

  private async deleteOrphanFile(record: AttachmentRecord): Promise<void> {
    if (!record.createdFile) return;
    const stillReferenced = [...this.records.values()].some(
      (other) => other.summary.originalPath === record.summary.originalPath
    );
    if (stillReferenced) return;
    await unlink(record.summary.originalPath).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    this.hashIndexBySession.get(record.sessionId)?.delete(record.summary.sourceHash);
    this.storedBytesBySession.get(record.sessionId)?.delete(record.summary.sourceHash);
  }

  private generation(sessionId: string): number {
    return this.generationBySession.get(sessionId) ?? 0;
  }

  private assertGeneration(sessionId: string, generation: number): void {
    if (generation !== this.generation(sessionId)) {
      throw new AttachmentAdmissionError(
        "attachment_session_changed",
        "The chat changed before the attachment could be admitted."
      );
    }
  }

  private sessionMap<T>(maps: Map<string, Map<string, T>>, sessionId: string): Map<string, T> {
    let map = maps.get(sessionId);
    if (!map) {
      map = new Map();
      maps.set(sessionId, map);
    }
    return map;
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

function labelFromPath(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || "attachment";
}
