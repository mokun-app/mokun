/**
 * Pending-attachment drafts for the composer row (pure reducers).
 *
 * Authority: the runtime attachment plane — `attach` (`{path}` from a native
 * grant or `{data, filename}` inline) → `AttachResult`, `detach {id}`, and
 * `sendMessage.attachments`. The runtime classifies every file by content;
 * a draft carries the admitted `AttachmentSummary` projection and never
 * guesses image vs document itself. Limits are runtime-owned; the only
 * client-side check is the inline-size UX pre-check against the runtime's
 * `ATTACHMENT_LIMITS` (`@mokun/runtime/ipc/browser`).
 */
import { isRecord } from "../domain/is-record.js";
import {
  readAttachmentReference,
  type AttachmentReferenceView
} from "../domain/attachment-reference.js";
import { uiText } from "../i18n/ui-text.js";

export type AttachmentKind = "image" | "document";

/** `provisional`: a reference the composer shows before the runtime has admitted it (admitted when a message is sent). */
export type AttachmentStatus = "uploading" | "ready" | "error" | "provisional";

export interface AttachmentLimitation {
  code: string;
  message: string;
}

/** Client projection of the runtime `AttachmentSummary` (tolerant read). */
export interface AttachmentSummaryView {
  id: string;
  label: string;
  kind?: AttachmentKind;
  mediaClass?: string;
  mediaType?: string;
  bytes?: number;
  /** `limited` = admitted with a runtime limitation (e.g. partial extraction). */
  status: "ready" | "limited";
  chars?: number;
  limitation?: AttachmentLimitation;
  /** A picked reference (browser element): a reference chip, never a file. */
  reference?: AttachmentReferenceView;
}

export interface AttachmentDraft {
  clientId: string;
  label: string;
  status: AttachmentStatus;
  ipcId?: string;
  summary?: AttachmentSummaryView;
  error?: string;
  errorCode?: string;
  /** Local object URL for an in-memory image source; revoked with the draft. */
  previewUrl?: string;
  /** The in-memory text this draft was made from; the chip opens it. */
  text?: Blob;
  /** The local source is retained, so an errored upload can be retried. */
  retryable?: boolean;
  /** What a provisional reference stands for (the pick it shows); the owner replaces or ends it by this key. */
  provisionalKey?: string;
}

export interface AttachmentState {
  drafts: AttachmentDraft[];
}

export const INITIAL_ATTACHMENTS: AttachmentState = { drafts: [] };

let draftCounter = 0;

export function nextDraftId(): string {
  draftCounter += 1;
  return `draft-${Date.now().toString(36)}-${draftCounter}`;
}

function mapDraft(
  state: AttachmentState,
  clientId: string,
  update: (draft: AttachmentDraft) => AttachmentDraft | null
): AttachmentState {
  let changed = false;
  const drafts = state.drafts.map((draft) => {
    if (draft.clientId !== clientId) return draft;
    const next = update(draft);
    if (next === null) return draft;
    changed = true;
    return next;
  });
  return changed ? { drafts } : state;
}

export function attachDraftAdded(
  state: AttachmentState,
  draft: Pick<AttachmentDraft, "label" | "previewUrl" | "text" | "retryable"> & {
    clientId?: string;
  }
): { state: AttachmentState; clientId: string } {
  const clientId = draft.clientId ?? nextDraftId();
  if (draft.label.length === 0) return { state, clientId };
  const added: AttachmentDraft = { clientId, label: draft.label, status: "uploading" };
  if (draft.previewUrl) added.previewUrl = draft.previewUrl;
  if (draft.text) added.text = draft.text;
  if (draft.retryable === true) added.retryable = true;
  return { state: { drafts: [...state.drafts, added] }, clientId };
}

/** A draft that failed before any upload (folder drop, oversize file). */
export function attachDraftRejected(
  state: AttachmentState,
  draft: { label: string; reason: string; code?: string; clientId?: string }
): { state: AttachmentState; clientId: string } {
  const clientId = draft.clientId ?? nextDraftId();
  if (draft.label.length === 0) return { state, clientId };
  const rejected: AttachmentDraft = {
    clientId,
    label: draft.label,
    status: "error",
    error: draft.reason
  };
  if (draft.code) rejected.errorCode = draft.code;
  return { state: { drafts: [...state.drafts, rejected] }, clientId };
}

