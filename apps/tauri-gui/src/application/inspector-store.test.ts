import { describe, expect, it } from "vitest";
import {
  INITIAL_INSPECTOR,
  artifactSeenBaselineReset,
  artifactSelected,
  artifactsCataloged,
  artifactsSeen,
  hasUnseenArtifacts,
  persistInspectorPanel,
  readPersistedInspectorPanel,
  subAgentSelected,
  gitChangesListed,
  gitChangesParams,
  gitCleared,
  gitUnanswered,
  gitFileSelected,
  hunkPatchBody,
  panelSelected
} from "./inspector-store.js";

const listing = [
  { path: "artifacts/report.html", size: 1200, modifiedAt: 300 },
  { path: "artifacts/notes.md", size: 100, modifiedAt: 200 },
  { path: "skill_output/data.csv", size: 50, modifiedAt: 100 }
];

describe("inspector transitions", () => {
  it("switches panels by reference stability", () => {
    expect(INITIAL_INSPECTOR.activePanel).toBeNull();
    const next = panelSelected(INITIAL_INSPECTOR, "runlog");
    expect(next.activePanel).toBe("runlog");
    expect(panelSelected(next, "runlog")).toBe(next);
  });

  it("clears stale selections on recatalog", () => {
    let state = artifactsCataloged(INITIAL_INSPECTOR, listing, [], []);
    state = artifactSelected(state, "artifacts/report.html");
    expect(state.selectedArtifactPath).toBe("artifacts/report.html");
    state = artifactsCataloged(
      state,
      [{ path: "artifacts/notes.md", size: 1, modifiedAt: 1 }],
      [],
      []
    );
    expect(state.selectedArtifactPath).toBeNull();
    expect(state.artifacts.map((entry) => entry.path)).toEqual(["artifacts/notes.md"]);
  });

  it("returns the same state when recataloging identical content", () => {
    const listing = [{ path: "artifacts/a.md", size: 1, modifiedAt: 1 }];
    const once = artifactsCataloged(INITIAL_INSPECTOR, listing, [], []);
    expect(artifactsCataloged(once, listing, [], [])).toBe(once);
  });
  it("rejects selection of unknown paths", () => {
    const state = artifactsCataloged(INITIAL_INSPECTOR, listing, [], []);
    expect(artifactSelected(state, "artifacts/ghost.md")).toBe(state);
    expect(artifactSelected(state, null)).toBe(state);
  });
});

const gitResult = {
  success: true,
  files: [
    {
      id: "src/a.ts",
      path: "src/a.ts",
      status: " M",
      patch: "@@ -1,2 +1,2 @@\n ctx\n-old\n+new",
      hunks: [
        {
          id: "hunk-0",
          header: "@@ -1,2 +1,2 @@",
          lines: [
            { raw: " ctx", kind: "context" },
            { raw: "-old", kind: "removed" },
            { raw: "+new", kind: "added" }
          ]
        }
      ],
      insertions: 1,
      deletions: 1,
      isUntracked: false
    },
    {
      id: "new.md",
      path: "new.md",
      status: "??",
      patch: "@@ -0,0 +1 @@\n+hello",
      hunks: [{ id: "hunk-0", header: "@@ -0,0 +1 @@", lines: [{ raw: "+hello", kind: "added" }] }],
      insertions: 1,
      deletions: 0,
      isUntracked: true
    }
  ]
};

