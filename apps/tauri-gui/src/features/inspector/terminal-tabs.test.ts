import { describe, expect, it } from "vitest";
import {
  addTerminalTab,
  closeTerminalTab,
  initialTerminalTabs,
  selectTerminalTab,
  showTerminalProject,
  terminalTabLabel
} from "./terminal-tabs.js";

const ORCHARD = "/work/orchard";
const LEDGER = "/work/ledger";

const three = () =>
  addTerminalTab(addTerminalTab(addTerminalTab(initialTerminalTabs(), ORCHARD), ORCHARD), ORCHARD);

describe("terminal tabs", () => {
  it("starts empty and activates new tabs", () => {
    expect(initialTerminalTabs().tabs).toEqual([]);
    const second = addTerminalTab(addTerminalTab(initialTerminalTabs(), ORCHARD), ORCHARD);
    expect(second.activeId).toBe("terminal-2");
    expect(selectTerminalTab(second, "terminal-1").activeId).toBe("terminal-1");
    expect(selectTerminalTab(second, "missing")).toBe(second);
  });

  it("closes the active tab onto the last remaining tab and never reuses numbers", () => {
    const closed = closeTerminalTab(selectTerminalTab(three(), "terminal-2"), "terminal-2");
    expect(closed.tabs.map((tab) => tab.index)).toEqual([1, 3]);
    expect(closed.activeId).toBe("terminal-3");
    expect(closeTerminalTab(closed, "terminal-1").activeId).toBe("terminal-3");
    expect(addTerminalTab(closed, ORCHARD).tabs.at(-1)?.index).toBe(4);
  });

  it("brings the served project's tab to the front and keeps the others", () => {
    const first = showTerminalProject(initialTerminalTabs(), ORCHARD);
    const both = showTerminalProject(first, LEDGER);
    expect(both.tabs.map((tab) => tab.root)).toEqual([ORCHARD, LEDGER]);
    const back = showTerminalProject(both, `${ORCHARD}/`);
    expect(back.tabs).toHaveLength(2);
    expect(back.activeId).toBe("terminal-1");
    expect(showTerminalProject(back, ORCHARD)).toBe(back);
  });

  it("names a tab after its folder, with the number", () => {
    expect(terminalTabLabel({ index: 2, root: "/work/orchard" })).toBe("orchard 2");
    expect(terminalTabLabel({ index: 1, root: "C:\\work\\ledger" })).toBe("ledger 1");
  });
});
