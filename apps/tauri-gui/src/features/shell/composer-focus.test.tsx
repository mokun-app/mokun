// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  COMPOSER_FOCUS_FRAMES,
  requestComposerFocus,
  type ComposerFocusHost
} from "./composer-focus.js";

/** A frame clock the test steps by hand. */
function manualHost(): { host: ComposerFocusHost; step: (frames?: number) => void } {
  const queue = new Map<number, () => void>();
  let next = 1;
  const host: ComposerFocusHost = {
    doc: document,
    requestFrame: (run) => {
      const id = next++;
      queue.set(id, run);
      return id;
    },
    cancelFrame: (id) => void queue.delete(id)
  };
  const step = (frames = 1): void => {
    for (let i = 0; i < frames; i += 1) {
      const pending = [...queue.entries()];
      queue.clear();
      for (const [, run] of pending) run();
    }
  };
  return { host, step };
}

afterEach(() => {
  document.body.innerHTML = "";
});

function mount(html: string): void {
  document.body.innerHTML = html;
}

describe("requestComposerFocus", () => {
  it("lands in the composer after a new chat, from a focused button or from the body", () => {
    mount(
      '<button id="new">New chat</button><textarea class="cx-composer-input" aria-label="Message"></textarea>'
    );
    (document.getElementById("new") as HTMLElement).focus();
    const { host, step } = manualHost();
    requestComposerFocus(host);
    step();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Message");
  });

  it("waits for a composer that is not there or not enabled yet", () => {
    const { host, step } = manualHost();
    requestComposerFocus(host);
    step(3);
    expect(document.activeElement).toBe(document.body);
    mount('<textarea class="cx-composer-input" aria-label="Message" disabled></textarea>');
    step();
    expect(document.activeElement).toBe(document.body);
    (document.querySelector("textarea") as HTMLTextAreaElement).disabled = false;
    step();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Message");
  });

  it("takes focus back from a closing dialog's trigger", () => {
    mount(
      '<button id="trigger">Open</button><textarea class="cx-composer-input" aria-label="Message"></textarea>'
    );
    const { host, step } = manualHost();
    requestComposerFocus(host);
    step();
    (document.getElementById("trigger") as HTMLElement).focus();
    step();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Message");
  });

  it("leaves another text field and an open dialog alone", () => {
    mount(
      '<input id="rename" /><div role="dialog"><button id="ok">OK</button></div><textarea class="cx-composer-input" aria-label="Message"></textarea>'
    );
    const { host, step } = manualHost();
    requestComposerFocus(host);
    (document.getElementById("rename") as HTMLElement).focus();
    step();
    expect(document.activeElement?.id).toBe("rename");
    (document.getElementById("ok") as HTMLElement).focus();
    step();
    expect(document.activeElement?.id).toBe("ok");
  });

  it("stops at the user's own key or click, and after its frames", () => {
    mount(
      '<button id="b">B</button><textarea class="cx-composer-input" aria-label="Message"></textarea>'
    );
    const first = manualHost();
    requestComposerFocus(first.host);
    document.dispatchEvent(new Event("pointerdown"));
    (document.getElementById("b") as HTMLElement).focus();
    first.step(2);
    expect(document.activeElement?.id).toBe("b");

    const second = manualHost();
    requestComposerFocus(second.host);
    second.step(COMPOSER_FOCUS_FRAMES + 1);
    (document.getElementById("b") as HTMLElement).focus();
    second.step();
    expect(document.activeElement?.id).toBe("b");
  });
});
