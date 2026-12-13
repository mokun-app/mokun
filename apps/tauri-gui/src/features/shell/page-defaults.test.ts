// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { guardPageDefaults, isReloadKey, keepsTextMenu } from "./page-defaults.js";

function rightClick(target: Element): MouseEvent {
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

describe("page defaults", () => {
  let uninstall: (() => void) | undefined;
  afterEach(() => {
    uninstall?.();
    uninstall = undefined;
    document.body.innerHTML = "";
    document.getSelection()?.removeAllRanges();
  });

  it("drops the browser menu on chrome and keeps the text menu in fields", () => {
    document.body.innerHTML = `
      <button id="send">Send</button>
      <textarea id="draft">Hello</textarea>
      <div class="cm-editor"><div id="code">const a = 1;</div></div>`;
    uninstall = guardPageDefaults(document);
    expect(rightClick(document.getElementById("send")!).defaultPrevented).toBe(true);
    expect(rightClick(document.getElementById("draft")!).defaultPrevented).toBe(false);
    expect(rightClick(document.getElementById("code")!).defaultPrevented).toBe(false);
  });

  it("keeps the text menu on selected text only", () => {
    document.body.innerHTML = `<p id="said">The answer is 42.</p><p id="other">Unrelated.</p>`;
    const said = document.getElementById("said")!;
    const range = document.createRange();
    range.selectNodeContents(said);
    document.getSelection()!.addRange(range);
    expect(keepsTextMenu(said, document.getSelection())).toBe(true);
    expect(keepsTextMenu(document.getElementById("other"), document.getSelection())).toBe(false);
  });

  it("leaves a menu the app already opened alone", () => {
    document.body.innerHTML = `<div id="row">Chat title</div>`;
    const row = document.getElementById("row")!;
    row.addEventListener("contextmenu", (event) => event.preventDefault());
    uninstall = guardPageDefaults(document);
    expect(rightClick(row).defaultPrevented).toBe(true);
  });

  it("stops the reload keys and nothing else", () => {
    const key = (init: KeyboardEventInit): KeyboardEvent => new KeyboardEvent("keydown", init);
    expect(isReloadKey(key({ key: "F5" }))).toBe(true);
    expect(isReloadKey(key({ key: "r", ctrlKey: true }))).toBe(true);
    expect(isReloadKey(key({ key: "R", ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isReloadKey(key({ key: "r" }))).toBe(false);
    expect(isReloadKey(key({ key: "c", ctrlKey: true }))).toBe(false);

    uninstall = guardPageDefaults(document);
    const reload = new KeyboardEvent("keydown", { key: "F5", bubbles: true, cancelable: true });
    document.body.dispatchEvent(reload);
    expect(reload.defaultPrevented).toBe(true);
  });
});
