/**
 * Composer attachment commands over `attachment-store.ts` reducers.
 *
 * One upload path per source, all through the runtime `attach` action:
 * - native grants (picker / OS drop): Rust consumes the one-shot grant and
 *   forwards `attach {path}` — the renderer never holds the path or bytes;
 * - in-memory files (HTML input fallback, clipboard paste, browser drop):
 *   inline `attach {data, filename}` after the inline-size UX pre-check.
 *
 * Uploads that finish after their draft was removed or cleared (session
 * switch) are detached immediately so they never occupy a pending slot.
 */

import { ATTACHMENT_LIMITS, type ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import {
  INITIAL_ATTACHMENTS,
  attachDraftAdded,
  attachDraftAdmitted,
  attachProvisionalAdmitted,
  attachProvisionalCleared,
  attachProvisionalSet,
  attachDraftRejected,
  attachDraftRemoved,
  attachDraftsCleared,
  attachUploadFailed,
  attachUploadRetried,
  attachUploadSucceeded,
  attachmentsUploading,
  clearSentDrafts,
  markAttachmentsMissing,
  nextDraftId,
  readAttachResult,
  readyAttachmentIds,
  type AttachResultView,
  type AttachmentDraft,
  type AttachmentState
} from "./attachment-store.js";
import type { AttachmentReferenceView } from "../domain/attachment-reference.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";

export interface NativeAttachmentGrant {
  grantId: string;
  name: string;
}

/** A pick the composer shows as a reference chip before the runtime has admitted it (the Design tab's selection). */
export interface ProvisionalReference {
  /** Names the pick: the chip is replaced when it changes and, once removed, stays away for the same key. */
  key: string;
  reference: AttachmentReferenceView;
  /** Admits the pick with the runtime; called once, when a message is sent. */
  admit: () => Promise<ExecuteOutcome>;
}

export interface AttachmentPorts {
  /** Canonical runtime action (`ChatStore.executeRaw`). */
  execute: (method: string, params: unknown, sessionId?: string) => Promise<ExecuteOutcome>;
  /** Rust consumes a chat-attachment grant and runs `attach {path}`; returns the IPC envelope. */
  attachFromGrant?: (grantId: string, sessionId?: string) => Promise<unknown>;
  readBase64: (file: File) => Promise<string>;
  createPreviewUrl?: (file: File) => string | undefined;
  revokePreviewUrl?: (url: string) => void;
}

function formatMegabytes(bytes: number): string {
  return `${Math.ceil(bytes / (1024 * 1024))} MB`;
}

/** Decode an IPC envelope (`{result}` / `{error}`) from the native grant command. */
export function readAttachEnvelope(envelope: unknown): AttachResultView {
  if (!isRecord(envelope))
    return { ok: false, reason: uiText("app.domain.attachments.uploadFailed") };
  if (isRecord(envelope.error)) {
    const message = envelope.error.message;
    return {
      ok: false,
      reason:
        typeof message === "string" && message
          ? message
          : uiText("app.domain.attachments.uploadFailed")
    };
  }
  return readAttachResult(envelope.result);
}

function readOutcome(outcome: ExecuteOutcome): AttachResultView {
  if (outcome.kind === "ok") return readAttachResult(outcome.result);
  return { ok: false, reason: outcome.message || uiText("app.domain.attachments.uploadFailed") };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return uiText("app.domain.attachments.uploadFailed");
}

export class AttachmentController {
  private state: AttachmentState = INITIAL_ATTACHMENTS;
  private readonly listeners = new Set<() => void>();
  /** Retained in-memory sources for retry; never serialized into state. */
  private readonly sources = new Map<string, File>();
  private readonly ports: AttachmentPorts;
  private provisional: ProvisionalReference | null = null;
  /** The pick whose chip the user removed, or a send consumed: it shows no chip again. */
  private dismissedKey: string | null = null;

  constructor(ports: AttachmentPorts) {
    this.ports = ports;
  }

  getSnapshot = (): AttachmentState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private commit(next: AttachmentState, removed: readonly AttachmentDraft[] = []): void {
    for (const draft of removed) {
      this.sources.delete(draft.clientId);
      if (draft.previewUrl) this.ports.revokePreviewUrl?.(draft.previewUrl);
    }
    if (next === this.state) return;
    this.state = next;
    for (const listener of this.listeners) listener();
  }

  private isUploading(clientId: string): boolean {
    return this.state.drafts.some(
      (draft) => draft.clientId === clientId && draft.status === "uploading"
    );
  }

  private detach(id: string): void {
    void this.ports.execute("detach", { id }).catch(() => undefined);
  }

  private settle(clientId: string, result: AttachResultView): void {
    if (!this.isUploading(clientId)) {
      // Removed or cleared mid-upload: release the admission right away.
      if (result.ok) this.detach(result.summary.id);
      return;
    }
    if (result.ok) {
      this.commit(attachUploadSucceeded(this.state, clientId, result.summary));
    } else {
      const failure = result.code ? { reason: result.reason, code: result.code } : result;
      this.commit(attachUploadFailed(this.state, clientId, failure));
    }
  }

  private async uploadInline(clientId: string, file: File, sessionId?: string): Promise<void> {
    let result: AttachResultView;
    try {
      const data = await this.ports.readBase64(file);
      if (!this.isUploading(clientId)) return;
      const params = { data, filename: file.name };
      result = readOutcome(await this.ports.execute("attach", params, sessionId));
    } catch (error) {
      result = { ok: false, reason: errorMessage(error) };
    }
    this.settle(clientId, result);
  }

  /**
   * In-memory files (HTML input fallback, paste, browser drop), into `sessionId` or the focused
   * chat. Answers the drafts made.
   */
  attachFiles(files: readonly File[], sessionId?: string): Promise<string[]> {
    const uploads: Promise<void>[] = [];
    const made: string[] = [];
    for (const file of files) {
      const label = file.name.length > 0 ? file.name : uiText("app.domain.attachments.pastedFile");
      if (file.size > ATTACHMENT_LIMITS.maxInlineBytes) {
        this.commit(
          attachDraftRejected(this.state, {
            label,
            code: "attachment_too_large",
            reason: uiText("app.domain.attachments.tooLarge", {
              size: formatMegabytes(file.size),
              limit: formatMegabytes(ATTACHMENT_LIMITS.maxInlineBytes)
            })
          }).state
        );
        continue;
      }
      const clientId = nextDraftId();
      const previewUrl = file.type.startsWith("image/")
        ? this.ports.createPreviewUrl?.(file)
        : undefined;
      made.push(clientId);
      this.sources.set(clientId, file);
      this.commit(
        attachDraftAdded(this.state, {
          label,
          clientId,
          retryable: true,
          ...(file.type.startsWith("text/") ? { text: file } : {}),
          ...(previewUrl ? { previewUrl } : {})
        }).state
      );
      uploads.push(this.uploadInline(clientId, file, sessionId));
    }
    return Promise.all(uploads).then(() => made);
  }

  /**
   * Adopt an attachment the runtime admitted itself (an `attach`-shaped
   * result, e.g. a browser element pick) as a ready chip.
   */
  adoptAdmitted(result: unknown): AttachResultView {
    const read = readAttachResult(result);
    if (read.ok) this.commit(attachDraftAdmitted(this.state, read.summary));
    return read;
  }

  /** Shows `entry` as the composer's provisional chip (the earlier one goes); null ends it. */
  setProvisional(entry: ProvisionalReference | null): void {
    if (entry === null) {
      this.provisional = null;
      this.dismissedKey = null;
      this.commit(attachProvisionalCleared(this.state).state);
      return;
    }
    if (entry.key === this.dismissedKey) return;
    const shown = this.state.drafts.some(
      (draft) => draft.status === "provisional" && draft.provisionalKey === entry.key
    );
    // The newest facts of the same pick are the ones admitted.
    this.provisional = entry;
    if (!shown) this.commit(attachProvisionalSet(this.state, entry));
  }

  /**
   * A send is about to read the chips: the provisional one is admitted now and becomes a ready chip.
   * Null: there is none; a failure leaves the chip for the next send.
   */
  async admitProvisional(): Promise<AttachResultView | null> {
    const entry = this.provisional;
    const draft = this.state.drafts.find((candidate) => candidate.status === "provisional");
    if (!entry || !draft) return null;
    this.provisional = null;
    this.dismissedKey = entry.key;
    const result = await entry.admit().then(readOutcome, (error: unknown) => ({
      ok: false as const,
      reason: errorMessage(error)
    }));
    if (!result.ok) {
      this.provisional = entry;
      this.dismissedKey = null;
    } else if (this.state.drafts.some((candidate) => candidate.clientId === draft.clientId)) {
      this.commit(attachProvisionalAdmitted(this.state, draft.clientId, result.summary));
    } else this.detach(result.summary.id);
    return result;
  }

  /** Native picker / OS drop grants: Rust resolves the path, never the renderer. */
  attachGrants(grants: readonly NativeAttachmentGrant[], sessionId?: string): Promise<string[]> {
    const attachFromGrant = this.ports.attachFromGrant;
    const uploads: Promise<void>[] = [];
    const made: string[] = [];
    for (const grant of grants) {
      const clientId = nextDraftId();
      made.push(clientId);
      this.commit(attachDraftAdded(this.state, { label: grant.name, clientId }).state);
      if (!attachFromGrant) {
        this.settle(clientId, {
          ok: false,
          reason: uiText("app.domain.attachments.nativeUnavailable")
        });
        continue;
      }
      uploads.push(
        (sessionId ? attachFromGrant(grant.grantId, sessionId) : attachFromGrant(grant.grantId))
          .then(readAttachEnvelope, (error: unknown) => ({
            ok: false as const,
            reason: errorMessage(error)
          }))
          .then((result) => this.settle(clientId, result))
      );
    }
    return Promise.all(uploads).then(() => made);
  }

  /** Surface a refused input (folder drop) as an error chip. */
  reject(label: string, reason: string): void {
    this.commit(attachDraftRejected(this.state, { label, reason }).state);
  }

  retry(clientId: string): Promise<void> {
    const file = this.sources.get(clientId);
    if (!file) return Promise.resolve();
    const next = attachUploadRetried(this.state, clientId);
    if (next === this.state) return Promise.resolve();
    this.commit(next);
    return this.uploadInline(clientId, file);
  }

  remove(clientId: string): void {
    const removal = attachDraftRemoved(this.state, clientId);
    if (removal.removed?.status === "provisional") {
      this.dismissedKey = removal.removed.provisionalKey ?? null;
      this.provisional = null;
    }
    this.commit(removal.state, removal.removed ? [removal.removed] : []);
    if (removal.detachId) this.detach(removal.detachId);
  }

  /** Session switch / new chat: drafts belong to the session they were made in. */
  clearAll(): void {
    this.provisional = null;
    this.dismissedKey = null;
    const cleared = attachDraftsCleared(this.state);
    this.commit(cleared.state, cleared.removed);
    for (const id of cleared.detachIds) this.detach(id);
  }

  /** Takes those admitted drafts out of the composer without releasing them. */
  take(ids: readonly string[]): AttachmentDraft[] {
    const wanted = new Set(ids);
    const taken = this.state.drafts.filter((draft) => draft.ipcId && wanted.has(draft.ipcId));
    if (taken.length === 0) return taken;
    const drafts = this.state.drafts.filter((draft) => !taken.includes(draft));
    this.commit({ ...this.state, drafts });
    return taken;
  }

  /** Puts drafts `take` took back into the composer. */
  restore(drafts: readonly AttachmentDraft[]): void {
    if (drafts.length === 0) return;
    this.commit({ ...this.state, drafts: [...this.state.drafts, ...drafts] });
  }

  readyIds(): string[] {
    return readyAttachmentIds(this.state);
  }

  uploading(): boolean {
    return attachmentsUploading(this.state);
  }

  markSent(ids: readonly string[]): void {
    const cleared = clearSentDrafts(this.state, ids);
    this.commit(cleared.state, cleared.removed);
  }

  markMissing(ids: readonly string[], reason: string): void {
    this.commit(markAttachmentsMissing(this.state, ids, reason));
  }

  /** Unmount: release object URLs (drafts stay; a remount re-renders them). */
  dispose(): void {
    for (const draft of this.state.drafts) {
      if (!draft.previewUrl) continue;
      this.ports.revokePreviewUrl?.(draft.previewUrl);
    }
    const drafts = this.state.drafts.map((draft) => {
      if (!draft.previewUrl) return draft;
      const next = { ...draft };
      delete next.previewUrl;
      return next;
    });
    if (drafts.some((draft, index) => draft !== this.state.drafts[index])) {
      this.commit({ drafts });
    }
  }
}
