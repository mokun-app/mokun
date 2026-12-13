import { describe, expect, it } from "vitest";
import {
  isUserVisible,
  readCachedChatMessage,
  readChatMessage,
  readTurnPresentation,
  readTurnStep
} from "./presentation.js";

function step(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "s1",
    kind: "tool",
    phase: "completed",
    title: "Read auth.ts",
    summary: "Read auth.ts",
    icon: "read",
    ...overrides
  };
}

describe("readChatMessage", () => {
  it("reads a well-formed light message with user audience by default", () => {
    const message = readChatMessage({ id: "m1", order: 1, role: "assistant", text: "hi" });
    expect(message?.audience).toBe("user");
    expect(message?.createdAt).toBe(0);
    expect(isUserVisible(message!)).toBe(true);
  });

  it("preserves control audience for filtering", () => {
    const message = readChatMessage({
      id: "m1",
      order: 1,
      role: "assistant",
      text: "steer",
      audience: "control"
    });
    expect(isUserVisible(message!)).toBe(false);
  });

  it("drops malformed messages instead of degrading the timeline", () => {
    expect(readChatMessage({ id: "m1", order: 1, role: "hacker", text: "x" })).toBeNull();
    expect(readChatMessage({ id: "m1", role: "user", text: "x" })).toBeNull();
    expect(readChatMessage({ id: "", order: 1, role: "user", text: "x" })).toBeNull();
    expect(readChatMessage(null)).toBeNull();
  });

  it("degrades malformed optional presentation to text instead of dropping the row", () => {
    const message = readChatMessage({
      id: "m1",
      order: 1,
      role: "tool",
      text: "output",
      presentation: { kind: "tool", phase: "bogus", title: "t", summary: "s", icon: "tool" }
    });
    expect(message?.text).toBe("output");
    expect(message?.presentation).toBeUndefined();
  });

  it("falls back novel icon ids to tool", () => {
    const message = readChatMessage({
      id: "m1",
      order: 1,
      role: "tool",
      text: "output",
      presentation: {
        kind: "tool",
        phase: "completed",
        title: "t",
        summary: "s",
        icon: "future-icon"
      }
    });
    expect(message?.presentation?.icon).toBe("tool");
  });

  it("keeps valid citations and drops invalid entries", () => {
    const message = readChatMessage({
      id: "m1",
      order: 1,
      role: "assistant",
      text: "answer",
      citations: [{ url: "https://example.com", title: "Ex" }, { noUrl: true }]
    });
    expect(message?.citations).toEqual([{ url: "https://example.com", title: "Ex" }]);
  });

  it("reads document attachments tolerantly and never re-exposes raw rows", () => {
    const message = readChatMessage({
      id: "u1",
      order: 1,
      role: "user",
      text: "analysiere",
      documentAttachments: [
        {
          id: "doc-1",
          filename: "report.csv",
          chars: 4200,
          originalPath: "/tmp/report.csv",
          sourceBytes: 340_000,
          sourceHash: "abc"
        },
        { id: "doc-2" },
        { filename: "no-id.pdf" },
        "junk"
      ]
    });
    expect(message?.documentAttachments).toEqual([
      {
        id: "doc-1",
        filename: "report.csv",
        chars: 4200,
        originalPath: "/tmp/report.csv",
        sourceBytes: 340_000
      }
    ]);
    const bare = readChatMessage({
      id: "u2",
      order: 2,
      role: "user",
      text: "hi",
      documentAttachments: [{ id: "x" }]
    });
    expect(bare && "documentAttachments" in bare).toBe(false);
  });

  it("reads image attachment paths and drops malformed entries", () => {
    const message = readChatMessage({
      id: "u3",
      order: 3,
      role: "user",
      text: "",
      attachmentPaths: ["/data/attachments/shot.png", "", 7]
    });
    expect(message?.attachmentPaths).toEqual(["/data/attachments/shot.png"]);
    const none = readChatMessage({
      id: "u4",
      order: 4,
      role: "user",
      text: "x",
      attachmentPaths: "no"
    });
    expect(none && "attachmentPaths" in none).toBe(false);
  });

  it("reads diff/targetPath/actions and tool outcome metadata", () => {
    const message = readChatMessage({
      id: "m1",
      order: 1,
      role: "tool",
      text: "patch",
      presentation: {
        kind: "tool",
        phase: "completed",
        title: "Edited",
        summary: "Edited a.ts",
        icon: "write",
        targetPath: "a.ts",
        diff: "+x\n-y",
        additions: 1,
        deletions: 1,
        actions: ["path: a.ts", 42]
      },
      toolOutcome: { status: "ok", fidelity: { dropped: [{ what: "bytes", why: "cap" }] } }
    });
    expect(message?.presentation).toMatchObject({
      targetPath: "a.ts",
      additions: 1,
      deletions: 1,
      actions: ["path: a.ts"]
    });
    expect(message?.toolOutcome).toEqual({
      status: "ok",
      fidelity: { dropped: [{ what: "bytes", why: "cap" }] }
    });
  });

  it("reads a valid inline widget and rejects an unknown kind", () => {
    const good = readChatMessage({
      id: "m1",
      order: 1,
      role: "assistant",
      text: "",
      inlineWidget: {
        kind: "table",
        title: "T",
        columns: [{ key: "a", label: "A" }],
        rows: [{ a: "1" }]
      }
    });
    expect(good?.inlineWidget).toMatchObject({ kind: "table", title: "T" });
    const bad = readChatMessage({
      id: "m2",
      order: 2,
      role: "assistant",
      text: "",
      inlineWidget: { kind: "vibe", title: "T" }
    });
    expect(bad?.inlineWidget).toBeUndefined();
  });

  it("reads replies, item replies, the chosen target and a chart drawing", () => {
    const chartSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 405"><text fill="currentColor">online = 5</text></svg>';
    const message = readChatMessage({
      id: "m3",
      order: 3,
      role: "tool",
      text: "",
      inlineWidget: {
        kind: "chart",
        title: "Umsatz",
        items: [{ title: "A", reply: "Nimm A" }],
        replies: ["Als Tabelle", "", 3],
        chartSvg,
        chosen: { reply: 0 }
      }
    });
    expect(message?.inlineWidget).toEqual({
      kind: "chart",
      title: "Umsatz",
      items: [{ title: "A", reply: "Nimm A" }],
      replies: ["Als Tabelle"],
      chartSvg,
      chosen: { reply: 0 }
    });
    for (const unsafe of [
      '<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>',
      '<svg viewBox="0 0 1 1"><rect onclick="x()"/></svg>',
      '<div><svg viewBox="0 0 1 1"/></div>'
    ]) {
      const read = readChatMessage({
        id: "m4",
        order: 4,
        role: "tool",
        text: "",
        inlineWidget: { kind: "chart", title: "T", chartSvg: unsafe }
      });
      expect(read?.inlineWidget?.chartSvg).toBeUndefined();
    }
  });
});

