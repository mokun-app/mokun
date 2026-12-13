// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createFocusTrap, getFocusableElements } from "./focus-manager.js";

function mount(html: string): HTMLElement {
  const host = document.createElement("div");
  // Programmatically focusable, matching the dialog panel (`tabindex="-1"`).
  host.tabIndex = -1;
  host.innerHTML = html;
  document.body.appendChild(host);
  return host;
}

function pressTab(shiftKey = false): void {
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Tab", shiftKey, cancelable: true, bubbles: true })
  );
}

describe("getFocusableElements", () => {
  it("collects enabled controls and skips disabled, hidden, and aria-hidden", () => {
    const host = mount(`
      <button id="a">A</button>
      <button id="b" disabled>B</button>
      <a id="c" href="#x">C</a>
      <input id="d" />
      <div id="e" tabindex="-1">E</div>
      <button id="f" aria-hidden="true">F</button>
      <button id="g" hidden>G</button>
    `);
    const ids = getFocusableElements(host).map((el) => el.id);
    expect(ids).toEqual(["a", "c", "d"]);
  });
});

describe("createFocusTrap", () => {
  it("wraps Tab at the last element and Shift+Tab at the first", () => {
    const host = mount(`<button id="first">first</button><button id="last">last</button>`);
    const trap = createFocusTrap(host);
    trap.activate();
    // Activate focuses the container itself by default.
    expect(document.activeElement).toBe(host);

    const first = host.querySelector<HTMLElement>("#first")!;
    const last = host.querySelector<HTMLElement>("#last")!;
    last.focus();
    pressTab();
    expect(document.activeElement).toBe(first);
    first.focus();
    pressTab(true);
    expect(document.activeElement).toBe(last);

    trap.deactivate();
    host.remove();
  });

  it("honors an explicit initial focus and restores prior focus", () => {
    const outside = mount(`<button id="before">before</button>`);
    const before = outside.querySelector<HTMLElement>("#before")!;
    before.focus();
    const host = mount(`<button id="close">close</button>`);
    const close = host.querySelector<HTMLElement>("#close")!;
    const trap = createFocusTrap(host, { initialFocus: close });
    trap.activate();
    expect(document.activeElement).toBe(close);
    trap.deactivate();
    expect(document.activeElement).toBe(before);
    outside.remove();
    host.remove();
  });

  it("keeps focus on the container when nothing is focusable", () => {
    const host = mount(`<p>text only</p>`);
    const trap = createFocusTrap(host);
    trap.activate();
    pressTab();
    expect(document.activeElement).toBe(host);
    trap.deactivate();
    host.remove();
  });
});
