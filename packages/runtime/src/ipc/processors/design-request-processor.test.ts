import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ComposerAdmissionLedger } from "../../agent/composer/composer-admission-ledger.js";
import { chatSessionRoot } from "../../workspace/chat-session-layout.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";

const sends = vi.hoisted(() => ({
  admitSendOnce: vi.fn<(deps: IpcServerDeps, params: unknown) => Promise<unknown>>()
}));
vi.mock("./generation-send.js", () => ({ admitSendOnce: sends.admitSendOnce }));
// No Chromium in unit tests: an improve's render is simply unavailable.
vi.mock("../../tools/browser-verify/render-export.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../tools/browser-verify/render-export.js")>()),
  rasterizeHtml: vi.fn(async () => null)
}));

const { handleDesignRequestAction } = await import("./design-request-processor.js");

function setup() {
  const project = makeTempDirSync("mokun-design-request-");
  const page = path.join(chatSessionRoot(project, "sess-1"), "artifacts", "home", "index.html");
  mkdirSync(path.dirname(page), { recursive: true });
  writeFileSync(page, "<html><head><title>Home</title></head><body></body></html>");
  let focused = "sess-1";
  const moments: Array<Record<string, unknown>> = [];
  const admitted: string[] = [];
  const detached: string[] = [];
  const deps = {
    get store() {
      const sessionId = focused;
      return {
        getState: () => ({ sessionId, messages: [], generating: false }),
        subscribe: () => () => undefined
      };
    },
    get agentController() {
      return {
        composerAdmissions: ledgers.get(focused)!,
        recordDesignMoment: (moment: Record<string, unknown>) => moments.push(moment)
      };
    },
    resolveChatProjectRoots: () => [project],
    attachments: {
      admitReference: vi.fn(async () => {
        admitted.push(`ref-${admitted.length}`);
        return { id: admitted[admitted.length - 1]!, kind: "reference" };
      }),
      detach: vi.fn(async (id: string) => void detached.push(id))
    }
  } as unknown as IpcServerDeps;
  const ledgers = new Map([
    ["sess-1", new ComposerAdmissionLedger()],
    ["sess-2", new ComposerAdmissionLedger()]
  ]);
  return { deps, admitted, detached, moments, focus: (id: string) => (focused = id) };
}

const REQUEST = { kind: "improve", ref: "artifacts/home/index.html", clientMessageId: "req-1" };

describe("requestDesignAction", () => {
  beforeEach(() => {
    sends.admitSendOnce.mockReset();
  });

  it("answers a repeated clientMessageId with the first outcome and sends nothing twice", async () => {
    const { deps, admitted } = setup();
    sends.admitSendOnce.mockResolvedValue({ success: true });
    const first = await handleDesignRequestAction({ deps }, "requestDesignAction", REQUEST);
    const again = await handleDesignRequestAction({ deps }, "requestDesignAction", REQUEST);
    expect(first).toMatchObject({ result: { success: true } });
    expect(again).toMatchObject({ result: { success: true, duplicate: true } });
    expect(sends.admitSendOnce).toHaveBeenCalledTimes(1);
    expect(admitted).toHaveLength(1);
  });

  it("releases the attachments of a request whose send failed, and lets a retry run", async () => {
    const { deps, detached } = setup();
    sends.admitSendOnce.mockResolvedValueOnce({ success: false, reason: "busy" });
    const failed = await handleDesignRequestAction({ deps }, "requestDesignAction", REQUEST);
    expect(failed).toMatchObject({ result: { success: false, error: "busy" } });
    expect(detached).toEqual(["ref-0"]);
    sends.admitSendOnce.mockResolvedValueOnce({ success: true });
    const retry = await handleDesignRequestAction({ deps }, "requestDesignAction", REQUEST);
    expect(retry).toMatchObject({ result: { success: true } });
    expect(retry).not.toMatchObject({ result: { duplicate: true } });
  });

  it("answers a send refused without a reason, and a request that cannot be prepared, with codes", async () => {
    const { deps } = setup();
    sends.admitSendOnce.mockResolvedValueOnce({ success: false });
    expect(
      await handleDesignRequestAction({ deps }, "requestDesignAction", {
        ...REQUEST,
        clientMessageId: undefined
      })
    ).toMatchObject({ result: { success: false, code: "send_failed" } });

    (deps.attachments as unknown as Record<string, unknown>).admitReference = vi.fn(async () => {
      throw new Error("disk full");
    });
    expect(
      await handleDesignRequestAction({ deps }, "requestDesignAction", {
        ...REQUEST,
        clientMessageId: undefined
      })
    ).toMatchObject({
      result: {
        success: false,
        code: "request_failed",
        error: expect.stringContaining("disk full")
      }
    });
  });

  it("releases the attachments when the send throws (a caller that gave up)", async () => {
    const { deps, detached } = setup();
    sends.admitSendOnce.mockRejectedValueOnce(new Error("abandoned"));
    await expect(
      handleDesignRequestAction({ deps }, "requestDesignAction", REQUEST)
    ).rejects.toThrow("abandoned");
    expect(detached).toEqual(["ref-0"]);
  });

  it("records a moment a client reports, and refuses one it cannot", async () => {
    const { deps, moments } = setup();
    const report = (params: unknown) =>
      handleDesignRequestAction({ deps }, "reportDesignTiming", params);
    expect(
      await report({ moment: "edit_painted", durationMs: 42, variant: "style" })
    ).toMatchObject({ handled: true, result: { success: true } });
    expect(moments).toEqual([
      { moment: "edit_painted", outcome: "ok", durationMs: 42, variant: "style" }
    ]);
    for (const bad of [
      { moment: "first_draft", durationMs: 5 },
      { moment: "edit_painted", durationMs: -1 },
      { moment: "edit_painted", durationMs: Number.NaN },
      { moment: "edit_painted" }
    ]) {
      expect(await report(bad)).toMatchObject({
        result: { success: false, code: "invalid_params" }
      });
    }
    expect(moments).toHaveLength(1);
  });

  it("keeps sending into the chat the request started in when focus moves meanwhile", async () => {
    const { deps, focus } = setup();
    sends.admitSendOnce.mockImplementation(async (sendDeps) => {
      focus("sess-2");
      expect(sendDeps.store.getState().sessionId).toBe("sess-1");
      return { success: true };
    });
    await handleDesignRequestAction({ deps }, "requestDesignAction", REQUEST);
    expect(sends.admitSendOnce).toHaveBeenCalledTimes(1);
  });

  it("answers typed failures for an unusable request", async () => {
    const { deps } = setup();
    const call = (params: unknown) =>
      handleDesignRequestAction({ deps }, "requestDesignAction", params);
    expect(await call({ kind: "nope", ref: "artifacts/home/index.html" })).toMatchObject({
      result: { success: false, code: "invalid_params" }
    });
    expect(await call({ kind: "improve", ref: "artifacts/gone/index.html" })).toMatchObject({
      result: { success: false, code: "page_not_found" }
    });
    expect(sends.admitSendOnce).not.toHaveBeenCalled();
  });
});