export function attachUploadSucceeded(
  state: AttachmentState,
  clientId: string,
  summary: AttachmentSummaryView
): AttachmentState {
  if (summary.id.length === 0) return state;
  return mapDraft(state, clientId, (draft) => {
    if (draft.status !== "uploading") return null;
    const next: AttachmentDraft = { ...draft, status: "ready", ipcId: summary.id, summary };
    delete next.error;
    delete next.errorCode;
    return next;
  });
}

/** An attachment the runtime admitted on its own (browser element pick): a ready chip at once. */
export function attachDraftAdmitted(
  state: AttachmentState,
  summary: AttachmentSummaryView
): AttachmentState {
  if (summary.id.length === 0 || state.drafts.some((draft) => draft.ipcId === summary.id)) {
    return state;
  }
  const draft: AttachmentDraft = {
    clientId: nextDraftId(),
    label: summary.label,
    status: "ready",
    ipcId: summary.id,
    summary
  };
  return { drafts: [...state.drafts, draft] };
}

/** The composer's one provisional reference: it replaces the earlier one; a nameless reference shows nothing. */
export function attachProvisionalSet(
  state: AttachmentState,
  entry: { key: string; reference: AttachmentReferenceView }
): AttachmentState {
  const { reference } = entry;
  const label = reference.name ? `${reference.tag} ${reference.name}` : reference.tag;
  const draft: AttachmentDraft = {
    clientId: nextDraftId(),
    label,
    status: "provisional",
    provisionalKey: entry.key,
    summary: { id: "", label, status: "ready", reference }
  };
  return {
    drafts: [...state.drafts.filter((existing) => existing.status !== "provisional"), draft]
  };
}

/** The provisional reference goes without having been admitted. */
export function attachProvisionalCleared(state: AttachmentState): {
  state: AttachmentState;
  removed: AttachmentDraft | null;
} {
  const removed = state.drafts.find((draft) => draft.status === "provisional") ?? null;
  return removed
    ? { state: { drafts: state.drafts.filter((draft) => draft !== removed) }, removed }
    : { state, removed };
}

/** The runtime admitted the provisional reference: the same chip is a ready one now. */
export function attachProvisionalAdmitted(
  state: AttachmentState,
  clientId: string,
  summary: AttachmentSummaryView
): AttachmentState {
  if (summary.id.length === 0) return state;
  return mapDraft(state, clientId, (draft) => {
    if (draft.status !== "provisional") return null;
    const next: AttachmentDraft = { ...draft, status: "ready", ipcId: summary.id, summary };
    delete next.provisionalKey;
    return next;
  });
}

export function attachUploadFailed(
  state: AttachmentState,
  clientId: string,
  failure: { reason: string; code?: string }
): AttachmentState {
  const message =
    failure.reason.length > 0 ? failure.reason : uiText("app.domain.attachments.uploadFailed");
  return mapDraft(state, clientId, (draft) => {
    if (draft.status !== "uploading") return null;
    const next: AttachmentDraft = { ...draft, status: "error", error: message };
    if (failure.code) next.errorCode = failure.code;
    else delete next.errorCode;
    return next;
  });
}

/** Errored + retryable draft goes back to uploading. */
export function attachUploadRetried(state: AttachmentState, clientId: string): AttachmentState {
  return mapDraft(state, clientId, (draft) => {
    if (draft.status !== "error" || draft.retryable !== true) return null;
    const next: AttachmentDraft = { ...draft, status: "uploading" };
    delete next.error;
    delete next.errorCode;
    delete next.ipcId;
    delete next.summary;
    return next;
  });
}

export interface DraftRemoval {
  state: AttachmentState;
  removed: AttachmentDraft | null;
  /** Runtime id to `detach`, if the draft had been admitted. */
  detachId: string | null;
}

export function attachDraftRemoved(state: AttachmentState, clientId: string): DraftRemoval {
  const draft = state.drafts.find((entry) => entry.clientId === clientId);
  if (!draft) return { state, removed: null, detachId: null };
  return {
    state: { drafts: state.drafts.filter((entry) => entry.clientId !== clientId) },
    removed: draft,
    detachId: draft.status === "ready" && draft.ipcId ? draft.ipcId : null
  };
}

/** Drop every draft (session switch / new chat); returns ids to detach. */
export function attachDraftsCleared(state: AttachmentState): {
  state: AttachmentState;
  removed: AttachmentDraft[];
  detachIds: string[];
} {
  if (state.drafts.length === 0) return { state, removed: [], detachIds: [] };
  const detachIds = state.drafts.flatMap((draft) =>
    draft.status === "ready" && draft.ipcId ? [draft.ipcId] : []
  );
  return { state: INITIAL_ATTACHMENTS, removed: state.drafts, detachIds };
}

