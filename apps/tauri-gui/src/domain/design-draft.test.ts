import { describe, expect, it } from "vitest";
import { DESIGN_DRAFT_MIN_INTERVAL_MS } from "@mokun/runtime/design-preview-agent";
import {
  chooseDraft,
  draftIsPage,
  draftReloadDelay,
  readDesignDraft,
  readDesignDrafts,
  readSubAgentDrafts
} from "./design-draft.js";

const step = (id: string, phase: string, designDraft?: unknown) => ({
  id,
  phase,
  ...(designDraft === undefined ? {} : { designDraft })
});

describe("readDesignDraft", () => {
  it("finds the draft of the newest running step", () => {
    const draft = readDesignDraft({
      steps: [
        step("a", "running", { ref: "artifacts/old/old.html", revision: 1, startedAt: 10 }),
        step("b", "running", { ref: "artifacts/new/new.html", revision: 4, startedAt: 20 })
      ]
    });
    expect(draft).toEqual({
      ref: "artifacts/new/new.html",
      revision: 4,
      startedAt: 20,
      visible: true,
      chars: 0
    });
  });

  it("reads the streamed size and treats a draft without `visible` as visible", () => {
    const draft = readDesignDraft({
      steps: [
        step("a", "running", {
          ref: "artifacts/a/a.html",
          revision: 2,
          startedAt: 1,
          visible: true,
          chars: 4096
        })
      ]
    });
    expect(draft).toMatchObject({ visible: true, chars: 4096 });
  });

  it("does not load a draft that renders nothing yet, and falls back to an older visible one", () => {
    const hidden = {
      ref: "artifacts/car/car.html",
      revision: 0,
      startedAt: 3,
      visible: false,
      chars: 900
    };
    expect(readDesignDraft({ steps: [step("a", "running", hidden)] })).toBeNull();
    expect(
      readDesignDraft({
        steps: [
          step("a", "running", { ref: "artifacts/a/a.html", revision: 2, startedAt: 1 }),
          step("b", "running", hidden)
        ]
      })?.ref
    ).toBe("artifacts/a/a.html");
  });

  it("ignores settled steps, steps without a draft and malformed drafts", () => {
    expect(
      readDesignDraft({
        steps: [
          step("a", "completed", { ref: "artifacts/a/a.html", revision: 1, startedAt: 1 }),
          step("b", "running"),
          step("c", "running", { ref: "../escape.html", revision: 1, startedAt: 1 }),
          step("d", "running", { ref: "artifacts/a/a.txt", revision: 1, startedAt: 1 }),
          step("e", "running", { ref: "artifacts/a/a.html", revision: 1.5, startedAt: 1 }),
          step("f", "running", "no")
        ]
      })
    ).toBeNull();
    expect(readDesignDraft(null)).toBeNull();
    expect(readDesignDraft({ steps: [] })).toBeNull();
  });

  it("falls back to an older running draft when the newest running step has none", () => {
    expect(
      readDesignDraft({
        steps: [
          step("a", "running", { ref: "artifacts/a/a.html", revision: 2, startedAt: 5 }),
          step("b", "running")
        ]
      })?.revision
    ).toBe(2);
  });
});

describe("draftReloadDelay", () => {
  it("loads at once the first time and then keeps the minimum gap", () => {
    expect(draftReloadDelay(null, 1000)).toBe(0);
    expect(draftReloadDelay(1000, 1200)).toBe(DESIGN_DRAFT_MIN_INTERVAL_MS - 200);
    expect(draftReloadDelay(1000, 1000 + DESIGN_DRAFT_MIN_INTERVAL_MS)).toBe(0);
    expect(draftReloadDelay(1000, 9000)).toBe(0);
  });
});

