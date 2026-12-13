import type { Page } from "playwright";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BrowserPanePrompts,
  describeBrowserPanePrompt,
  untilPageBlocks
} from "./browser-pane-prompts.js";

const tabA = {} as Page;
const tabB = {} as Page;

describe("BrowserPanePrompts", () => {
  it("shows the active tab's oldest prompt and settles the answered one", async () => {
    const changes = vi.fn();
    const prompts = new BrowserPanePrompts(changes);
    const settleFile = vi.fn(async () => undefined);
    prompts.open(
      tabB,
      { kind: "passkey", site: "b.test", operation: "sign_in" },
      async () => undefined
    );
    const fileId = prompts.open(
      tabA,
      { kind: "file", site: "a.test", multiple: false },
      settleFile
    );
    prompts.open(
      tabA,
      { kind: "dialog", site: "a.test", dialog: "alert", message: "Saved" },
      async () => undefined
    );
    expect(prompts.current(tabA)?.id).toBe(fileId);
    expect(prompts.blocking(tabA)?.kind).toBe("dialog");
    expect(await prompts.answer(fileId, { accept: true, files: ["/tmp/a.pdf"] })).toEqual({
      ok: true
    });
    expect(settleFile).toHaveBeenCalledWith({ accept: true, files: ["/tmp/a.pdf"] });
    expect(prompts.current(tabA)?.kind).toBe("dialog");
    expect(await prompts.answer(fileId, { accept: true })).toMatchObject({ ok: false });
    expect(changes).toHaveBeenCalledTimes(4);
  });

  it("cancels what a navigation or close leaves behind, dialogs kept on navigation", () => {
    const prompts = new BrowserPanePrompts(() => undefined);
    const cancelled: string[] = [];
    const settle = (name: string) => async (answer: { accept: boolean }) => {
      if (!answer.accept) cancelled.push(name);
    };
    prompts.open(tabA, { kind: "file", site: "a.test", multiple: false }, settle("file"));
    prompts.open(
      tabA,
      { kind: "dialog", site: "a.test", dialog: "beforeunload", message: "" },
      settle("dialog")
    );
    prompts.open(
      tabA,
      { kind: "passkey", site: "a.test", operation: "create" },
      settle("passkey"),
      "pk-1"
    );
    prompts.withdraw(tabA, "pk-1");
    prompts.dropPage(tabA, { keepDialogs: true });
    expect(cancelled).toEqual(["passkey", "file"]);
    expect(prompts.current(tabA)?.kind).toBe("dialog");
    prompts.clear();
    expect(cancelled).toEqual(["passkey", "file", "dialog"]);
  });

  it("describes a prompt in one line for the agent", () => {
    expect(
      describeBrowserPanePrompt({
        id: "p",
        kind: "dialog",
        site: "shop.test",
        dialog: "confirm",
        message: "Delete?"
      })
    ).toBe('a confirm dialog from shop.test: "Delete?"');
  });
});

describe("untilPageBlocks", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const openDialog = (prompts: BrowserPanePrompts, page: Page): void => {
    prompts.open(
      page,
      { kind: "dialog", site: "a.test", dialog: "alert", message: "Hi" },
      async () => undefined
    );
  };

  it("returns the work's result when it settles first", async () => {
    const prompts = new BrowserPanePrompts(() => undefined);
    expect(await untilPageBlocks(prompts, tabA, Promise.resolve(7))).toEqual({
      settled: true,
      value: 7
    });
    await expect(untilPageBlocks(prompts, tabA, Promise.reject(new Error("boom")))).rejects.toThrow(
      "boom"
    );
  });

  it("lets go of input held by the dialog it opened, not by another tab's", async () => {
    const prompts = new BrowserPanePrompts(() => undefined);
    let finish: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const waiting = untilPageBlocks(prompts, tabA, held);
    openDialog(prompts, tabB);
    let settled = false;
    void waiting.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    openDialog(prompts, tabA);
    expect(await waiting).toEqual({ settled: false, reason: "dialog" });
    finish();
    // A dialog already up lets go at once.
    expect(await untilPageBlocks(prompts, tabA, new Promise(() => undefined))).toEqual({
      settled: false,
      reason: "dialog"
    });
  });

  it("lets go after the timeout and never leaks a late rejection", async () => {
    vi.useFakeTimers();
    const prompts = new BrowserPanePrompts(() => undefined);
    let fail: (error: Error) => void = () => undefined;
    const work = new Promise<void>((_, reject) => {
      fail = reject;
    });
    const waiting = untilPageBlocks(prompts, tabA, work, 5_000);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await waiting).toEqual({ settled: false, reason: "timeout" });
    fail(new Error("late"));
    await vi.advanceTimersByTimeAsync(0);
  });
});

describe("HTTP sign-in prompts", () => {
  it("find a prompt of a kind, describe it without the server's realm and outlive only their own document", async () => {
    const prompts = new BrowserPanePrompts(vi.fn());
    const settle = vi.fn(async () => undefined);
    const id = prompts.open(
      tabA,
      { kind: "auth", site: "intranet.test", realm: "Staff" },
      settle,
      undefined,
      "https://intranet.test/admin"
    );
    prompts.open(
      tabA,
      { kind: "file", site: "intranet.test", multiple: false },
      async () => undefined
    );
    expect(prompts.find(tabA, "file")?.kind).toBe("file");
    expect(prompts.find(tabB, "auth")).toBeNull();
    expect(prompts.blocking(tabA)).toBeNull();
    const auth = prompts.find(tabA, "auth")!;
    expect(describeBrowserPanePrompt(auth)).toBe("an HTTP sign-in request from intranet.test");

    prompts.dropPage(tabA, { keepDialogs: true, navigatedTo: "https://intranet.test/admin" });
    expect(prompts.find(tabA, "auth")?.id).toBe(id);
    expect(prompts.find(tabA, "file")).toBeNull();
    prompts.dropPage(tabA, { keepDialogs: true, navigatedTo: "https://intranet.test/other" });
    expect(prompts.find(tabA, "auth")).toBeNull();
    expect(settle).toHaveBeenCalledWith({ accept: false });
  });
});
