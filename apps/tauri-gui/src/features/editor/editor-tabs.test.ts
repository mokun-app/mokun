import { describe, expect, it } from "vitest";
import {
  EMPTY_TABS,
  activateTab,
  closeTabs,
  closeTargets,
  cycleTab,
  markDeleted,
  openTab,
  pinTab,
  renameTabs,
  tabCaptions,
  updateTab,
  type TabsState
} from "./editor-tabs.js";

function paths(state: TabsState): string[] {
  return state.tabs.map((tab) => `${tab.path}${tab.preview ? "*" : ""}`);
}

function opened(...specs: Array<[string, boolean]>): TabsState {
  return specs.reduce(
    (state, [path, pinned]) => openTab(state, path, { pinned }).state,
    EMPTY_TABS
  );
}

describe("openTab", () => {
  it("replaces the clean preview tab and pins on explicit open", () => {
    let result = openTab(EMPTY_TABS, "a.ts", { pinned: false });
    expect(paths(result.state)).toEqual(["a.ts*"]);
    expect(result.created).toBe(true);
    result = openTab(result.state, "b.ts", { pinned: false });
    expect(paths(result.state)).toEqual(["b.ts*"]);
    expect(result.replaced).toBe("a.ts");
    result = openTab(result.state, "b.ts", { pinned: true });
    expect(paths(result.state)).toEqual(["b.ts"]);
    expect(result.created).toBe(false);
    result = openTab(result.state, "c.ts", { pinned: false });
    expect(paths(result.state)).toEqual(["b.ts", "c.ts*"]);
    expect(result.state.activePath).toBe("c.ts");
  });

  it("keeps a dirty preview tab and opens new tabs right of the active one", () => {
    let state = opened(["a.ts", true], ["b.ts", true]);
    state = activateTab(state, "a.ts");
    state = openTab(state, "c.ts", { pinned: false }).state;
    expect(paths(state)).toEqual(["a.ts", "c.ts*", "b.ts"]);
    state = updateTab(state, "c.ts", { dirty: true });
    state = openTab(state, "d.ts", { pinned: false }).state;
    expect(paths(state)).toEqual(["a.ts", "c.ts*", "d.ts*", "b.ts"]);
    expect(pinTab(state, "c.ts").tabs[1]?.preview).toBe(false);
    expect(pinTab(state, "a.ts")).toBe(state);
  });
});

describe("closing", () => {
  const state = activateTab(
    updateTab(opened(["a", true], ["b", true], ["c", true], ["d", true]), "c", { dirty: true }),
    "b"
  );

  it("computes close scopes", () => {
    expect(closeTargets(state, "b", "self")).toEqual(["b"]);
    expect(closeTargets(state, "b", "others")).toEqual(["a", "c", "d"]);
    expect(closeTargets(state, "b", "right")).toEqual(["c", "d"]);
    expect(closeTargets(state, "b", "saved")).toEqual(["a", "b", "d"]);
    expect(closeTargets(state, "b", "all")).toEqual(["a", "b", "c", "d"]);
    expect(closeTargets(state, "zzz", "self")).toEqual([]);
  });

  it("activates the right neighbour, then the left, then nothing", () => {
    expect(closeTabs(state, ["b"]).activePath).toBe("c");
    expect(closeTabs(state, ["b", "c", "d"]).activePath).toBe("a");
    expect(closeTabs(state, ["a"]).activePath).toBe("b");
    expect(closeTabs(state, ["a", "b", "c", "d"])).toEqual({ tabs: [], activePath: null });
    expect(closeTabs(state, [])).toBe(state);
  });

  it("cycles with wraparound", () => {
    expect(cycleTab(state, 1)).toBe("c");
    expect(cycleTab(activateTab(state, "d"), 1)).toBe("a");
    expect(cycleTab(activateTab(state, "a"), -1)).toBe("d");
    expect(cycleTab(EMPTY_TABS, 1)).toBeNull();
  });
});

describe("following the explorer", () => {
  it("remaps renamed files and folders, reporting engine moves", () => {
    const state = activateTab(
      opened(["src/a.ts", true], ["src/b.ts", true], ["x.ts", true]),
      "src/a.ts"
    );
    const renamed = renameTabs(state, "src", "lib");
    expect(paths(renamed.state)).toEqual(["lib/a.ts", "lib/b.ts", "x.ts"]);
    expect(renamed.state.activePath).toBe("lib/a.ts");
    expect(renamed.moves).toEqual([
      ["src/a.ts", "lib/a.ts"],
      ["src/b.ts", "lib/b.ts"]
    ]);
    expect(renameTabs(state, "nope", "other").state).toBe(state);
  });

  it("marks deleted files (and folder contents) while keeping buffers", () => {
    const state = opened(["src/a.ts", true], ["x.ts", false]);
    const deleted = markDeleted(state, "src");
    expect(deleted.tabs.map((tab) => tab.disk)).toEqual(["deleted", "synced"]);
    expect(markDeleted(deleted, "src")).toBe(deleted);
    expect(markDeleted(state, "x.ts").tabs[1]?.preview).toBe(false);
  });
});

describe("tabCaptions", () => {
  it("adds the folder hint only for duplicate names", () => {
    const captions = tabCaptions(["src/index.ts", "lib/index.ts", "index.ts", "README.md"]);
    expect(captions.get("src/index.ts")).toEqual({ name: "index.ts", hint: "src" });
    expect(captions.get("index.ts")).toEqual({ name: "index.ts", hint: "./" });
    expect(captions.get("README.md")).toEqual({ name: "README.md", hint: "" });
  });
});
