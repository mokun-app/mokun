import { describe, expect, it } from "vitest";

import type { SessionActivityMap } from "../../application/session-activity.js";
import type { SessionSummary } from "../../application/session-store.js";
import { designRunMarks, rolledUpMark } from "./design-run-marks.js";

const chat = (id: string, projectId: string) => ({ id, projectId }) as unknown as SessionSummary;
const idle = {
  status: "idle",
  generating: false,
  phase: "idle",
  pendingPermission: false,
  pendingUserInput: false,
  error: null
} as const;

describe("designRunMarks", () => {
  const sessions = [chat("a", "kiln"), chat("b", "loom")];

  it("marks a running design that is not open", () => {
    const activity: SessionActivityMap = { a: { ...idle, status: "running" } };
    const marks = designRunMarks(sessions, activity, "b");
    expect(marks.get("kiln")).toBe("running");
    expect(marks.get("loom")).toBeNull();
  });

  it("dots a finished design except the one whose chat is on screen", () => {
    const activity: SessionActivityMap = {
      a: { ...idle, done: true },
      b: { ...idle, done: true }
    };
    const marks = designRunMarks(sessions, activity, "b");
    expect(marks.get("kiln")).toBe("done");
    expect(marks.get("loom")).toBeNull();
  });

  it("lets a status win over an unseen result", () => {
    expect(rolledUpMark(["done", "running"])).toBe("running");
    expect(rolledUpMark([null, "done"])).toBe("done");
  });
});
