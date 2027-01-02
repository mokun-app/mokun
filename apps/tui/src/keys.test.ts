import type { TUI } from "@earendil-works/pi-tui";
import { describe, expect, it, vi } from "vitest";

import { bindKeys } from "./keys.js";
import { newSession } from "./session.js";
import { settle, testHost } from "./test-support/host.js";
import type { PromptBox } from "./ui/prompt.js";

const ESCAPE = "\x1b";

function keyboard(
  typed: string,
  generating = false,
  listing = false,
  composerQueue: unknown[] = []
) {
  const messages = [
    { id: "m1", order: 1, role: "user", text: "Tides", createdAt: 0, actions: ["rewind"] }
  ];
  const host = testHost({}, { composerQueue, stream: { messages, scalars: { generating } } });
  let listen: (data: string) => unknown = () => {};
  (host.app.tui as unknown as { addInputListener: TUI["addInputListener"] }).addInputListener = (
    listener
  ) => {
    listen = listener;
    return () => {};
  };
  let text = typed;
  const history: string[] = [];
  const prompt = {
    getText: () => text,
    getExpandedText: () => text,
    setText: (next: string) => void (text = next),
    addToHistory: (entry: string) => void history.push(entry),
    isShowingAutocomplete: () => listing
  } as unknown as PromptBox;
  host.app.prompt = prompt;
  const quit = vi.fn();
  bindKeys(newSession(host.app), prompt, quit);
  return { host, quit, history, press: (data: string) => listen(data), text: () => text };
}

describe("ctrl+c", () => {
  it("clears the prompt and keeps the draft in its history", () => {
    const keys = keyboard("half a thought");
    keys.press("\x03");
    expect(keys.text()).toBe("");
    expect(keys.history).toEqual(["half a thought"]);
  });

  it("names what goes on before the second press quits", async () => {
    const keys = keyboard("");
    keys.host.app.running = () => Promise.resolve(["Tide table", "npm run dev", "a", "b", "c"]);
    keys.press("\x03");
    expect(keys.host.app.notice).toBe("Press ctrl+c again to quit");
    await settle();
    expect(keys.host.app.notice).toBe(
      "Press ctrl+c again to quit · goes on without you: Tide table, npm run dev, a and 2 more"
    );
    expect(keys.quit).not.toHaveBeenCalled();
    keys.press("\x03");
    expect(keys.quit).toHaveBeenCalledOnce();
  });

  it("quits although the runtime does not answer", async () => {
    const keys = keyboard("");
    keys.host.app.running = () => Promise.reject(new Error("gone"));
    keys.press("\x03");
    await settle();
    keys.press("\x03");
    expect(keys.quit).toHaveBeenCalledOnce();
  });
});

describe("escape over the command list", () => {
  it("takes a lone slash with it and leaves more than that to the prompt", () => {
    const lone = keyboard("/", false, true);
    expect(lone.press(ESCAPE)).toEqual({ consume: true });
    expect(lone.text()).toBe("");
    const more = keyboard("see /he", false, true);
    expect(more.press(ESCAPE)).toBeUndefined();
    expect(more.text()).toBe("see /he");
  });
});

describe("escape twice", () => {
  it("opens rewind over an empty prompt", async () => {
    const keys = keyboard("");
    keys.press(ESCAPE);
    expect(keys.host.boxes).toEqual([]);
    keys.press(ESCAPE);
    await settle();
    expect(keys.host.top().options.title).toBe("Rewind to before");
  });

  it("does nothing with a text typed, and stops a run instead", async () => {
    const typed = keyboard("still writing");
    typed.press(ESCAPE);
    typed.press(ESCAPE);
    expect(typed.host.boxes).toEqual([]);
    const running = keyboard("", true);
    running.press(ESCAPE);
    running.press(ESCAPE);
    await settle();
    expect(running.host.boxes).toEqual([]);
    expect(running.host.calls.map(([method]) => method)).toEqual(["cancel", "cancel"]);
  });
});

describe("arrow up", () => {
  const queued = [{ id: "q1", text: "Then the tests", steer: false, attachmentCount: 0 }];

  it("takes the queued message back into an empty prompt, before any history", () => {
    const keys = keyboard("", true, false, queued);
    expect(keys.press("\x1b[A")).toEqual({ consume: true });
    expect(keys.text()).toBe("Then the tests");
    // From here on the key is the prompt's own again.
    expect(keys.press("\x1b[A")).toBeUndefined();
  });

  it("is the prompt's with a text typed or nothing queued", () => {
    expect(keyboard("half", true, false, queued).press("\x1b[A")).toBeUndefined();
    expect(keyboard("", true).press("\x1b[A")).toBeUndefined();
  });
});
