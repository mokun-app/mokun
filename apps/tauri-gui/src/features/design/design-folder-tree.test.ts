import { describe, expect, it } from "vitest";
import type { ChatProjectSummary } from "../../application/session-store.js";
import type { DesignFolderView } from "../../domain/design-folder.js";
import type { DesignPackView } from "../../domain/design-catalog.js";
import {
  buildDesignSidebarModel,
  designSidebarHeader,
  designTypeCaption,
  designTypeIcon,
  folderIdContaining,
  isMoveNoop,
  moveTargets,
  nextTreeRowIndex,
  rolledUpStatus
} from "./design-folder-tree.js";

const folder = (id: string, over: Partial<DesignFolderView> = {}): DesignFolderView => ({
  id,
  name: id.toUpperCase(),
  createdAt: 1,
  updatedAt: 1,
  readOnlyPathCount: 0,
  documentCount: 0,
  ...over
});

const design = (
  id: string,
  folderId?: string,
  over: Partial<ChatProjectSummary> = {}
): ChatProjectSummary => ({
  id,
  name: `Design ${id}`,
  updatedAt: 1,
  design: { outputType: "website", ...(folderId ? { folderId } : {}) },
  ...over
});

const PACK: DesignPackView = {
  available: true,
  outputTypes: [{ id: "website", title: "Website", icon: "globe" }],
  templates: [],
  designSystems: []
};

describe("buildDesignSidebarModel", () => {
  it("nests designs under their folder, pinned folders first then the most recent", () => {
    const model = buildDesignSidebarModel(
      [
        folder("old", { updatedAt: 5 }),
        folder("new", { updatedAt: 50 }),
        folder("pinned", { pinned: true, updatedAt: 1 })
      ],
      [design("a", "new"), design("b", "pinned"), design("c")]
    );
    expect(model.folders.map((entry) => entry.folder.id)).toEqual(["pinned", "new", "old"]);
    expect(model.folders[0]?.designs.map((d) => d.id)).toEqual(["b"]);
    expect(model.folders[2]?.designs).toEqual([]);
    expect(model.loose.map((d) => d.id)).toEqual(["c"]);
    expect(model.designCount).toBe(3);
  });

  it("keeps a design naming an unknown folder loose, and skips chat projects without a design", () => {
    const model = buildDesignSidebarModel(
      [folder("f1")],
      [design("a", "gone"), { id: "chat", name: "A chat project" }]
    );
    expect(model.loose.map((d) => d.id)).toEqual(["a"]);
    expect(model.designCount).toBe(1);
  });

  it("orders designs starred first, then last viewed", () => {
    const model = buildDesignSidebarModel(
      [folder("f1")],
      [
        design("seen-early", "f1", { lastViewedAt: 1_000 }),
        design("seen-late", "f1", { lastViewedAt: 9_000 }),
        design("starred", "f1", { pinned: true, lastViewedAt: 10 })
      ]
    );
    expect(model.folders[0]?.designs.map((d) => d.id)).toEqual([
      "starred",
      "seen-late",
      "seen-early"
    ]);
  });
});

describe("moves", () => {
  const model = buildDesignSidebarModel(
    [folder("f1"), folder("f2", { updatedAt: 0 })],
    [design("a", "f1"), design("b")]
  );

  it("finds the folder a design sits in", () => {
    expect(folderIdContaining(model, "a")).toBe("f1");
    expect(folderIdContaining(model, "b")).toBeNull();
    expect(folderIdContaining(model, null)).toBeNull();
  });

  it("offers every folder and no project, the current one marked", () => {
    expect(moveTargets(model, "a")).toEqual([
      { folderId: "f1", name: "F1", current: true },
      { folderId: "f2", name: "F2", current: false },
      { folderId: null, name: null, current: false }
    ]);
    expect(moveTargets(model, "b").at(-1)).toEqual({ folderId: null, name: null, current: true });
  });

  it("treats a move onto the folder it is in as nothing", () => {
    expect(isMoveNoop(model, "a", "f1")).toBe(true);
    expect(isMoveNoop(model, "a", "f2")).toBe(false);
    expect(isMoveNoop(model, "a", null)).toBe(false);
    expect(isMoveNoop(model, "b", null)).toBe(true);
  });
});

describe("rolledUpStatus", () => {
  it("lets what needs the user outrank a failure, which outranks a run", () => {
    expect(rolledUpStatus([null, "running", "error"])).toBe("error");
    expect(rolledUpStatus(["running", "needsInput", "error"])).toBe("needsInput");
    expect(rolledUpStatus(["needsInput", "needsApproval"])).toBe("needsApproval");
    expect(rolledUpStatus([null, null])).toBeNull();
    expect(rolledUpStatus([])).toBeNull();
  });
});

describe("type captions and the header", () => {
  it("names the output type from the pack, else spells the id out", () => {
    expect(designTypeCaption(design("a"), PACK)).toBe("Website");
    expect(designTypeCaption({ ...design("a"), design: { outputType: "app_mockup" } }, PACK)).toBe(
      "App mockup"
    );
    expect(designTypeIcon(design("a"), PACK)).toBe("globe");
    expect(designTypeIcon({ ...design("a"), design: { outputType: "x" } }, PACK)).toBe("palette");
  });

  it("counts projects and designs on the overview, names the folder and type when open", () => {
    const model = buildDesignSidebarModel(
      [folder("f1", { color: "teal" })],
      [design("a", "f1"), design("b")]
    );
    expect(designSidebarHeader(model, null, PACK)).toMatchObject({
      title: "Designs",
      subtitle: "1 project · 2 designs"
    });
    expect(designSidebarHeader(model, design("a", "f1"), PACK)).toEqual({
      title: "Design a",
      subtitle: "F1 · Website",
      icon: "globe",
      color: "teal"
    });
    expect(
      designSidebarHeader(buildDesignSidebarModel([], [design("b")]), null, PACK).subtitle
    ).toBe("1 design");
  });
});

describe("nextTreeRowIndex", () => {
  it("moves with the arrows, clamps at the ends and ignores other keys", () => {
    expect(nextTreeRowIndex("ArrowDown", 0, 3)).toBe(1);
    expect(nextTreeRowIndex("ArrowDown", 2, 3)).toBe(2);
    expect(nextTreeRowIndex("ArrowUp", 0, 3)).toBe(0);
    expect(nextTreeRowIndex("Home", 2, 3)).toBe(0);
    expect(nextTreeRowIndex("End", 0, 3)).toBe(2);
    expect(nextTreeRowIndex("a", 0, 3)).toBeNull();
    expect(nextTreeRowIndex("ArrowDown", 0, 0)).toBeNull();
  });
});
