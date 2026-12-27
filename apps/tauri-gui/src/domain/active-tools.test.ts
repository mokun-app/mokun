import { describe, expect, it } from "vitest";
import {
  activeToolGroupTitle,
  groupSummary,
  isGroupOn,
  readChatToolCatalog,
  isToolOn,
  readToolSwitches,
  switchingTool,
  thousandsOfTokens,
  withToolSwitches
} from "./active-tools.js";

const READ = { name: "read_notes", tokens: 400, defaultDeferred: false, active: true };
const WRITE = { name: "write_notes", tokens: 600, defaultDeferred: false, active: true };
const CHART = { name: "make_chart", tokens: 1500, defaultDeferred: true, active: false };
const UNSAVED = new Map<string, boolean>();
const GROUPS = [
  { id: "files", label: "Files", tools: [READ, WRITE] },
  { id: "extra", label: "Extra things", tools: [CHART] }
];
const NONE = { disabled: [], enabled: [] };

describe("isToolOn", () => {
  it("shows the runtime's state until an unsaved flip overrides it", () => {
    expect(isToolOn(READ, UNSAVED)).toBe(true);
    expect(isToolOn(CHART, UNSAVED)).toBe(false);
    expect(isToolOn(CHART, new Map([["make_chart", true]]))).toBe(true);
    expect(isToolOn(READ, new Map([["read_notes", false]]))).toBe(false);
  });
});

describe("switchingTool", () => {
  it("adds, sorts and de-duplicates the switched-off list", () => {
    const zeta = { ...READ, name: "zeta" };
    const off = switchingTool(zeta, false, { disabled: ["alpha"], enabled: [] });
    expect(off.disabled).toEqual(["alpha", "zeta"]);
    expect(switchingTool(zeta, false, off)).toEqual(off);
  });

  it("removes a tool that is switched on again", () => {
    expect(switchingTool(READ, true, { disabled: ["zeta", "read_notes"], enabled: [] })).toEqual({
      disabled: ["zeta"],
      enabled: []
    });
  });

  it("pins a default-deferred tool on and leaves no entry when it goes back to default", () => {
    const pinned = switchingTool(CHART, true, NONE);
    expect(pinned).toEqual({ disabled: [], enabled: ["make_chart"] });
    expect(switchingTool(CHART, false, pinned)).toEqual(NONE);
  });
});

describe("thousandsOfTokens", () => {
  it("shows thousands with one decimal", () => {
    expect(thousandsOfTokens(2500)).toBe("2.5k tokens");
    expect(thousandsOfTokens(40)).toBe("0.0k tokens");
  });
});

describe("activeToolGroupTitle", () => {
  it("names the onboarding choices", () => {
    expect(activeToolGroupTitle({ id: "whiteboards", label: "x", tools: [] })).toBe("Whiteboards");
    expect(activeToolGroupTitle({ id: "browser", label: "x", tools: [] })).toBe("Browser control");
  });

  it("localizes known ids and falls back to the runtime label", () => {
    expect(activeToolGroupTitle(GROUPS[0]!)).toBe("Files");
    expect(activeToolGroupTitle({ id: "office_edits", label: "x", tools: [] })).toBe(
      "Edit Office files"
    );
    expect(activeToolGroupTitle(GROUPS[1]!)).toBe("Extra things");
  });
});

describe("readChatToolCatalog", () => {
  it("reads the onboarding choices, and none from an older runtime", () => {
    const choice = {
      id: "whiteboards",
      label: "Whiteboards",
      tools: [{ name: "draw_board", tokens: 90, defaultDeferred: true, active: false }]
    };
    expect(readChatToolCatalog({ groups: [], onboarding: [choice] })).toEqual({
      groups: [],
      onboarding: [choice]
    });
    expect(readChatToolCatalog({ groups: [] })).toEqual({ groups: [], onboarding: [] });
  });

  it("drops malformed rows and keeps the rest", () => {
    const read = readChatToolCatalog({
      groups: [
        {
          id: "web",
          label: "Web",
          tools: [{ name: "fetch_page", tokens: 120.4 }, { tokens: 3 }, 7]
        },
        { label: "no id", tools: [] },
        "nope"
      ]
    });
    expect(read?.groups).toEqual([
      {
        id: "web",
        label: "Web",
        tools: [{ name: "fetch_page", tokens: 120, defaultDeferred: false, active: false }]
      }
    ]);
  });

  it("keeps the runtime's token totals", () => {
    expect(readChatToolCatalog({ groups: [], tokensOn: 10, tokensAll: 30 })).toMatchObject({
      tokensOn: 10,
      tokensAll: 30
    });
  });

  it("rejects a result without groups", () => {
    expect(readChatToolCatalog({})).toBeNull();
    expect(readChatToolCatalog(null)).toBeNull();
  });
});

describe("readToolSwitches / withToolSwitches", () => {
  it("reads string entries only and writes both lists", () => {
    expect(readToolSwitches({ chatDisabledTools: ["a", 3, "b"], chatEnabledTools: ["c"] })).toEqual(
      {
        disabled: ["a", "b"],
        enabled: ["c"]
      }
    );
    expect(readToolSwitches({})).toEqual(NONE);
    expect(readToolSwitches(null)).toEqual(NONE);
    expect(withToolSwitches({ theme: "dark" }, { disabled: ["a"], enabled: ["c"] })).toEqual({
      theme: "dark",
      chatDisabledTools: ["a"],
      chatEnabledTools: ["c"]
    });
  });
});

describe("onboarding groups", () => {
  const web = {
    id: "web",
    label: "Web",
    tools: [
      { name: "fetch_page", tokens: 10, defaultDeferred: false, active: true },
      { name: "find_pages", tokens: 20, defaultDeferred: true, active: false }
    ]
  };

  it("is on only while all of its tools are on", () => {
    expect(isGroupOn(web, new Map([["find_pages", true]]))).toBe(true);
    expect(isGroupOn(web, UNSAVED)).toBe(false);
  });

  it("summarizes known groups and none else", () => {
    expect(groupSummary({ id: "office_edits", label: "x", tools: [] })).toBe(
      "Change Word, Excel and PowerPoint files you already have"
    );
    expect(groupSummary({ id: "browser", label: "x", tools: [] })).toBe(
      "Open websites in the browser pane and click through them"
    );
    expect(groupSummary(web)).toBeNull();
    expect(groupSummary({ id: "future", label: "Future", tools: [] })).toBeNull();
  });
});
