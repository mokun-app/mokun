import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  gateOnUser,
  letGoMessage,
  USER_DROVE_MESSAGE,
  USER_DROVE_STEP_MESSAGE
} from "./browser-pane-agent-guard.js";
import { BrowserPaneDrive } from "./browser-pane-drive.js";
import { withIntentStep } from "./browser-pane-intent.js";
import { runWithToolCallSignal } from "../../utils/tool-call-context.js";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function driven(): BrowserPaneDrive {
  const drive = new BrowserPaneDrive(() => undefined);
  drive.take();
  return drive;
}

describe("gateOnUser", () => {
  it("lets a call through when the user never drove", async () => {
    expect(await gateOnUser(new BrowserPaneDrive(() => undefined))).toEqual({ go: true });
  });

  it("holds the call while the user drives, then goes on and says the page changed", async () => {
    const drive = driven();
    const gate = gateOnUser(drive);
    let settled = false;
    void gate.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(settled).toBe(false);
    drive.release();
    expect(await gate).toEqual({ go: true, note: USER_DROVE_MESSAGE });
    expect(await gateOnUser(drive)).toEqual({ go: true });
  });

  it("tells a call that follows a finished drive the page changed, without waiting", async () => {
    const drive = driven();
    drive.release();
    expect(await gateOnUser(drive)).toEqual({ go: true, note: USER_DROVE_MESSAGE });
  });

  it("stops a step of a batch or replay after a drive instead of running on a changed page", async () => {
    const drive = driven();
    const gate = withIntentStep({ index: 2, total: 4 }, () => gateOnUser(drive));
    drive.release();
    expect(await gate).toEqual({ go: false, message: USER_DROVE_STEP_MESSAGE });
  });

  it("says the user is still driving once the deadline runs out", async () => {
    const gate = gateOnUser(driven());
    await vi.advanceTimersByTimeAsync(400_000);
    expect(await gate).toEqual({ go: false, message: letGoMessage("user", undefined, 0) });
    expect(letGoMessage("user", undefined, 0)).toMatch(/still driving/);
  });

  it("ends with the turn's abort signal", async () => {
    const drive = driven();
    const turn = new AbortController();
    const gate = runWithToolCallSignal(turn.signal, () => gateOnUser(drive));
    turn.abort();
    expect(await gate).toEqual({ go: false, message: "Stopped: the turn was cancelled." });
  });

  it("a Stop that clears the drive does not let the waiting call go on", async () => {
    const drive = driven();
    const gate = gateOnUser(drive);
    drive.reset();
    expect(await gate).toEqual({ go: false, message: "Stopped: the turn was cancelled." });
  });
});
