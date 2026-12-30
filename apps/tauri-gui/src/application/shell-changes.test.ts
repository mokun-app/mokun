import { describe, expect, it } from "vitest";
import {
  INITIAL_APP_SHELL,
  shellBrowserSet,
  shellCanvasSessionSelected,
  shellCompanion,
  shellEditorSet
} from "./app-shell-store.js";
import { shellChangesClosed, shellChangesOpened } from "./shell-changes.js";

const code = shellCanvasSessionSelected({ ...INITIAL_APP_SHELL, surface: "code" }, "s1");
const open = shellChangesOpened(shellBrowserSet(code, true), "s1");

describe("changes in the companion slot", () => {
  it("stands in front of the browser, which returns when it closes", () => {
    expect(shellCompanion(open)).toBe("changes");
    expect(shellCompanion(shellChangesClosed(open))).toBe("browser");
  });

  it("belongs to its chat", () => {
    const elsewhere = shellCanvasSessionSelected(open, "s2");
    expect(shellCompanion(elsewhere)).toBe("browser");
    expect(shellCompanion(shellCanvasSessionSelected(elsewhere, "s1"))).toBe("changes");
  });

  it("gives way to the surface opened next", () => {
    expect(shellCompanion(shellEditorSet(open, true))).toBe("editor");
    expect(shellCompanion(shellBrowserSet(open, true))).toBe("browser");
  });

  it("stays out of the Design tab", () => {
    expect(shellCompanion({ ...open, designTab: true, browserOpen: false })).toBe("none");
  });
});
