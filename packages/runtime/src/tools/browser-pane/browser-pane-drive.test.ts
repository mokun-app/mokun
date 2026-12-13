import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserPaneDrive } from "./browser-pane-drive.js";
import type { BrowserPaneUserInput } from "./browser-pane-types.js";

const click: BrowserPaneUserInput = { kind: "click", x: 1, y: 2 };
const move: BrowserPaneUserInput = { kind: "move", x: 1, y: 2 };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("BrowserPaneDrive", () => {
  it("takes and releases idempotently and tells the clients once per change", () => {
    const changed = vi.fn();
    const drive = new BrowserPaneDrive(changed);
    expect(drive.take()).toBe(true);
    expect(drive.take()).toBe(false);
    expect(drive.driving).toBe(true);
    expect(drive.release()).toBe(true);
    expect(drive.release()).toBe(false);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("takes on the user's first click or key while the agent acts, not on a mere pointer move", () => {
    const drive = new BrowserPaneDrive(() => undefined);
    drive.noteInput(move, { agentActing: true, picking: false });
    drive.noteInput(click, { agentActing: false, picking: false });
    drive.noteInput(click, { agentActing: true, picking: true });
    expect(drive.driving).toBe(false);
    drive.noteInput({ kind: "key", key: "a" }, { agentActing: true, picking: false });
    expect(drive.driving).toBe(true);
  });

  it("remembers that the user drove until someone asks", () => {
    const drive = new BrowserPaneDrive(() => undefined);
    expect(drive.consumeChange()).toBe(false);
    drive.take();
    drive.release();
    expect(drive.consumeChange()).toBe(true);
    expect(drive.consumeChange()).toBe(false);
  });

  it("holds a waiting call until the hand-back", async () => {
    const drive = new BrowserPaneDrive(() => undefined);
    drive.take();
    const waiting = drive.untilReleased();
    let settled = false;
    void waiting.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(settled).toBe(false);
    drive.release();
    await expect(waiting).resolves.toBe("released");
  });

  it("answers at once when nobody drives or the turn is already stopped", async () => {
    const drive = new BrowserPaneDrive(() => undefined);
    await expect(drive.untilReleased()).resolves.toBe("released");
    drive.take();
    const stopped = new AbortController();
    stopped.abort();
    await expect(drive.untilReleased(stopped.signal)).resolves.toBe("aborted");
  });

  it("gives up at the deadline, which only grows from its prior", async () => {
    const drive = new BrowserPaneDrive(() => undefined);
    drive.take();
    const waiting = drive.untilReleased();
    await vi.advanceTimersByTimeAsync(119_000);
    drive.release();
    await expect(waiting).resolves.toBe("released");
    drive.take();
    const late = drive.untilReleased();
    await vi.advanceTimersByTimeAsync(121_000);
    await expect(late).resolves.toBe("timeout");
    expect(drive.driving).toBe(true);
  });

  it("ends the wait on the abort signal", async () => {
    const drive = new BrowserPaneDrive(() => undefined);
    drive.take();
    const stop = new AbortController();
    const waiting = drive.untilReleased(stop.signal);
    stop.abort();
    await expect(waiting).resolves.toBe("aborted");
  });

  it("a reset (Stop, closed pane) clears the drive and does not let waiting calls go on", async () => {
    const changed = vi.fn();
    const drive = new BrowserPaneDrive(changed);
    drive.take();
    const waiting = drive.untilReleased();
    drive.reset();
    await expect(waiting).resolves.toBe("aborted");
    expect(drive.driving).toBe(false);
    expect(drive.consumeChange()).toBe(false);
    expect(changed).toHaveBeenCalledTimes(2);
  });
});
