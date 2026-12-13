import { describe, expect, it, vi } from "vitest";
import { ATTACHMENT_LIMITS, type ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import {
  AttachmentController,
  readAttachEnvelope,
  type AttachmentPorts
} from "./attachment-controller.js";

function ok(result: unknown): ExecuteOutcome {
  return { kind: "ok", id: "r", result } as ExecuteOutcome;
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function attached(id: string, label: string, extra: Record<string, unknown> = {}): unknown {
  return {
    success: true,
    id,
    filename: label,
    attachment: {
      id,
      kind: "document",
      mediaClass: "document",
      mediaType: "text/plain",
      label,
      originalPath: `/data/${id}`,
      bytes: 4,
      sourceHash: "h",
      status: "ready",
      ...extra
    }
  };
}

function controller(overrides: Partial<AttachmentPorts> = {}): {
  controller: AttachmentController;
  calls: Array<{ method: string; params: unknown }>;
} {
  const calls: Array<{ method: string; params: unknown }> = [];
  const ports: AttachmentPorts = {
    execute: async (method, params) => {
      calls.push({ method, params });
      if (method === "attach") {
        const filename = (params as { filename: string }).filename;
        return ok(attached(`id-${filename}`, filename));
      }
      return ok({ success: true });
    },
    readBase64: async () => "ZGF0YQ==",
    ...overrides
  };
  return { controller: new AttachmentController(ports), calls };
}

describe("AttachmentController", () => {
  it("uploads in-memory files through the kind-agnostic attach action", async () => {
    const { controller: c, calls } = controller();
    await c.attachFiles([
      new File(["a"], "a.png", { type: "image/png" }),
      new File(["b"], "b.pdf")
    ]);
    expect(calls.map((call) => call.method)).toEqual(["attach", "attach"]);
    expect(calls[0]?.params).toEqual({ data: "ZGF0YQ==", filename: "a.png" });
    expect(c.readyIds()).toEqual(["id-a.png", "id-b.pdf"]);
    expect(c.getSnapshot().drafts.every((draft) => draft.retryable)).toBe(true);
  });

  it("refuses oversize inline files before reading them", async () => {
    const readBase64 = vi.fn(async () => "x");
    const { controller: c, calls } = controller({ readBase64 });
    const big = new File(["x"], "movie.mov");
    Object.defineProperty(big, "size", { value: ATTACHMENT_LIMITS.maxInlineBytes + 1 });
    await c.attachFiles([big]);
    expect(readBase64).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    expect(c.getSnapshot().drafts[0]).toMatchObject({
      status: "error",
      errorCode: "attachment_too_large"
    });
  });

  it("shows runtime refusals and retries from the retained source", async () => {
    let attempts = 0;
    const { controller: c } = controller({
      execute: async () => {
        attempts += 1;
        return attempts === 1
          ? ok({ success: false, code: "attachment_unreadable", reason: "Unreadable", error: "x" })
          : ok(attached("id-1", "a.txt"));
      }
    });
    await c.attachFiles([new File(["a"], "a.txt")]);
    const draft = c.getSnapshot().drafts[0];
    expect(draft).toMatchObject({ status: "error", error: "Unreadable", retryable: true });
    await c.retry(draft?.clientId ?? "");
    expect(c.getSnapshot().drafts[0]).toMatchObject({ status: "ready", ipcId: "id-1" });
  });

  it("reports transport failures on the chip", async () => {
    const { controller: c } = controller({
      execute: async () =>
        ({ kind: "transportError", id: "r", message: "socket closed" }) as ExecuteOutcome
    });
    await c.attachFiles([new File(["a"], "a.txt")]);
    expect(c.getSnapshot().drafts[0]).toMatchObject({ status: "error", error: "socket closed" });
  });

  it("attaches native grants through the Rust grant command without reading bytes", async () => {
    const attachFromGrant = vi.fn(async (grantId: string) => ({
      id: "x",
      result: attached(`id-${grantId}`, "shot.png", { kind: "image", mediaClass: "image" })
    }));
    const readBase64 = vi.fn(async () => "x");
    const { controller: c, calls } = controller({ attachFromGrant, readBase64 });
    await c.attachGrants([{ grantId: "g1", name: "shot.png" }]);
    expect(attachFromGrant).toHaveBeenCalledWith("g1");
    expect(readBase64).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    expect(c.getSnapshot().drafts[0]).toMatchObject({
      status: "ready",
      ipcId: "id-g1",
      summary: { kind: "image" }
    });
    expect(c.getSnapshot().drafts[0]?.retryable).toBeUndefined();
  });

  it("surfaces native envelope errors", async () => {
    const { controller: c } = controller({
      attachFromGrant: async () => ({ id: "x", error: { code: -1, message: "grant expired" } })
    });
    await c.attachGrants([{ grantId: "g1", name: "a.txt" }]);
    expect(c.getSnapshot().drafts[0]).toMatchObject({ status: "error", error: "grant expired" });
  });

  it("detaches an upload that finishes after its draft was removed", async () => {
    const pending = deferred<ExecuteOutcome>();
    const calls: Array<{ method: string; params: unknown }> = [];
    const c = new AttachmentController({
      execute: (method, params) => {
        calls.push({ method, params });
        return method === "attach" ? pending.promise : Promise.resolve(ok({ success: true }));
      },
      readBase64: async () => "x"
    });
    const upload = c.attachFiles([new File(["a"], "a.txt")]);
    await vi.waitFor(() => expect(calls.map((call) => call.method)).toContain("attach"));
    expect(c.uploading()).toBe(true);
    c.clearAll();
    expect(c.getSnapshot().drafts).toEqual([]);
    pending.resolve(ok(attached("late-1", "a.txt")));
    await upload;
    expect(calls.at(-1)).toEqual({ method: "detach", params: { id: "late-1" } });
    expect(c.readyIds()).toEqual([]);
  });

  it("clears and detaches admitted drafts, revoking preview urls", async () => {
    const revoke = vi.fn();
    const { controller: c, calls } = controller({
      createPreviewUrl: () => "blob:preview-1",
      revokePreviewUrl: revoke
    });
    await c.attachFiles([new File(["a"], "a.png", { type: "image/png" })]);
    expect(c.getSnapshot().drafts[0]?.previewUrl).toBe("blob:preview-1");
    c.clearAll();
    expect(calls.at(-1)).toEqual({ method: "detach", params: { id: "id-a.png" } });
    expect(revoke).toHaveBeenCalledWith("blob:preview-1");
  });

  it("marks sent drafts consumed and missing ids as errors", async () => {
    const { controller: c } = controller();
    await c.attachFiles([new File(["a"], "a.txt"), new File(["b"], "b.txt")]);
    c.markMissing(["id-b.txt"], "Attachment expired");
    expect(c.readyIds()).toEqual(["id-a.txt"]);
    c.markSent(["id-a.txt"]);
    expect(c.getSnapshot().drafts.map((draft) => draft.label)).toEqual(["b.txt"]);
    expect(c.getSnapshot().drafts[0]).toMatchObject({ errorCode: "attachment_missing" });
  });

  it("removes a ready draft with a detach", async () => {
    const { controller: c, calls } = controller();
    await c.attachFiles([new File(["a"], "a.txt")]);
    c.remove(c.getSnapshot().drafts[0]?.clientId ?? "");
    expect(calls.at(-1)).toEqual({ method: "detach", params: { id: "id-a.txt" } });
    expect(c.getSnapshot().drafts).toEqual([]);
  });
});

describe("readAttachEnvelope", () => {
  it("reads result and error envelopes", () => {
    expect(readAttachEnvelope({ result: attached("a", "a.txt") })).toMatchObject({ ok: true });
    expect(readAttachEnvelope({ error: { message: "nope" } })).toEqual({
      ok: false,
      reason: "nope"
    });
    expect(readAttachEnvelope(undefined)).toEqual({ ok: false, reason: "Upload failed" });
  });
});

describe("AttachmentController.adoptAdmitted", () => {
  it("turns a runtime-admitted pick into one ready chip and reports refusals", () => {
    const { controller: c, calls } = controller();
    const result = attached("att-pick", "button · Sign in.md");
    expect(c.adoptAdmitted(result)).toMatchObject({ ok: true });
    expect(c.adoptAdmitted(result)).toMatchObject({ ok: true });
    expect(c.getSnapshot().drafts).toEqual([
      expect.objectContaining({ status: "ready", ipcId: "att-pick", label: "button · Sign in.md" })
    ]);
    expect(c.readyIds()).toEqual(["att-pick"]);
    expect(calls).toEqual([]);
    expect(
      c.adoptAdmitted({ success: false, reason: "There is no element at that point." })
    ).toEqual({ ok: false, reason: "There is no element at that point." });
    expect(c.getSnapshot().drafts).toHaveLength(1);
  });
});

describe("AttachmentController provisional reference", () => {
  const reference = (selector: string) => ({
    kind: "browser_element" as const,
    url: "pages/home.html",
    tag: "h1",
    selector,
    name: "Welcome"
  });
  const pick = (key: string, admit = vi.fn(async () => ok(attached("att-1", "h1 · Welcome")))) => ({
    key,
    reference: reference("h1"),
    admit
  });

  it("shows a chip that is no attachment: nothing is admitted, no id is sent", () => {
    const { controller: c, calls } = controller();
    const entry = pick("pick-1");
    c.setProvisional(entry);
    expect(c.getSnapshot().drafts).toEqual([
      expect.objectContaining({ status: "provisional", provisionalKey: "pick-1" })
    ]);
    expect(c.readyIds()).toEqual([]);
    expect(c.uploading()).toBe(false);
    expect(entry.admit).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("replaces the chip by the next pick and drops it when the pick ends", () => {
    const { controller: c } = controller();
    c.setProvisional(pick("pick-1"));
    c.setProvisional(pick("pick-2"));
    expect(c.getSnapshot().drafts.map((draft) => draft.provisionalKey)).toEqual(["pick-2"]);
    c.setProvisional(null);
    expect(c.getSnapshot().drafts).toEqual([]);
  });

  it("keeps a chip the user removed away for that pick, and shows the next pick's", () => {
    const { controller: c } = controller();
    c.setProvisional(pick("pick-1"));
    c.remove(c.getSnapshot().drafts[0]!.clientId);
    c.setProvisional(pick("pick-1"));
    expect(c.getSnapshot().drafts).toEqual([]);
    c.setProvisional(pick("pick-2"));
    expect(c.getSnapshot().drafts).toHaveLength(1);
  });

  it("admits the pick when a message is sent, and the same chip becomes a ready one", async () => {
    const { controller: c, calls } = controller();
    const entry = pick("pick-1");
    c.setProvisional(entry);
    expect(await c.admitProvisional()).toMatchObject({ ok: true });
    expect(entry.admit).toHaveBeenCalledOnce();
    expect(c.readyIds()).toEqual(["att-1"]);
    expect(c.getSnapshot().drafts).toHaveLength(1);
    expect(calls).toEqual([]);
    // The send consumed it: the same pick shows no chip again.
    c.markSent(["att-1"]);
    c.setProvisional(pick("pick-1"));
    expect(c.getSnapshot().drafts).toEqual([]);
    expect(await c.admitProvisional()).toBeNull();
  });

  it("answers a refusal with its reason and keeps the chip for the next send", async () => {
    const { controller: c } = controller();
    const refused = vi
      .fn()
      .mockResolvedValueOnce(ok({ success: false, reason: "The page moved." }))
      .mockResolvedValueOnce(ok(attached("att-2", "h1 · Welcome")));
    c.setProvisional(pick("pick-1", refused));
    expect(await c.admitProvisional()).toEqual({ ok: false, reason: "The page moved." });
    expect(c.getSnapshot().drafts).toEqual([expect.objectContaining({ status: "provisional" })]);
    expect(await c.admitProvisional()).toMatchObject({ ok: true });
    expect(c.readyIds()).toEqual(["att-2"]);
  });

  it("releases an admission whose chip was removed while it was on its way", async () => {
    const { controller: c, calls } = controller();
    const slow = deferred<ExecuteOutcome>();
    c.setProvisional(
      pick(
        "pick-1",
        vi.fn(() => slow.promise)
      )
    );
    const admitting = c.admitProvisional();
    c.remove(c.getSnapshot().drafts[0]!.clientId);
    slow.resolve(ok(attached("att-3", "h1 · Welcome")));
    await admitting;
    expect(c.readyIds()).toEqual([]);
    await vi.waitFor(() => expect(calls).toEqual([{ method: "detach", params: { id: "att-3" } }]));
  });
});
