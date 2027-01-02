/** Invented uncommitted files and a stand-in for their shared store, for the tests of its views. */

import { vi } from "vitest";
import type { GitDiffFile, WorkspaceChanges } from "../../application/inspector-store.js";

export function uncommittedFiles(): GitDiffFile[] {
  return [
    {
      id: "src/a.ts",
      path: "src/a.ts",
      status: " M",
      patch:
        "diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,2 +1,2 @@\n ctx\n-old\n+new\n",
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
      patch: "@@ -0,0 +1 @@\n+hello\n",
      hunks: [{ id: "hunk-0", header: "@@ -0,0 +1 @@", lines: [{ raw: "+hello", kind: "added" }] }],
      insertions: 1,
      deletions: 0,
      isUntracked: true
    }
  ];
}

export function changesStub(overrides: Partial<WorkspaceChanges> = {}): WorkspaceChanges {
  return {
    files: [],
    stashes: 0,
    error: null,
    notRepo: false,
    loading: false,
    follow: vi.fn(() => () => {}),
    reload: vi.fn(),
    discardFile: vi.fn(),
    discardHunk: vi.fn(),
    ...overrides
  };
}
