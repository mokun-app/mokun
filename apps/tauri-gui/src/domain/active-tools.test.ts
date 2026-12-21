import { describe, expect, it } from "vitest";
import {
  activeToolGroupTitle,
  groupSummary,
  isGroupOn,
  readChatToolCatalog,
  isToolOn,
  readToolSwitches,
  switchingGroup,
  switchingTool,
  thousandsOfTokens,
  tokenTotals,
  withToolSwitches
} from "./active-tools.js";

const READ = { name: "read_notes", tokens: 400, defaultDeferred: false };
const WRITE = { name: "write_notes", tokens: 600, defaultDeferred: false };
const CHART = { name: "make_chart", tokens: 1500, defaultDeferred: true };
const GROUPS = [
  { id: "files", label: "Files", tools: [READ, WRITE] },
  { id: "extra", label: "Extra things", tools: [CHART] }
];
const NONE = { disabled: [], enabled: [] };

describe("isToolOn", () => {
  it("is on unless the default or the user defers it, and a pin wins", () => {
    expect(isToolOn(READ, NONE)).toBe(true);
    expect(isToolOn(CHART, NONE)).toBe(false);
    expect(isToolOn(READ, { disabled: ["read_notes"], enabled: [] })).toBe(false);
    expect(isToolOn(CHART, { disabled: [], enabled: ["make_chart"] })).toBe(true);
    expect(isToolOn(READ, { disabled: ["read_notes"], enabled: ["read_notes"] })).toBe(true);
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

describe("tokenTotals", () => {
  it("counts the tools still on against all listed tools", () => {
    expect(tokenTotals(GROUPS, NONE)).toEqual({ on: 1000, all: 2500 });
    expect(
      tokenTotals(GROUPS, { disabled: ["write_notes", "unknown_tool"], enabled: ["make_chart"] })
    ).toEqual({
      on: 1900,
      all: 2500
    });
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
      tools: [{ name: "draw_board", tokens: 90, defaultDeferred: true }]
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
        tools: [{ name: "fetch_page", tokens: 120, defaultDeferred: false }]
      }
    ]);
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
      { name: "fetch_page", tokens: 10, defaultDeferred: false },
      { name: "find_pages", tokens: 20, defaultDeferred: true }
    ]
  };

  it("is on only while all of its tools are on", () => {
    expect(isGroupOn(web, { disabled: [], enabled: ["find_pages"] })).toBe(true);
    expect(isGroupOn(web, NONE)).toBe(false);
    expect(isGroupOn(web, { disabled: ["fetch_page"], enabled: ["find_pages"] })).toBe(false);
  });

  it("switches every tool of a group at once, sorted", () => {
    const off = switchingGroup(web, false, { disabled: ["zz_tool"], enabled: ["find_pages"] });
    expect(off).toEqual({ disabled: ["fetch_page", "zz_tool"], enabled: [] });
    expect(switchingGroup(web, true, off)).toEqual({
      disabled: ["zz_tool"],
      enabled: ["find_pages"]
    });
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