describe("code-session drafts", () => {
  it("reads a draft under .mokun/mockups and still refuses other hidden paths", () => {
    const read = (ref: string) =>
      readDesignDraft({ steps: [step("a", "running", { ref, revision: 1, startedAt: 1 })] })?.ref;
    expect(read(".mokun/mockups/home/index.html")).toBe(".mokun/mockups/home/index.html");
    expect(read(".mokun/mockups/.cache/x.html")).toBeUndefined();
    expect(read(".mokun/other/x.html")).toBeUndefined();
    expect(read(".mokun/mockups/")).toBeUndefined();
    expect(read(".git/x.html")).toBeUndefined();
  });

  it("matches a workspace-relative draft to the pinned absolute page by its path suffix", () => {
    const draft = ".mokun/mockups/home/index.html";
    expect(draftIsPage(draft, "@fs/Users/dev/app/.mokun/mockups/home/index.html")).toBe(true);
    // A worktree bound to the session: the same relative path under another root.
    expect(draftIsPage(draft, "@fs/tmp/wt/app/.mokun/mockups/home/index.html")).toBe(true);
    expect(draftIsPage(draft, "@fs/Users/dev/app/.mokun/mockups/home/other.html")).toBe(false);
    expect(draftIsPage(draft, "@fs/Users/dev/app/src/home/index.html")).toBe(false);
    // The suffix must start at a segment boundary.
    expect(draftIsPage(draft, "@fs/Users/dev/x.mokun/mockups/home/index.html")).toBe(false);
    // A chat page keeps the exact match; a chat draft never matches a working-folder page.
    expect(draftIsPage("artifacts/a/a.html", "artifacts/a/a.html")).toBe(true);
    expect(draftIsPage("artifacts/a/a.html", "@fs/Users/dev/artifacts/a/a.html")).toBe(false);
  });
});

describe("sub-agent drafts", () => {
  const draft = (ref: string, revision = 1) => ({ ref, revision, startedAt: 1 });
  const run = (status: string, steps: unknown[]) => ({
    id: `run-${status}`,
    order: 2,
    role: "system",
    subAgentRun: { agentId: "a", status, steps }
  });

  it("reads the visible drafts of running steps of running runs", () => {
    const messages = [
      { id: "u", order: 1, role: "user" },
      run("running", [
        step("w1", "running", draft("artifacts/dir/a.html", 3)),
        step("r1", "completed"),
        step("w2", "running", { ...draft("artifacts/dir/hidden.html"), visible: false })
      ])
    ];
    expect(readSubAgentDrafts(messages).map((entry) => [entry.ref, entry.revision])).toEqual([
      ["artifacts/dir/a.html", 3]
    ]);
  });

  it("ignores settled runs, steps that settled, and runs of an earlier turn", () => {
    const messages = [
      run("running", [step("w0", "running", draft("artifacts/old/old.html"))]),
      { id: "u", order: 3, role: "user" },
      run("completed", [step("w1", "running", draft("artifacts/dir/a.html"))]),
      run("running", [step("w2", "completed", draft("artifacts/dir/b.html"))])
    ];
    expect(readSubAgentDrafts(messages)).toEqual([]);
  });

  it("lists the parent's drafts first, then the children's, one entry per page", () => {
    const messages = [
      run("running", [
        step("w1", "running", draft("artifacts/dir/a.html")),
        step("w2", "running", draft("artifacts/dir/b.html"))
      ])
    ];
    const drafts = readDesignDrafts(
      { steps: [step("p", "running", draft("artifacts/dir/a.html", 9))] },
      messages
    );
    expect(drafts.map((entry) => [entry.ref, entry.revision])).toEqual([
      ["artifacts/dir/a.html", 9],
      ["artifacts/dir/b.html", 1]
    ]);
    expect(readDesignDrafts(null)).toEqual([]);
  });
});

describe("chooseDraft", () => {
  const drafts = [{ ref: "artifacts/a/a.html" }, { ref: "artifacts/b/b.html" }];

  it("follows the shown page's own draft, else the first", () => {
    expect(chooseDraft(drafts, "artifacts/b/b.html")).toBe(drafts[1]);
    expect(chooseDraft(drafts, "artifacts/c/c.html")).toBe(drafts[0]);
    expect(chooseDraft(drafts, null)).toBe(drafts[0]);
    expect(chooseDraft([], "artifacts/b/b.html")).toBeNull();
  });
});
