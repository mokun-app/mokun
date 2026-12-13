// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { GLOBAL_HOTKEYS } from "../application/app-menu-model.js";
import { chromeKeydownHandler } from "./use-native-shell-wiring.js";

function press(key: string): KeyboardEvent {
  return new KeyboardEvent("keydown", {
    key,
    code: `Digit${key}`,
    ctrlKey: true,
    cancelable: true
  });
}

describe("chromeKeydownHandler tab switching", () => {
  it("maps Mod+1/2/3 to the Code / Chat / Design commands", () => {
    const dispatch = vi.fn();
    const handler = chromeKeydownHandler(GLOBAL_HOTKEYS, "linux", dispatch);
    handler(press("1"));
    handler(press("2"));
    handler(press("3"));
    expect(dispatch.mock.calls.map((call) => call[0])).toEqual([
      "show-code",
      "show-chat",
      "show-design"
    ]);
  });

  it("leaves a key the search palette already handled to the palette", () => {
    const dispatch = vi.fn();
    const handler = chromeKeydownHandler(GLOBAL_HOTKEYS, "linux", dispatch);
    const event = press("2");
    event.preventDefault();
    handler(event);
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("chromeKeydownHandler in-thread find", () => {
  const find = (init: KeyboardEventInit): KeyboardEvent =>
    new KeyboardEvent("keydown", {
      key: "f",
      code: "KeyF",
      ctrlKey: true,
      cancelable: true,
      ...init
    });
  const run = (event: KeyboardEvent, target?: Element): string[] => {
    const dispatch = vi.fn();
    const handler = chromeKeydownHandler(GLOBAL_HOTKEYS, "linux", dispatch);
    if (target) {
      document.body.append(target);
      target.dispatchEvent(event);
      document.body.removeChild(target);
      handler(Object.defineProperty(event, "target", { value: target }));
    } else {
      handler(event);
    }
    return dispatch.mock.calls.map((call) => call[0] as string);
  };

  it("opens on Mod+F only", () => {
    expect(run(find({}))).toEqual(["find-in-thread"]);
    expect(run(find({ shiftKey: true }))).toEqual(["find-in-chats"]);
    expect(run(find({ altKey: true }))).toEqual([]);
  });

  it("leaves Mod+F to the editor, the terminal and a handler that already took it", () => {
    const editor = document.createElement("div");
    editor.className = "cm-editor";
    expect(run(find({}), editor)).toEqual([]);
    const terminal = document.createElement("div");
    terminal.className = "xterm";
    expect(run(find({}), terminal)).toEqual([]);
    const taken = find({});
    taken.preventDefault();
    expect(run(taken)).toEqual([]);
  });
});

describe("chromeKeydownHandler off-Mac aliases", () => {
  const chord = (key: string, init: KeyboardEventInit): KeyboardEvent =>
    new KeyboardEvent("keydown", {
      key,
      code: `Key${key.toUpperCase()}`,
      cancelable: true,
      ...init
    });

  it("toggles the terminal with Ctrl+J and the inspector with Ctrl+Shift+B on Windows", () => {
    const dispatch = vi.fn();
    const handler = chromeKeydownHandler(GLOBAL_HOTKEYS, "windows", dispatch);
    handler(chord("j", { ctrlKey: true }));
    handler(chord("B", { ctrlKey: true, shiftKey: true }));
    expect(dispatch.mock.calls.map((call) => call[0])).toEqual([
      "toggle-terminal",
      "toggle-inspector"
    ]);
  });

  it("leaves Cmd+J alone on macOS", () => {
    const dispatch = vi.fn();
    chromeKeydownHandler(GLOBAL_HOTKEYS, "macos", dispatch)(chord("j", { metaKey: true }));
    expect(dispatch).not.toHaveBeenCalled();
  });
});
