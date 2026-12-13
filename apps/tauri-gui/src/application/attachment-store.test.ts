import { describe, expect, it } from "vitest";
import {
  INITIAL_ATTACHMENTS,
  attachDraftAdded,
  attachDraftRejected,
  attachDraftRemoved,
  attachDraftsCleared,
  attachUploadFailed,
  attachUploadRetried,
  attachUploadSucceeded,
  attachmentsUploading,
  clearSentDrafts,
  markAttachmentsMissing,
  readAttachResult,
  readyAttachmentIds,
  type AttachmentSummaryView
} from "./attachment-store.js";

function summary(id: string, extra: Partial<AttachmentSummaryView> = {}): AttachmentSummaryView {
  return { id, label: `${id}.bin`, status: "ready", ...extra };
}

describe("attachment-store", () => {
  it("tracks upload lifecycle per draft", () => {
    const added = attachDraftAdded(INITIAL_ATTACHMENTS, { label: "a.png" });
    expect(added.state.drafts[0]?.status).toBe("uploading");
    expect(attachmentsUploading(added.state)).toBe(true);
    const ready = attachUploadSucceeded(added.state, added.clientId, summary("ipc-1"));
    expect(ready.drafts[0]).toMatchObject({ status: "ready", ipcId: "ipc-1" });
    expect(attachmentsUploading(ready)).toBe(false);
    expect(attachUploadSucceeded(ready, added.clientId, summary("ipc-2"))).toBe(ready);
    expect(attachDraftAdded(INITIAL_ATTACHMENTS, { label: "" }).state).toBe(INITIAL_ATTACHMENTS);
  });

  it("records failures with runtime codes and retries retained sources", () => {
    const first = attachDraftAdded(INITIAL_ATTACHMENTS, { label: "a.png", retryable: true });
    const second = attachDraftAdded(first.state, { label: "b.pdf" });
    const failed = attachUploadFailed(second.state, first.clientId, {
      reason: "too large",
      code: "attachment_too_large"
    });
    expect(failed.drafts.find((draft) => draft.clientId === first.clientId)).toMatchObject({
      status: "error",
      error: "too large",
      errorCode: "attachment_too_large"
    });
    expect(failed.drafts.find((draft) => draft.clientId === second.clientId)?.status).toBe(
      "uploading"
    );
    const retried = attachUploadRetried(failed, first.clientId);
    expect(retried.drafts[0]).toMatchObject({ status: "uploading" });
    expect(retried.drafts[0]?.error).toBeUndefined();
    // Non-retryable errors stay put.
    const other = attachUploadFailed(failed, second.clientId, { reason: "" });
    expect(other.drafts[1]?.error).toBe("Upload failed");
    expect(attachUploadRetried(other, second.clientId)).toBe(other);
  });

  it("adds pre-upload rejections as error chips", () => {
    const rejected = attachDraftRejected(INITIAL_ATTACHMENTS, {
      label: "photos",
      reason: "Folders can't be attached"
    });
    expect(rejected.state.drafts[0]).toMatchObject({ status: "error", label: "photos" });
    expect(attachmentsUploading(rejected.state)).toBe(false);
  });

  it("detaches only admitted drafts on removal and on clear", () => {
    const a = attachDraftAdded(INITIAL_ATTACHMENTS, { label: "a.png" });
    const b = attachDraftAdded(a.state, { label: "b.pdf" });
    const ready = attachUploadSucceeded(b.state, a.clientId, summary("ipc-a"));
    const removed = attachDraftRemoved(ready, b.clientId);
    expect(removed.detachId).toBeNull();
    expect(removed.removed?.label).toBe("b.pdf");
    const removedReady = attachDraftRemoved(ready, a.clientId);
    expect(removedReady.detachId).toBe("ipc-a");
    const cleared = attachDraftsCleared(ready);
    expect(cleared.state.drafts).toEqual([]);
    expect(cleared.detachIds).toEqual(["ipc-a"]);
    expect(cleared.removed).toHaveLength(2);
    expect(attachDraftsCleared(INITIAL_ATTACHMENTS).state).toBe(INITIAL_ATTACHMENTS);
  });

  it("sends admitted ids kind-agnostically and clears only sent drafts", () => {
    const a = attachDraftAdded(INITIAL_ATTACHMENTS, { label: "a.png" });
    const b = attachDraftAdded(a.state, { label: "b.pdf" });
    const c = attachDraftAdded(b.state, { label: "c.txt" });
    let state = attachUploadSucceeded(c.state, a.clientId, summary("img-1", { kind: "image" }));
    state = attachUploadSucceeded(state, b.clientId, summary("doc-1", { kind: "document" }));
    expect(readyAttachmentIds(state)).toEqual(["img-1", "doc-1"]);
    const sent = clearSentDrafts(state, ["img-1", "doc-1"]);
    expect(sent.state.drafts.map((draft) => draft.label)).toEqual(["c.txt"]);
    expect(sent.removed).toHaveLength(2);
    expect(clearSentDrafts(state, []).state).toBe(state);
  });

  it("turns runtime-missing ids into error drafts", () => {
    const a = attachDraftAdded(INITIAL_ATTACHMENTS, { label: "a.png", retryable: true });
    const ready = attachUploadSucceeded(a.state, a.clientId, summary("img-1"));
    const missing = markAttachmentsMissing(ready, ["img-1"], "Attachment expired");
    expect(missing.drafts[0]).toMatchObject({
      status: "error",
      error: "Attachment expired",
      errorCode: "attachment_missing",
      retryable: true
    });
    expect(missing.drafts[0]?.ipcId).toBeUndefined();
    expect(readyAttachmentIds(missing)).toEqual([]);
    expect(markAttachmentsMissing(ready, ["other"], "x")).toBe(ready);
  });
});

describe("readAttachResult", () => {
  it("reads the unified success shape from attachment.id", () => {
    const result = readAttachResult({
      success: true,
      id: "top-id",
      filename: "shot.png",
      attachment: {
        id: "att-1",
        kind: "image",
        mediaClass: "image",
        mediaType: "image/png",
        label: "shot.png",
        originalPath: "/data/att-1.png",
        bytes: 1200,
        sourceHash: "abc",
        status: "limited",
        limitation: { code: "downscaled", message: "Image was downscaled" }
      }
    });
    expect(result).toEqual({
      ok: true,
      summary: {
        id: "att-1",
        label: "shot.png",
        kind: "image",
        mediaClass: "image",
        mediaType: "image/png",
        bytes: 1200,
        status: "limited",
        limitation: { code: "downscaled", message: "Image was downscaled" }
      }
    });
  });

  it("falls back to the top-level id when the summary is absent", () => {
    expect(readAttachResult({ success: true, id: "doc-9", filename: "b.pdf" })).toEqual({
      ok: true,
      summary: { id: "doc-9", label: "b.pdf", status: "ready" }
    });
  });

  it("surfaces runtime refusals with reason and code", () => {
    expect(
      readAttachResult({
        success: false,
        code: "attachment_pending_limit",
        reason: "Too many pending attachments",
        error: "Too many pending attachments"
      })
    ).toEqual({
      ok: false,
      code: "attachment_pending_limit",
      reason: "Too many pending attachments"
    });
    expect(readAttachResult({ success: false, error: "boom" })).toEqual({
      ok: false,
      reason: "boom"
    });
    expect(readAttachResult(null)).toEqual({ ok: false, reason: "Upload failed" });
    expect(readAttachResult({ success: true })).toEqual({ ok: false, reason: "Upload failed" });
  });
});