/** Admitted ids for `sendMessage.attachments`, in draft order. */
export function readyAttachmentIds(state: AttachmentState): string[] {
  return state.drafts.flatMap((draft) =>
    draft.status === "ready" && draft.ipcId ? [draft.ipcId] : []
  );
}

/** Any draft still uploading — a send must wait, never silently drop it. */
export function attachmentsUploading(state: AttachmentState): boolean {
  return state.drafts.some((draft) => draft.status === "uploading");
}

/** Drop drafts whose ids were consumed by a successful send. */
export function clearSentDrafts(
  state: AttachmentState,
  sentIds: readonly string[]
): { state: AttachmentState; removed: AttachmentDraft[] } {
  if (sentIds.length === 0) return { state, removed: [] };
  const sent = new Set(sentIds);
  const removed = state.drafts.filter(
    (draft) => draft.ipcId !== undefined && sent.has(draft.ipcId)
  );
  if (removed.length === 0) return { state, removed };
  return {
    state: { drafts: state.drafts.filter((draft) => !removed.includes(draft)) },
    removed
  };
}

/**
 * Runtime reported ids it no longer knows (`attachment_missing`): those
 * drafts turn into errors so the user can retry or remove them.
 */
export function markAttachmentsMissing(
  state: AttachmentState,
  missingIds: readonly string[],
  reason: string
): AttachmentState {
  if (missingIds.length === 0) return state;
  const missing = new Set(missingIds);
  let changed = false;
  const drafts = state.drafts.map((draft) => {
    if (!draft.ipcId || !missing.has(draft.ipcId)) return draft;
    changed = true;
    const next: AttachmentDraft = {
      ...draft,
      status: "error",
      error: reason.length > 0 ? reason : uiText("app.domain.attachments.expired"),
      errorCode: "attachment_missing"
    };
    delete next.ipcId;
    delete next.summary;
    return next;
  });
  return changed ? { drafts } : state;
}

function readSummary(
  value: unknown,
  fallback: { id: string; filename: string }
): AttachmentSummaryView {
  const record = isRecord(value) ? value : {};
  const id = typeof record.id === "string" && record.id.length > 0 ? record.id : fallback.id;
  const label =
    typeof record.label === "string" && record.label.length > 0 ? record.label : fallback.filename;
  const summary: AttachmentSummaryView = {
    id,
    label,
    status: record.status === "limited" ? "limited" : "ready"
  };
  if (record.kind === "image" || record.kind === "document") summary.kind = record.kind;
  if (typeof record.mediaClass === "string") summary.mediaClass = record.mediaClass;
  if (typeof record.mediaType === "string") summary.mediaType = record.mediaType;
  if (typeof record.bytes === "number" && Number.isFinite(record.bytes)) {
    summary.bytes = record.bytes;
  }
  if (typeof record.chars === "number" && Number.isFinite(record.chars)) {
    summary.chars = record.chars;
  }
  const limitation = record.limitation;
  if (
    isRecord(limitation) &&
    typeof limitation.code === "string" &&
    typeof limitation.message === "string"
  ) {
    summary.limitation = { code: limitation.code, message: limitation.message };
  }
  const reference = readAttachmentReference(record.reference);
  if (reference) summary.reference = reference;
  return summary;
}

export type AttachResultView =
  { ok: true; summary: AttachmentSummaryView } | { ok: false; reason: string; code?: string };

/**
 * Decode the unified `attach` result. The id comes from `attachment.id`
 * (falling back to the top-level `id`); `success: false` carries
 * `reason` / `code` from the runtime.
 */
export function readAttachResult(result: unknown): AttachResultView {
  if (!isRecord(result))
    return { ok: false, reason: uiText("app.domain.attachments.uploadFailed") };
  if (result.success === false) {
    const reason =
      typeof result.reason === "string" && result.reason.length > 0
        ? result.reason
        : typeof result.error === "string" && result.error.length > 0
          ? result.error
          : uiText("app.domain.attachments.uploadFailed");
    return typeof result.code === "string"
      ? { ok: false, reason, code: result.code }
      : { ok: false, reason };
  }
  const topId = typeof result.id === "string" ? result.id : "";
  const filename = typeof result.filename === "string" ? result.filename : "";
  const summary = readSummary(result.attachment, { id: topId, filename });
  if (summary.id.length === 0)
    return { ok: false, reason: uiText("app.domain.attachments.uploadFailed") };
  return { ok: true, summary };
}
