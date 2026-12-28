import { describe, expect, it } from "vitest";

import { announcement, createNotifier } from "./notify.js";
import { settle, testHost } from "./test-support/host.js";

const row = (change: Record<string, unknown>) => ({
  status: "running",
  generating: true,
  phase: "idle",
  pendingPermission: false,
  pendingUserInput: false,
  error: null,
  ...change
});

function setUp(level = "all") {
  const host = testHost(
    { getSettings: { notificationLevel: level } },
    { focusedSessionId: "a", sessionActivity: { a: row({}), b: row({}) } }
  );
  const written: string[] = [];
  const notifier = createNotifier(host.app, (data) => written.push(data));
  const change = async (rows: Record<string, unknown>) => {
    Object.assign(host.app.store.getSnapshot(), { sessionActivity: rows });
    notifier.sync();
    await settle();
  };
  return { host, notifier, written, change };
}

const done = row({ generating: false, status: "idle", outcome: "completed" });

describe("notifications", () => {
  it("stays quiet about the chat on screen until the terminal loses the focus", async () => {
    const { notifier, written, change } = setUp();
    await change({ a: done, b: row({}) });
    expect(written).toEqual([]);
    expect(notifier.focus("\u001b[O")).toBe(true);
    await change({ a: row({}), b: row({}) });
    await change({ a: done, b: row({}) });
    expect(written).toHaveLength(1);
  });

  it("speaks up for a chat in the background, as the runtime's level allows", async () => {
    const all = setUp();
    await all.change({ a: row({}), b: done });
    expect(all.written).toHaveLength(1);
    const important = setUp("important");
    await important.change({ a: row({}), b: done });
    expect(important.written).toEqual([]);
    await important.change({ a: row({}), b: row({ pendingPermission: true }) });
    expect(important.written).toHaveLength(1);
  });

  it("is silent when the bell is off", async () => {
    const { host, written, change } = setUp();
    host.app.notifyWanted = false;
    await change({ a: row({}), b: done });
    expect(written).toEqual([]);
  });

  it("puts no control characters of a text into the terminal's sequence", () => {
    expect(announcement("Quay", "one\u0007\u001b]0;x\u0007two", "xterm-256color")).toMatch(
      /^\u001b\]9;[^\u0007\u001b]*\u0007\u0007$/
    );
    expect(announcement("Quay", "done", "linux")).toBe("\u0007");
  });
});
