import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ComposerAdmissionLedger } from "../../agent/composer/composer-admission-ledger.js";
import { readArtifactComments, updateArtifactComments } from "../../chat/artifact-comments.js";
import { chatSessionRoot } from "../../workspace/chat-session-layout.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";

const sends = vi.hoisted(() => ({
  admitSendOnce: vi.fn<(deps: IpcServerDeps, params: unknown) => Promise<unknown>>()
}));
vi.mock("./generation-send.js", () => ({ admitSendOnce: sends.admitSendOnce }));

const { handleDesignRequestAction } = await import("./design-request-processor.js");

const PAGE_HTML =
  '<html><body><nav id="nav">Die Einheit</nav><footer id="foot">Impressum</footer></body></html>';

function anchor(selector: string, label: string) {
  return {
    selector,
    label,
    rect: { x: 0, y: 0, width: 10, height: 10 },
    viewport: { width: 100, height: 100 }
  };
}

function setup() {
  const project = makeTempDirSync("mokun-design-comments-");
  const pageAbs = path.join(chatSessionRoot(project, "sess-1"), "artifacts", "home", "index.html");
  mkdirSync(path.dirname(pageAbs), { recursive: true });
  writeFileSync(pageAbs, PAGE_HTML);
  const references: Array<Record<string, unknown>> = [];
  const detached: string[] = [];
  const notified: string[][] = [];
  const deps = {
    store: {
      getState: () => ({ sessionId: "sess-1", messages: [], generating: false }),
      subscribe: () => () => undefined
    },
    agentController: { composerAdmissions: new ComposerAdmissionLedger() },
    resolveChatProjectRoots: () => [project],
    notifyWorkspaceFilesChanged: (paths: string[]) => notified.push(paths),
    attachments: {
      admitReference: vi.fn(async (input: Record<string, unknown>) => {
        references.push(input);
        return { id: `ref-${references.length - 1}`, kind: "reference" };
      }),
      detach: vi.fn(async (id: string) => void detached.push(id))
    }
  } as unknown as IpcServerDeps;
  const pin = (text: string, selector = "#nav", label = "Hauptnavigation") => {
    const file = readArtifactComments(pageAbs);
    const added = updateArtifactComments(pageAbs, file.revision, [
      { op: "add", anchor: anchor(selector, label), text }
    ]);
    if (!added.ok) throw new Error("refused");
    return added.file.comments[added.file.comments.length - 1]!;
  };
  return { deps, pageAbs, references, detached, notified, pin };
}

const SEND = { sessionId: "sess-1", path: "artifacts/home/index.html" };

describe("sendArtifactComments", () => {
  beforeEach(() => sends.admitSendOnce.mockReset());

  it("sends the user's words with one chip per pin and marks the pin sent", async () => {
    const { deps, pageAbs, references, notified, pin } = setup();
    const first = pin("mach das fancinger");
    sends.admitSendOnce.mockResolvedValue({ success: true, queued: true });
    const outcome = await handleDesignRequestAction({ deps }, "sendArtifactComments", SEND);
    expect(outcome).toMatchObject({
      handled: true,
      result: { success: true, sentIds: [first.id], queued: true, revision: 2 }
    });
    expect(sends.admitSendOnce.mock.calls[0]![1]).toEqual({
      text: "mach das fancinger",
      attachments: ["ref-0"]
    });
    expect(references[0]).toMatchObject({
      label: "Hauptnavigation",
      reference: {
        kind: "browser_element",
        tag: "nav",
        selector: "#nav",
        name: "Hauptnavigation",
        selectors: ["#nav"]
      }
    });
    expect(String(references[0]!.markdown)).toContain("- CSS selector: `#nav`");
    expect(readArtifactComments(pageAbs).comments[0]!.sentAt).toBeDefined();
    expect(notified).toHaveLength(1);
  });

  it("words several pins one line each, in pin order, and honours pinIds", async () => {
    const { deps, pin } = setup();
    const nav = pin("mach das fancinger");
    const foot = pin("mehr Luft", "#foot", "Fußzeile");
    sends.admitSendOnce.mockResolvedValue({ success: true });
    await handleDesignRequestAction({ deps }, "sendArtifactComments", SEND);
    expect(sends.admitSendOnce.mock.calls[0]![1]).toMatchObject({
      text: "Hauptnavigation: mach das fancinger\nFußzeile: mehr Luft",
      attachments: ["ref-0", "ref-1"]
    });
    sends.admitSendOnce.mockClear();
    const again = await handleDesignRequestAction({ deps }, "sendArtifactComments", {
      ...SEND,
      pinIds: [foot.id]
    });
    expect(again).toMatchObject({ result: { success: true, sentIds: [foot.id] } });
    expect(nav.id).not.toBe(foot.id);
    expect(sends.admitSendOnce.mock.calls[0]![1]).toMatchObject({ text: "mehr Luft" });
  });

  it("gives a detached pin a chip without selectors", async () => {
    const { deps, pageAbs, references, pin } = setup();
    pin("weg damit", "#foot", "Banner");
    writeFileSync(pageAbs, '<html><body><nav id="nav">Die Einheit</nav></body></html>');
    sends.admitSendOnce.mockResolvedValue({ success: true });
    await handleDesignRequestAction({ deps }, "sendArtifactComments", SEND);
    const reference = references[0]!.reference as Record<string, unknown>;
    expect(reference).not.toHaveProperty("selectors");
    expect(String(references[0]!.markdown)).toContain("no longer on the page");
  });

  it("fails nothing_to_send without a sendable pin, and sends nothing", async () => {
    const { deps } = setup();
    expect(await handleDesignRequestAction({ deps }, "sendArtifactComments", SEND)).toMatchObject({
      result: { success: false, code: "nothing_to_send" }
    });
    expect(sends.admitSendOnce).not.toHaveBeenCalled();
  });

  it("keeps the pins open and releases the chips when the send fails", async () => {
    const { deps, pageAbs, detached, pin } = setup();
    pin("mach das fancinger");
    sends.admitSendOnce.mockResolvedValue({ success: false, reason: "busy" });
    expect(await handleDesignRequestAction({ deps }, "sendArtifactComments", SEND)).toMatchObject({
      result: { success: false, error: "busy" }
    });
    expect(detached).toEqual(["ref-0"]);
    expect(readArtifactComments(pageAbs).comments[0]!.sentAt).toBeUndefined();
  });
});
