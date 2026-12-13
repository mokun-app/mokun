import { describe, expect, it } from "vitest";
import {
  activeToolGroupTitle,
  groupSummary,
  isGroupOn,
  readChatToolCatalog,
  readDisabledTools,
  switchingGroup,
  switchingTool,
  thousandsOfTokens,
  tokenTotals
} from "./active-tools.js";

const GROUPS = [
  {
    id: "files",
    label: "Files",
    tools: [
      { name: "read_notes", tokens: 400 },
      { name: "write_notes", tokens: 600 }
    ]
  },
  { id: "extra", label: "Extra things", tools: [{ name: "make_chart", tokens: 1500 }] }
];

describe("switchingTool", () => {
  it("adds, sorts and de-duplicates the switched-off list", () => {
    expect(switchingTool("zeta", false, ["alpha"])).toEqual(["alpha", "zeta"]);
    expect(switchingTool("alpha", false, ["alpha", "zeta"])).toEqual(["alpha", "zeta"]);
    expect(switchingTool("beta", false, ["zeta", "alpha"])).toEqual(["alpha", "beta", "zeta"]);
  });

  it("removes a tool that is switched on again", () => {
    expect(switchingTool("alpha", true, ["zeta", "alpha"])).toEqual(["zeta"]);
    expect(switchingTool("missing", true, ["alpha"])).toEqual(["alpha"]);
  });
});

describe("tokenTotals", () => {
  it("counts the tools still on against all listed tools", () => {
    expect(tokenTotals(GROUPS, [])).toEqual({ on: 2500, all: 2500 });
    expect(tokenTotals(GROUPS, ["write_notes", "unknown_tool"])).toEqual({ on: 1900, all: 2500 });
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
      tools: [{ name: "draw_board", tokens: 90 }]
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
      { id: "web", label: "Web", tools: [{ name: "fetch_page", tokens: 120 }] }
    ]);
  });

  it("rejects a result without groups", () => {
    expect(readChatToolCatalog({})).toBeNull();
    expect(readChatToolCatalog(null)).toBeNull();
  });
});

describe("readDisabledTools", () => {
  it("reads string entries only", () => {
    expect(readDisabledTools({ chatDisabledTools: ["a", 3, "b"] })).toEqual(["a", "b"]);
    expect(readDisabledTools({})).toEqual([]);
    expect(readDisabledTools(null)).toEqual([]);
  });
});

describe("onboarding groups", () => {
  const web = {
    id: "web",
    label: "Web",
    tools: [
      { name: "fetch_page", tokens: 10 },
      { name: "find_pages", tokens: 20 }
    ]
  };

  it("is on only while none of its tools is off", () => {
    expect(isGroupOn(web, ["other_tool"])).toBe(true);
    expect(isGroupOn(web, ["find_pages"])).toBe(false);
  });

  it("switches every tool of a group at once, sorted", () => {
    const off = switchingGroup(web, false, ["zz_tool"]);
    expect(off).toEqual(["fetch_page", "find_pages", "zz_tool"]);
    expect(switchingGroup(web, true, off)).toEqual(["zz_tool"]);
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
