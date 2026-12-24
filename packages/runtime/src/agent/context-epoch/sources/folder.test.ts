import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  DESIGN_PROJECT_TOOL_NAMES,
  resolveChatToolSurface
} from "../../../tools/chat-tool-surface.js";
import { generateCoworkCorpus } from "../../../tools/document/fixtures/cowork-corpus.js";
import { buildFolderManifest, type FolderManifest } from "../../folder-manifest.js";
import { AmbientInputStore, folderAmbientInput } from "../ambient-inputs.js";
import { createDefaultContextSourceRegistry } from "../default-registry.js";
import { initializeContextEpoch, reconcileContextEpoch } from "../reconcile.js";
import {
  createFolderContextSource,
  folderLadder,
  FOLDER_LADDER_TOOLS,
  type FolderSourceValue
} from "./folder.js";

function manifest(overrides: Partial<FolderManifest> = {}): FolderManifest {
  return {
    totalFiles: 12,
    totalBytes: 2_500_000,
    truncated: false,
    byKind: { pdf: 5, spreadsheet: 4, word: 3 },
    topLevel: [
      { name: "Rechnungen", kind: "folder", files: 8, bytes: 2_000_000 },
      { name: "Lizenzen.xlsx", kind: "spreadsheet", bytes: 17_000 }
    ],
    topLevelMore: 0,
    newest: [{ path: "Lizenzen.xlsx", bytes: 17_000, modified: "2025-09-28" }],
    largest: [{ path: "Rechnungen/Archiv.pdf", bytes: 1_800_000, modified: "2025-01-02" }],
    ...overrides
  };
}

const chatTools = resolveChatToolSurface();
type Attached = Extract<FolderSourceValue, { attached: true }>;
const attached = (overrides: Partial<Attached> = {}): Attached => {
  const base = folderAmbientInput(
    {
      root: "/Users/dev/Projekt",
      manifest: manifest(),
      coverage: { searchable: 3, total: 12, ready: false }
    },
    chatTools,
    FOLDER_LADDER_TOOLS
  );
  if (!base.attached) throw new Error("expected an attached folder");
  return { ...base, ...overrides };
};

describe("mokun/folder history source", () => {
  const source = createFolderContextSource(new AmbientInputStore());

  it("renders the manifest, coverage, the ladder and the citation contract once", () => {
    const text = source.renderBaseline(attached());
    expect(text).toContain(
      "[WORKING FOLDER] /Users/dev/Projekt is attached to this chat (read/write)"
    );
    expect(text).toContain("12 files · 2.4 MB: 5 pdf, 4 spreadsheet, 3 word");
    expect(text).toContain("Top level: Rechnungen/ (8 files) · Lizenzen.xlsx");
    expect(text).toContain("Search index: 3 of 12 files searchable so far");
    expect(text).toMatch(/workspace_search.*inside PDF\/Word\/Excel\/PowerPoint/);
    expect(text).toContain("Licenses.xlsx · Costs!C5");
  });

  it("names only offered tools (design project surface)", () => {
    const offered = [...DESIGN_PROJECT_TOOL_NAMES];
    const ladder = folderLadder(FOLDER_LADDER_TOOLS.filter((t) => offered.includes(t))).join("\n");
    for (const name of FOLDER_LADDER_TOOLS) {
      if (!offered.includes(name)) expect(ladder).not.toContain(`\`${name}\``);
    }
    expect(ladder).toContain("`workspace_read`");
  });

  it("appends a delta on change, re-announces coverage only per 25 % step or when ready, and a detach notice", () => {
    const base = attached();
    const moreIndexed = attached({ coverage: { searchable: 4, total: 12, ready: false } });
    expect(source.equal!(base, moreIndexed)).toBe(true);
    const ready = attached({ coverage: { searchable: 12, total: 12, ready: true } });
    expect(source.equal!(base, ready)).toBe(false);
    expect(source.renderUpdate(base, ready)).toContain("all 12 files searchable");
    const grown = attached({
      manifest: manifest({ totalFiles: 14, byKind: { pdf: 7, spreadsheet: 4, word: 3 } })
    });
    expect(source.renderUpdate(base, grown)).toMatch(
      /update for \/Users\/dev\/Projekt: now 14 files .*\(\+2 files\)/
    );
    expect(source.renderUpdate(base, { attached: false })).toContain("was detached");
    expect(source.renderBaseline({ attached: false })).toBe("");
  });
});

describe("folder attach is history-only (KV)", () => {
  it("never enters the baseline; attaching mid-epoch appends one notice", async () => {
    const store = new AmbientInputStore();
    const registry = createDefaultContextSourceRegistry(store);
    store.set({
      env: { workspaceSummary: "chat", cwd: "/tmp", surface: "chat" },
      folder: { attached: false }
    });
    const init = await initializeContextEpoch(registry);
    if (init.tag !== "Ready") throw new Error(init.tag);
    expect(init.baseline).not.toContain("WORKING FOLDER");
    const first = await reconcileContextEpoch(registry, init.snapshot, { baseline: init.baseline });
    store.set({ folder: attached() });
    const second = await reconcileContextEpoch(registry, first.snapshot, {
      baseline: init.baseline
    });
    expect(second.tag).toBe("Updated");
    expect(second.baseline).toBe(init.baseline);
    expect(second.tag === "Updated" && second.notices.join("\n")).toContain("[WORKING FOLDER]");
    const third = await reconcileContextEpoch(registry, second.snapshot, {
      baseline: init.baseline
    });
    expect(third.tag).toBe("Unchanged");
  });
});

describe("folder manifest", () => {
  it("counts kinds, lists the top level and highlights newest/largest", async () => {
    const corpus = await generateCoworkCorpus(await makeTempDir("mokun-manifest-"), {
      fillers: 12
    });
    const result = await buildFolderManifest(corpus.root);
    expect(result.totalFiles).toBe(19);
    expect(result.byKind).toMatchObject({
      pdf: 2,
      spreadsheet: 2,
      word: 1,
      presentation: 1,
      text: 13
    });
    expect(result.topLevel[0]).toMatchObject({ name: "archiv", kind: "folder", files: 12 });
    expect(result.topLevel.map((e) => e.name)).toContain("Lizenzen.xlsx");
    expect(result.largest).toHaveLength(5);
    expect(result.truncated).toBe(false);
  }, 60_000);
});
