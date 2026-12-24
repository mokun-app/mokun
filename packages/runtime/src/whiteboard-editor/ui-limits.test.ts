// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { normalizeWhiteboardSpec, WHITEBOARD_LIMITS } from "../tools/whiteboard-spec.js";
import { mountWhiteboardEditor, type WhiteboardEditorHandle } from "./editor.js";
import type { WhiteboardHost } from "./host.js";
import { fittingText, limitField } from "./ui-limits.js";

let editor: WhiteboardEditorHandle | undefined;

afterEach(() => {
  editor?.destroy();
  editor = undefined;
  document.body.replaceChildren();
});

function mount() {
  const host: WhiteboardHost = {
    kind: "mokun",
    savedLabel: "Saved",
    canSendToChat: false,
    save: async () => ({ ok: true }),
    exportFile: () => ({ ok: true })
  };
  const container = document.body.appendChild(document.createElement("div"));
  editor = mountWhiteboardEditor(container, {
    spec: normalizeWhiteboardSpec({
      elements: [{ id: "a", sticky: "quay", x: 0, y: 0, w: 100, h: 100 }],
      comments: [{ id: "c", anchor: { elementId: "a" }, text: "", author: "user" }]
    }).spec,
    revision: "r1",
    host
  });
  const shadow = container.shadowRoot!;
  const press = (key: string, extra: KeyboardEventInit = {}) =>
    shadow.querySelector(".wb")!.dispatchEvent(new KeyboardEvent("keydown", { key, ...extra }));
  const counter = () => shadow.querySelector<HTMLElement>(".wb-limit")!;
  return { shadow, press, counter };
}

function type(field: HTMLTextAreaElement | HTMLElement, text: string): void {
  if (field instanceof HTMLTextAreaElement) field.value = text;
  else field.textContent = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("field limits in the editor", () => {
  it("counts a comment near its limit and marks it full at the limit", () => {
    const { shadow, press, counter } = mount();
    press("a", { metaKey: true });
    shadow.querySelector(".wb-pin")!.dispatchEvent(new Event("pointerdown"));
    const field = shadow.querySelector<HTMLTextAreaElement>(".wb-card textarea")!;
    const max = WHITEBOARD_LIMITS.commentChars;
    expect(field.maxLength).toBe(max);

    type(field, "short");
    expect(counter().style.display).toBe("none");
    type(field, "n".repeat(max - 10));
    expect(counter().textContent).toBe(`${max - 10}/${max}`);
    expect(counter().classList.contains("is-full")).toBe(false);
    type(field, "n".repeat(max));
    expect(counter().classList.contains("is-full")).toBe(true);
  });

  it("refuses a keystroke past the limit of a rich text field", () => {
    const { shadow, press, counter } = mount();
    press("a", { metaKey: true });
    press("Enter");
    const field = shadow.querySelector<HTMLElement>(".wb-editor-field.is-rich")!;
    const max = WHITEBOARD_LIMITS.textChars;
    type(field, "n".repeat(max));
    window.getSelection()!.removeAllRanges();

    const key = new InputEvent("beforeinput", {
      inputType: "insertText",
      data: "x",
      bubbles: true,
      cancelable: true
    });
    field.dispatchEvent(key);

    expect(key.defaultPrevented).toBe(true);
    expect(counter().textContent).toBe(`${max}/${max}`);
  });

  it("keeps what of a paste still fits", () => {
    const field = limitField(document.createElement("div"), 10);
    field.textContent = "harbor ";

    expect(fittingText(field, "lights")).toBe("lig");
  });
});
