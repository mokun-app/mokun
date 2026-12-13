import { describe, expect, it } from "vitest";
import {
  NO_FOLDER_ACTIVITY,
  NO_LIVE_TARGETS,
  folderActivity,
  liveFileTargets,
  liveRowMark,
  sameLiveFileTargets
} from "./working-folder-activity.js";

const ROOT = "/Users/me/notes";

function step(id: string, extra: Record<string, unknown>) {
  return {
    id,
    kind: "tool",
    phase: "running",
    title: "t",
    summary: "s",
    icon: "read",
    ...extra
  };
}

describe("liveFileTargets", () => {
  it("takes the resolved path of running steps only", () => {
    const targets = liveFileTargets({
      steps: [
        step("a", { resolvedPath: `${ROOT}/a.md` }),
        step("b", { resolvedPath: `${ROOT}/b.md`, phase: "completed" }),
        step("c", {}),
        step("d", { resolvedPath: "" }),
        { id: "e", resolvedPath: `${ROOT}/e.md` }
      ]
    });
    expect(targets).toEqual([{ path: `${ROOT}/a.md`, action: "read" }]);
  });

  it("reads the action from the runtime access and lets a write win over a read", () => {
    const targets = liveFileTargets({
      steps: [
        step("a", { resolvedPath: `${ROOT}/a.md`, resolvedAccess: "write" }),
        step("b", { resolvedPath: `${ROOT}/a.md`, resolvedAccess: "read" }),
        step("c", { resolvedPath: `${ROOT}/c.md`, icon: "write" })
      ]
    });
    expect(targets).toEqual([
      { path: `${ROOT}/a.md`, action: "write" },
      { path: `${ROOT}/c.md`, action: "read" }
    ]);
  });

  it("is the shared empty list without a live turn or a target", () => {
    expect(liveFileTargets(null)).toBe(NO_LIVE_TARGETS);
    expect(liveFileTargets({ steps: [step("a", {})] })).toBe(NO_LIVE_TARGETS);
  });
});

describe("sameLiveFileTargets", () => {
  it("compares path and action", () => {
    const a = [{ path: "/x/a", action: "read" as const }];
    expect(sameLiveFileTargets(a, [{ path: "/x/a", action: "read" }])).toBe(true);
    expect(sameLiveFileTargets(a, [{ path: "/x/a", action: "write" }])).toBe(false);
    expect(sameLiveFileTargets(a, NO_LIVE_TARGETS)).toBe(false);
  });
});

describe("folderActivity", () => {
  it("keeps targets inside the folder as folder-relative paths with their ancestors", () => {
    const activity = folderActivity(
      [
        { path: `${ROOT}/Kunden/Nordlicht/Angebot.docx`, action: "write" },
        { path: `${ROOT}/todo.md`, action: "read" },
        { path: "/Users/me/other/x.md", action: "read" },
        { path: ROOT, action: "read" }
      ],
      ROOT
    );
    expect([...activity.files]).toEqual([
      ["Kunden/Nordlicht/Angebot.docx", "write"],
      ["todo.md", "read"]
    ]);
    expect([...activity.dirs]).toEqual(["Kunden", "Kunden/Nordlicht"]);
  });

  it("is the shared empty activity when nothing is inside", () => {
    expect(folderActivity([], ROOT)).toBe(NO_FOLDER_ACTIVITY);
    expect(folderActivity([{ path: "/elsewhere/a", action: "read" }], ROOT)).toBe(
      NO_FOLDER_ACTIVITY
    );
  });
});

describe("liveRowMark", () => {
  const activity = folderActivity([{ path: `${ROOT}/a/b.md`, action: "write" }], ROOT);

  it("marks the file and the folders above it, nothing else", () => {
    expect(liveRowMark(activity, "a/b.md", false)).toBe("write");
    expect(liveRowMark(activity, "a", true)).toBe("below");
    expect(liveRowMark(activity, "a/c.md", false)).toBeNull();
    expect(liveRowMark(activity, "z", true)).toBeNull();
    expect(liveRowMark(activity, "a/b.md", true)).toBeNull();
  });
});
