import { describe, expect, it } from "vitest";
import { customizePanes, settingsSurfaceOf } from "./shell-modal.js";

describe("customize panes", () => {
  it("offers the Swift pane sets per surface", () => {
    expect(customizePanes("code").map((pane) => pane.id)).toEqual([
      "memory",
      "index",
      "subAgents",
      "mcp",
      "skills",
      "security",
      "docsync"
    ]);
    expect(customizePanes("design").map((pane) => pane.id)).toEqual([
      "memory",
      "index",
      "mcp",
      "skills"
    ]);
  });

  it("gives the Chat tab no project group: its settings are the project home's", () => {
    expect(customizePanes("chat")).toEqual([]);
    expect(settingsSurfaceOf({ surface: "chat", designTab: false })).toBe("chat");
    expect(settingsSurfaceOf({ surface: "chat", designTab: true })).toBe("design");
    expect(settingsSurfaceOf({ surface: "code", designTab: false })).toBe("code");
  });
});