describe("readTurnStep / readTurnPresentation", () => {
  it("reads a well-formed step", () => {
    expect(readTurnStep(step())?.title).toBe("Read auth.ts");
  });

  it("reads the live activity line of a running tool", () => {
    expect(
      readTurnStep(step({ phase: "running", activity: "Round 1 · searching" }))?.activity
    ).toBe("Round 1 · searching");
  });

  it("reads the live file target and tolerates its absence or a wrong type", () => {
    expect(
      readTurnStep(step({ phase: "running", resolvedPath: "/Users/me/notes/a.md" }))?.resolvedPath
    ).toBe("/Users/me/notes/a.md");
    expect(readTurnStep(step())?.resolvedPath).toBeUndefined();
    expect(readTurnStep(step({ resolvedPath: 3 }))?.resolvedPath).toBeUndefined();
    expect(readTurnStep(step({ resolvedAccess: "write" }))?.resolvedAccess).toBe("write");
    expect(readTurnStep(step({ resolvedAccess: "rw" }))?.resolvedAccess).toBeUndefined();
  });

  it("rejects steps with unknown kind or phase", () => {
    expect(readTurnStep(step({ kind: "vibe" }))).toBeNull();
    expect(readTurnStep(step({ phase: "eventually" }))).toBeNull();
    expect(readTurnStep(step({ id: "" }))).toBeNull();
  });

  it("rejects a turn with any malformed step", () => {
    expect(
      readTurnPresentation({
        turnId: "t1",
        steps: [step(), step({ phase: "bogus" })],
        startedAt: 5
      })
    ).toBeNull();
    expect(readTurnPresentation({ turnId: "", steps: [], startedAt: 0 })).toBeNull();
  });

  it("reads collapse summary and files-changed scalars", () => {
    const turn = readTurnPresentation({
      turnId: "t1",
      steps: [step()],
      startedAt: 5,
      collapseSummary: "Edited 1 file",
      filesChanged: {
        files: [{ path: "a.ts", displayName: "a.ts", additions: 3, deletions: 1 }],
        totalAdditions: 3,
        totalDeletions: 1
      }
    });
    expect(turn?.collapseSummary).toBe("Edited 1 file");
    expect(turn?.filesChanged?.totalAdditions).toBe(3);
  });

  it("reads the runtime's turn groups and drops a turn's groups when one is malformed", () => {
    const group = {
      id: "group_s1",
      stepIds: ["s1"],
      collapses: false,
      headlineText: "Reading the loader",
      chips: [
        { phrase: { key: "explore.read", args: { count: 1 } }, text: "Explored 1 file" },
        { phrase: { key: "collapse.failed_count" }, text: "1 failed", failed: true }
      ]
    };
    const turn = readTurnPresentation({
      turnId: "t",
      steps: [step()],
      startedAt: 1,
      groups: [group]
    });
    expect(turn?.groups).toEqual([
      {
        id: "group_s1",
        stepIds: ["s1"],
        collapses: false,
        headlineText: "Reading the loader",
        chips: [
          { phrase: { key: "explore.read" }, text: "Explored 1 file" },
          { phrase: { key: "collapse.failed_count" }, text: "1 failed", failed: true }
        ]
      }
    ]);
    const broken = readTurnPresentation({
      turnId: "t2",
      steps: [step()],
      startedAt: 1,
      groups: [{ ...group, collapses: "yes" }]
    });
    expect(broken?.groups).toBeUndefined();
  });
});

describe("readCachedChatMessage", () => {
  const wire = {
    id: "m1",
    order: 1,
    role: "assistant",
    text: "hi",
    citations: [{ url: "https://example.com/a", title: "A" }]
  };

  it("returns the same parsed row for the same wire object", () => {
    expect(readCachedChatMessage(wire)).toBe(readCachedChatMessage(wire));
  });

  it("parses a different wire object separately", () => {
    expect(readCachedChatMessage({ ...wire })).not.toBe(readCachedChatMessage(wire));
  });

  it("matches the uncached reader, malformed rows included", () => {
    expect(readCachedChatMessage(wire)).toEqual(readChatMessage(wire));
    const bad = { id: "", order: 1 };
    expect(readCachedChatMessage(bad)).toBeNull();
    expect(readCachedChatMessage(bad)).toBeNull();
    expect(readCachedChatMessage("text")).toBeNull();
  });

  it("is idempotent on its own output", () => {
    const once = readCachedChatMessage(wire);
    expect(readChatMessage(once)).toEqual(once);
  });
});
