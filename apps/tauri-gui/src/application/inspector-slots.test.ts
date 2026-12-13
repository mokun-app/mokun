import { describe, expect, it } from "vitest";
import {
  backgroundSlotAvailable,
  sessionHasShellWork,
  enabledInspectorPanels,
  inspectorPanelLabel,
  inspectorSlotPanels,
  inspectorSlotReason,
  inspectorSlots,
  resolveInspectorPanel
} from "./inspector-slots.js";

const none = {
  folderAvailable: false,
  gitAvailable: false,
  agentsAvailable: false,
  runLogAvailable: false
};

describe("inspector slots", () => {
  it("lists Code's four slots in order, with no Overview", () => {
    const slots = inspectorSlots(none, "code", null);
    expect(slots.map((slot) => slot.panel)).toEqual(["folder", "changes", "agents", "runlog"]);
    expect(slots.map((slot) => slot.enabled)).toEqual([false, false, false, false]);
    expect(slots[0]?.reason).toBe("No project");
  });

  it("gives Chat three slots, with no Changes even in a repository", () => {
    const slots = inspectorSlots({ ...none, gitAvailable: true }, "chat", null);
    expect(slots.map((slot) => slot.panel)).toEqual(["overview", "folder", "agents"]);
    expect(slots.map((slot) => slot.enabled)).toEqual([true, false, false]);
  });

  it("appends Background to Chat only while the session has shell work", () => {
    expect(inspectorSlotPanels("chat", none)).toEqual(["overview", "folder", "agents"]);
    expect(inspectorSlotPanels("chat", { ...none, runLogAvailable: true })).toEqual([
      "overview",
      "folder",
      "agents",
      "runlog"
    ]);
  });

  it("enables a slot exactly when it has content", () => {
    expect(enabledInspectorPanels({ ...none, folderAvailable: true }, "code")).toEqual(["folder"]);
    const all = {
      folderAvailable: true,
      gitAvailable: true,
      agentsAvailable: true,
      runLogAvailable: true
    };
    expect(enabledInspectorPanels(all, "code")).toEqual(["folder", "changes", "agents", "runlog"]);
    expect(enabledInspectorPanels(all, "chat")).toEqual(["overview", "folder", "agents", "runlog"]);
  });

  it("names the reason of every disabled slot, Folder per surface", () => {
    expect(inspectorSlotReason("folder", "chat")).toBe("No folder attached");
    expect(inspectorSlotReason("folder", "code")).toBe("No project");
    expect(inspectorSlotReason("changes", "chat")).toBe("Not a git repository");
    expect(inspectorSlotReason("agents", "code")).toBe("No sub-agents in this chat yet");
    expect(inspectorSlotReason("runlog", "code")).toBe("No background tasks");
    expect(inspectorSlotReason("overview", "chat")).toBeNull();
    const slots = inspectorSlots({ ...none, agentsAvailable: true }, "code", null);
    expect(slots.find((slot) => slot.panel === "agents")?.reason).toBeNull();
    expect(slots.find((slot) => slot.panel === "changes")?.reason).toBe("Not a git repository");
  });

  it("titles the slots, the shell's background tasks as Background", () => {
    expect(inspectorPanelLabel("folder")).toBe("Folder");
    expect(inspectorPanelLabel("agents")).toBe("Sub-Agents");
    expect(inspectorPanelLabel("runlog")).toBe("Background");
  });

  it("keeps the picked slot while it is enabled", () => {
    const all = ["overview", "folder", "changes", "agents", "runlog"] as const;
    expect(resolveInspectorPanel("agents", all, "chat")).toBe("agents");
    expect(resolveInspectorPanel("runlog", all, "code")).toBe("runlog");
  });

  it("falls back to the surface default when the picked slot is disabled or not offered", () => {
    expect(resolveInspectorPanel("changes", ["folder"], "code")).toBe("folder");
    expect(resolveInspectorPanel("changes", ["runlog"], "code")).toBe("folder");
    expect(resolveInspectorPanel("overview", ["folder", "runlog"], "code")).toBe("folder");
    expect(resolveInspectorPanel("folder", ["overview", "runlog"], "chat")).toBe("overview");
  });

  it("opens Code on Folder and Chat on Overview when nothing was picked", () => {
    const all = ["overview", "folder", "runlog"] as const;
    expect(resolveInspectorPanel(null, all, "code")).toBe("folder");
    expect(resolveInspectorPanel(null, all, "chat")).toBe("overview");
  });

  it("marks one slot selected, the fallback when the picked one is disabled", () => {
    const slots = inspectorSlots({ ...none, folderAvailable: true }, "chat", "changes");
    expect(slots.filter((slot) => slot.selected).map((slot) => slot.panel)).toEqual(["overview"]);
    const code = inspectorSlots({ ...none, folderAvailable: true }, "code", "changes");
    expect(code.filter((slot) => slot.selected).map((slot) => slot.panel)).toEqual(["folder"]);
  });

  it("reads shell work off the transcript", () => {
    expect(sessionHasShellWork([])).toBe(false);
    expect(sessionHasShellWork([{ role: "tool", toolName: "read_file" }])).toBe(false);
    expect(sessionHasShellWork([{ role: "tool", toolName: "Shell_Run" }])).toBe(true);
  });
});

describe("backgroundSlotAvailable", () => {
  it("is on for a listed task or for shell rows of a restored transcript", () => {
    const shellRow = [{ role: "tool", toolName: "shell_exec" }];
    expect(backgroundSlotAvailable(0, [])).toBe(false);
    expect(backgroundSlotAvailable(1, [])).toBe(true);
    expect(backgroundSlotAvailable(0, shellRow)).toBe(true);
  });
});
