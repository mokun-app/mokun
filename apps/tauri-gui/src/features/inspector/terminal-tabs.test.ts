import { describe, expect, it } from "vitest";
import {
  addTerminalTab,
  closeTerminalTab,
  initialTerminalTabs,
  selectTerminalTab,
  terminalTabLabel
} from "./terminal-tabs.js";

describe("terminal tabs", () => {
  it("starts with one active tab and activates new tabs", () => {
    const first = initialTerminalTabs();
    expect(first.tabs.map((tab) => tab.index)).toEqual([1]);
    const second = addTerminalTab(first);
    expect(second.activeId).toBe("terminal-2");
    expect(selectTerminalTab(second, "terminal-1").activeId).toBe("terminal-1");
    expect(selectTerminalTab(second, "missing")).toBe(second);
  });

  it("closes the active tab onto the last remaining tab and never reuses numbers", () => {
    const three = addTerminalTab(addTerminalTab(initialTerminalTabs()));
    const selected = selectTerminalTab(three, "terminal-2");
    const closed = closeTerminalTab(selected, "terminal-2");
    expect(closed.tabs.map((tab) => tab.index)).toEqual([1, 3]);
    expect(closed.activeId).toBe("terminal-3");
    expect(closeTerminalTab(closed, "terminal-1").activeId).toBe("terminal-3");
    expect(addTerminalTab(closed).tabs.at(-1)?.index).toBe(4);
    const empty = closeTerminalTab(closeTerminalTab(closed, "terminal-1"), "terminal-3");
    expect(empty).toMatchObject({ tabs: [], activeId: null });
  });

  it("numbers tabs like the Mac client", () => {
    expect(terminalTabLabel(2)).toBe("shell 2");
  });
});
