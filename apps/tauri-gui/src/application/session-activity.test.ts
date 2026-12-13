import { describe, expect, it } from "vitest";
import {
  EMPTY_SESSION_ACTIVITY,
  readSessionActivity,
  sessionRowStatus,
  withUnseenCompletions
} from "./session-activity.js";
import { activityFixture } from "../test/fixtures/session-activity.js";

const row = activityFixture;

describe("readSessionActivity", () => {
  it("validates rows and drops malformed ones", () => {
    const map = readSessionActivity(
      {
        a: {
          status: "running",
          generating: true,
          phase: "streaming",
          pendingPermission: false,
          pendingUserInput: false
        },
        b: { generating: "yes", error: "  " },
        c: null,
        "": { generating: true }
      },
      EMPTY_SESSION_ACTIVITY
    );
    expect(map).toEqual({
      a: row({ generating: true, phase: "streaming" }),
      b: row()
    });
  });

  it("keeps the current reference when nothing changed, and empties on absence", () => {
    const wire = {
      a: {
        status: "waiting_permission",
        generating: true,
        phase: "tool",
        pendingPermission: true,
        pendingUserInput: false
      }
    };
    const first = readSessionActivity(wire, EMPTY_SESSION_ACTIVITY);
    expect(readSessionActivity(structuredClone(wire), first)).toBe(first);
    const changed = readSessionActivity(
      { a: { ...wire.a, status: "running", pendingPermission: false } },
      first
    );
    expect(changed).not.toBe(first);
    expect(readSessionActivity(undefined, first)).toBe(EMPTY_SESSION_ACTIVITY);
    expect(readSessionActivity([], EMPTY_SESSION_ACTIVITY)).toBe(EMPTY_SESSION_ACTIVITY);
  });

  it("reads a settled run's outcome and drops unknown ones", () => {
    const map = readSessionActivity(
      { a: { outcome: "blocked" }, b: { outcome: "exploded" } },
      EMPTY_SESSION_ACTIVITY
    );
    expect(map).toEqual({ a: row({ outcome: "blocked" }), b: row() });
    expect(readSessionActivity({ a: { outcome: "completed" }, b: {} }, map)).not.toBe(map);
  });
});

describe("sessionRowStatus", () => {
  it("maps the runtime's status word to one badge", () => {
    expect(sessionRowStatus(undefined)).toBeNull();
    expect(sessionRowStatus(row())).toBeNull();
    expect(sessionRowStatus(row({ generating: true }))).toBe("running");
    expect(sessionRowStatus(row({ generating: true, pendingPermission: true }))).toBe(
      "needsApproval"
    );
    expect(sessionRowStatus(row({ pendingUserInput: true, error: "boom" }))).toBe("needsInput");
    expect(sessionRowStatus(row({ phase: "failed", error: "boom" }))).toBe("error");
  });

  it("reads the status field, not the flags or the error text", () => {
    // A resubmitted chat: the last failure's notice still rides along while it runs.
    const resubmitted = { ...row({ phase: "failed", error: "boom" }), status: "running" as const };
    expect(sessionRowStatus(resubmitted)).toBe("running");
    // The runtime keys a failure on the phase: no notice, still failed.
    expect(sessionRowStatus({ ...row({ phase: "failed" }), status: "failed" })).toBe("error");
    expect(sessionRowStatus({ ...row({ error: "stale" }), status: "idle" })).toBeNull();
  });

  it("falls back to idle for a missing or unknown status word", () => {
    const map = readSessionActivity(
      { a: { status: "exploded", generating: true }, b: { generating: true } },
      EMPTY_SESSION_ACTIVITY
    );
    expect(sessionRowStatus(map.a)).toBeNull();
    expect(sessionRowStatus(map.b)).toBeNull();
  });
});

describe("withUnseenCompletions", () => {
  it("marks a live row done and gives a released chat an idle done row", () => {
    const live = { "chat-a": row({ outcome: "completed" }), "chat-b": row({ generating: true }) };
    const folded = withUnseenCompletions(live, ["chat-a", "chat-gone"]);
    expect(folded["chat-a"]).toEqual(row({ outcome: "completed", done: true }));
    expect(folded["chat-gone"]).toEqual(row({ done: true }));
    expect(folded["chat-b"]?.done).toBeUndefined();
    expect(sessionRowStatus(folded["chat-gone"])).toBeNull();
  });

  it("returns the same map when nothing is unseen or the value is malformed", () => {
    const live = { "chat-a": row() };
    expect(withUnseenCompletions(live, [])).toBe(live);
    expect(withUnseenCompletions(live, undefined)).toBe(live);
    expect(withUnseenCompletions(live, "chat-a")).toBe(live);
  });
});
