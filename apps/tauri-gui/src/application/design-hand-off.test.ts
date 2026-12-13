import { describe, expect, it } from "vitest";
import { INITIAL_APP_SHELL } from "./app-shell-store.js";
import type { ChatProjectSummary } from "./session-store.js";
import {
  handOffChatTargets,
  handOffPreselection,
  readHandOffOutcome,
  shellHandOffPageShown
} from "./design-hand-off.js";

const project = (id: string, extra: Partial<ChatProjectSummary> = {}): ChatProjectSummary => ({
  id,
  name: id,
  workspaceRoot: `/data/${id}`,
  ...extra
});

const design = project("d1", {
  design: { outputType: "auto", origin: { projectId: "p-origin", sessionId: "s1" } }
});
const projects = [
  project("p-old", { updatedAt: 10 }),
  project("p-origin", { updatedAt: 5 }),
  project("p-new", { updatedAt: 90 }),
  project("p-pinned", { updatedAt: 1, pinned: true }),
  design,
  project("d2", { design: { outputType: "auto" } })
];

describe("handOffChatTargets", () => {
  it("lists chat projects only: origin first, then pinned, then recent", () => {
    const targets = handOffChatTargets(projects, design);
    expect(targets.map((target) => target.project.id)).toEqual([
      "p-origin",
      "p-pinned",
      "p-new",
      "p-old"
    ]);
    expect(targets.map((target) => target.isOrigin)).toEqual([true, false, false, false]);
  });

  it("has no origin for a design that was started on its own", () => {
    const loose = project("d3", { design: { outputType: "auto" } });
    const targets = handOffChatTargets(projects, loose);
    expect(targets.some((target) => target.isOrigin)).toBe(false);
    expect(targets[0]?.project.id).toBe("p-pinned");
  });
});

describe("handOffPreselection", () => {
  it("prefers the origin, then the project the Chat tab shows, then the first", () => {
    const targets = handOffChatTargets(projects, design);
    expect(handOffPreselection(targets, "/data/p-new")).toBe("p-origin");
    const loose = handOffChatTargets(projects, project("d3", { design: { outputType: "auto" } }));
    expect(handOffPreselection(loose, "/data/p-new")).toBe("p-new");
    expect(handOffPreselection(loose, null)).toBe("p-pinned");
    expect(handOffPreselection([], null)).toBeNull();
  });
});

describe("readHandOffOutcome", () => {
  it("reads the copy's library path or the runtime's reason", () => {
    expect(readHandOffOutcome({ success: true, path: "library/Pitch" }, "x")).toEqual({
      success: true,
      path: "library/Pitch"
    });
    expect(
      readHandOffOutcome(
        { success: true, path: "library/Pitch", openRef: "library/Pitch/pages/a/index.html" },
        "x"
      )
    ).toEqual({
      success: true,
      path: "library/Pitch",
      openRef: "library/Pitch/pages/a/index.html"
    });
    expect(readHandOffOutcome({ success: false, error: "No pages yet" }, "x")).toEqual({
      success: false,
      error: "No pages yet"
    });
    expect(readHandOffOutcome({ success: true }, "fallback")).toEqual({
      success: false,
      error: "fallback"
    });
  });
});

describe("shellHandOffPageShown", () => {
  it("shows the Chat tab on the project with the page open in that chat's Canvas", () => {
    const projects = [project("p1"), project("d1", { design: { outputType: "auto" } })];
    const from = { ...INITIAL_APP_SHELL, surface: "chat" as const, designTab: true };
    const shown = shellHandOffPageShown(from, projects[0]!, projects, {
      sessionId: "s9",
      ref: "library/Pitch/pages/a/index.html"
    });
    expect(shown).toMatchObject({
      designTab: false,
      chatProjectRoot: "/data/p1",
      canvasOpen: true,
      canvasSessionId: "s9",
      canvasPath: "library/Pitch/pages/a/index.html"
    });
  });
});