describe("gitChangesListed", () => {
  it("knows a project that has not answered from one without changes", () => {
    const clean = gitChangesListed(INITIAL_INSPECTOR, { success: true, repo: true, files: [] });
    expect(gitUnanswered(INITIAL_INSPECTOR)).toBe(true);
    expect(gitUnanswered(clean)).toBe(false);
    expect(gitUnanswered(gitCleared(clean))).toBe(true);
    expect(gitUnanswered(gitChangesListed(INITIAL_INSPECTOR, { success: false }))).toBe(false);
    const noRepo = { success: true, repo: false, files: [] };
    expect(gitUnanswered(gitChangesListed(INITIAL_INSPECTOR, noRepo))).toBe(false);
  });

  it("adopts fresh lists and clears errors and stale selection", () => {
    let state = gitChangesListed(INITIAL_INSPECTOR, { success: false, error: "no repo" });
    expect(state.gitError).toBe("no repo");
    expect(state.gitFiles).toEqual([]);
    state = gitChangesListed(state, gitResult);
    expect(state.gitError).toBeNull();
    expect(state.gitFiles.map((file) => file.id)).toEqual(["src/a.ts", "new.md"]);
    state = gitFileSelected(state, "src/a.ts");
    state = gitChangesListed(state, { success: true, files: [] });
    expect(state.selectedGitFileId).toBeNull();
  });

  it("keeps the previous list on failure and ignores malformed payloads", () => {
    const loaded = gitChangesListed(INITIAL_INSPECTOR, gitResult);
    const failed = gitChangesListed(loaded, { success: false });
    expect(failed.gitError).toBe("Failed to load git changes");
    expect(failed.gitFiles).toBe(loaded.gitFiles);
    expect(gitChangesListed(loaded, null)).toBe(loaded);
    expect(gitChangesListed(loaded, { success: true, files: [{ id: "x" }] })).toBe(loaded);
  });

  it("keeps the same state on {unchanged:true} and remembers the revision of full answers", () => {
    const loaded = gitChangesListed(INITIAL_INSPECTOR, { ...gitResult, revision: "r1" });
    expect(loaded.gitRevision).toBe("r1");
    expect(gitChangesListed(loaded, { success: true, unchanged: true, revision: "r1" })).toBe(
      loaded
    );
    const next = gitChangesListed(loaded, { ...gitResult, revision: "r2" });
    expect(next.gitRevision).toBe("r2");
    expect(gitChangesListed(INITIAL_INSPECTOR, gitResult).gitRevision).toBeNull();
  });

  it("asks with the remembered revision only, never a folder", () => {
    expect(gitChangesParams(null)).toEqual({});
    expect(gitChangesParams("r1")).toEqual({ ifRevisionNot: "r1" });
  });

  it("treats repo:false as no repository, not as an error, and drops the previous list", () => {
    const loaded = gitFileSelected(
      gitChangesListed(INITIAL_INSPECTOR, { ...gitResult, repo: true, revision: "r1" }),
      "new.md"
    );
    expect(loaded.gitAvailable).toBe(true);
    const none = gitChangesListed(loaded, { success: true, repo: false, files: [], revision: "" });
    expect(none.gitAvailable).toBe(false);
    expect(none.gitFiles).toEqual([]);
    expect(none.gitError).toBeNull();
    expect(none.gitRevision).toBeNull();
    expect(none.selectedGitFileId).toBeNull();
    expect(gitChangesListed(none, { success: true, repo: false, files: [] })).toBe(none);
  });

  it("keeps working against a runtime that does not name repo", () => {
    expect(gitChangesListed(INITIAL_INSPECTOR, gitResult).gitAvailable).toBe(true);
  });

  it("clears the git fields when the folder goes away, unchanged when already clear", () => {
    const loaded = gitChangesListed(INITIAL_INSPECTOR, { ...gitResult, revision: "r1" });
    const cleared = gitCleared(loaded);
    expect(cleared.gitFiles).toEqual([]);
    expect(cleared.gitAvailable).toBe(false);
    expect(cleared.gitRevision).toBeNull();
    expect(gitCleared(cleared)).toBe(cleared);
    expect(gitCleared(INITIAL_INSPECTOR)).toBe(INITIAL_INSPECTOR);
  });

  it("forgets the revision on failure so the next poll asks for the full list", () => {
    const loaded = gitChangesListed(INITIAL_INSPECTOR, { ...gitResult, revision: "r1" });
    const failed = gitChangesListed(loaded, { success: false, error: "boom" });
    expect(failed.gitRevision).toBeNull();
    expect(gitChangesListed(failed, { success: false, error: "boom" })).toBe(failed);
  });

  it("selects only known files", () => {
    const loaded = gitChangesListed(INITIAL_INSPECTOR, gitResult);
    expect(gitFileSelected(loaded, "ghost")).toBe(loaded);
    const selected = gitFileSelected(loaded, "new.md");
    expect(selected.selectedGitFileId).toBe("new.md");
    expect(gitFileSelected(selected, null).selectedGitFileId).toBeNull();
  });

  it("builds hunk patch bodies for reverse-apply", () => {
    const loaded = gitChangesListed(INITIAL_INSPECTOR, gitResult);
    const hunk = loaded.gitFiles[0]?.hunks[0];
    expect(hunk && hunkPatchBody(hunk)).toBe("@@ -1,2 +1,2 @@\n ctx\n-old\n+new");
  });
});

describe("inspector tab state", () => {
  it("persists the selected tab, migrates the old Files id and ignores unknown values", () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key)
    };
    expect(readPersistedInspectorPanel(storage)).toBeNull();
    persistInspectorPanel("changes", storage);
    expect(map.get("mokun.inspectorTab")).toBe('"changes"');
    expect(readPersistedInspectorPanel(storage)).toBe("changes");
    storage.setItem("mokun.inspectorTab", '"files"');
    expect(readPersistedInspectorPanel(storage)).toBe("folder");
    storage.setItem("mokun.inspectorTab", '"media"');
    expect(readPersistedInspectorPanel(storage)).toBeNull();
  });
});

describe("chat Overview file scopes", () => {
  it("baselines the first catalog as seen and lights only new generated files", () => {
    let state = artifactsCataloged(INITIAL_INSPECTOR, listing, [], []);
    expect(hasUnseenArtifacts(state)).toBe(false);
    state = artifactsCataloged(
      state,
      [...listing, { path: "artifacts/new.html", size: 1, modifiedAt: 400 }],
      [],
      [{ path: "/uploads/photo.png", source: "User upload", uploaded: true }]
    );
    expect(hasUnseenArtifacts(state)).toBe(true);
    state = artifactsSeen(state);
    expect(hasUnseenArtifacts(state)).toBe(false);
    expect(artifactsSeen(state)).toBe(state);
    // A new session re-baselines instead of flagging its whole history.
    state = artifactsCataloged(
      artifactSeenBaselineReset(state),
      [{ path: "artifacts/other.md", size: 1, modifiedAt: 1 }],
      [],
      []
    );
    expect(hasUnseenArtifacts(state)).toBe(false);
  });
});

describe("sub-agent selection", () => {
  it("keeps the drilled-in agent per state, unchanged when equal", () => {
    const picked = subAgentSelected(INITIAL_INSPECTOR, "a1");
    expect(picked.selectedSubAgentId).toBe("a1");
    expect(subAgentSelected(picked, "a1")).toBe(picked);
    expect(subAgentSelected(picked, null).selectedSubAgentId).toBeNull();
  });
});
