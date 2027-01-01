// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { mountWhiteboardEditor, type WhiteboardEditorHandle } from "./editor.js";
import type { SaveResult, WhiteboardHost } from "./host.js";

let editor: WhiteboardEditorHandle | undefined;

afterEach(() => {
  editor?.destroy();
  editor = undefined;
  document.body.replaceChildren();
  vi.useRealTimers();
});

function mount(answer: () => Promise<SaveResult> = async () => ({ ok: true })) {
  const saved: WhiteboardSpec[] = [];
  const host: WhiteboardHost = {
    kind: "mokun",
    savedLabel: "Saved",
    canSendToChat: false,
    save: (spec) => {
      saved.push(spec);
      return answer();
    },
    exportFile: () => ({ ok: true })
  };
  const container = document.body.appendChild(document.createElement("div"));
  editor = mountWhiteboardEditor(container, {
    spec: normalizeWhiteboardSpec({
      elements: [{ id: "a", sticky: "before", x: 0, y: 0, w: 100, h: 100 }],
      comments: [{ id: "c", anchor: { elementId: "a" }, text: "", author: "user" }]
    }).spec,
    revision: "r1",
    host
  });
  const shadow = container.shadowRoot!;
  const press = (key: string, extra: KeyboardEventInit = {}) =>
    shadow.querySelector(".wb")!.dispatchEvent(new KeyboardEvent("keydown", { key, ...extra }));
  return { editor, shadow, saved, press };
}

describe("flushing before the editor goes", () => {
  it("commits an open text field and resolves once the host has answered", async () => {
    let acknowledge: (result: SaveResult) => void = () => undefined;
    const { editor, shadow, saved, press } = mount(
      () => new Promise((resolve) => (acknowledge = resolve))
    );
    press("a", { metaKey: true });
    press("Enter");
    shadow.querySelector<HTMLElement>(".wb-editor-field")!.textContent = "typed last";

    let done = false;
    const flushed = editor.flush().then(() => (done = true));
    expect(saved).toHaveLength(1);
    expect(JSON.stringify(saved[0])).toContain("typed last");
    expect(done).toBe(false);
    acknowledge({ ok: true, revision: "r2" });
    await flushed;
    await editor.flush();
    expect(saved).toHaveLength(1);
  });

  it("writes a comment still inside its typing pause", async () => {
    const { editor, shadow, saved, press } = mount();
    press("a", { metaKey: true });
    shadow.querySelector(".wb-pin")!.dispatchEvent(new Event("pointerdown"));
    const field = shadow.querySelector<HTMLTextAreaElement>(".wb-card textarea")!;
    field.value = "move this up";
    field.dispatchEvent(new Event("input"));
    await editor.flush();
    expect(saved.at(-1)?.comments?.[0]?.text).toBe("move this up");
  });

  it("leaves no write waiting once the editor is gone", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { editor, shadow, press } = mount();
    press("a", { metaKey: true });
    shadow.querySelector(".wb-pin")!.dispatchEvent(new Event("pointerdown"));
    const before = vi.getTimerCount();
    const field = shadow.querySelector<HTMLTextAreaElement>(".wb-card textarea")!;
    field.value = "too late";
    field.dispatchEvent(new Event("input"));
    expect(vi.getTimerCount()).toBe(before + 1);
    editor.destroy();
    expect(vi.getTimerCount()).toBeLessThanOrEqual(before);
  });

  it("gives up on a host that refuses, and does nothing once the editor is gone", async () => {
    const { editor, saved, press } = mount(async () => ({ ok: false, error: "offline" }));
    press("a", { metaKey: true });
    press("ArrowRight");
    await editor.flush();
    expect(saved).toHaveLength(1);
    editor.destroy();
    await editor.flush();
    expect(saved).toHaveLength(1);
  });

  it("saves what was changed while an earlier save was on the wire", async () => {
    const answers: Array<(result: SaveResult) => void> = [];
    const { editor, saved, press } = mount(() => new Promise((resolve) => answers.push(resolve)));
    press("a", { metaKey: true });
    press("ArrowRight");
    const first = editor.saveNow();
    press("ArrowRight");
    const flushed = editor.flush();
    answers[0]!({ ok: true, revision: "r2" });
    await first;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(saved).toHaveLength(2);
    answers[1]!({ ok: true, revision: "r3" });
    await flushed;
  });
});
