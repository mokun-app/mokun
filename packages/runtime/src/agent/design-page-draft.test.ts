import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { DESIGN_DRAFT_MIN_INTERVAL_MS } from "../design/design-edit-properties.js";
import {
  bindDesignDraft,
  childDraftCallId,
  designDraftOf,
  DesignPageDraft
} from "./design-page-draft.js";
import { DESIGN_DRAFT_MAX_CHARS } from "./design-draft-target.js";
import { draftTargetRef } from "./design-draft-target.js";
import {
  noteStarterCopy,
  resetStarterCopiesForTests
} from "../design/design-starter-copy-check.js";

const PAGE = [
  "<!doctype html><html><head><title>Cafe</title><style>body{margin:0}</style></head>",
  '<body><header><h1>Cafe Mond</h1></header><main><p class="lead">Coffee at dawn.</p>',
  "<section><h2>Menu</h2><ul><li>Espresso</li><li>Filter</li></ul></section></main>",
  "<script>document.title='Cafe';</script></body></html>"
].join("\n");

/** The first `chars` of a call's arguments, as the stream has delivered them. */
function streamed(path: string, content: string, chars: number, keyOrder = ["path", "content"]) {
  const full = JSON.stringify(
    Object.fromEntries(keyOrder.map((key) => [key, key === "path" ? path : content]))
  );
  return full.slice(0, chars);
}

function setup(now = { at: 1_000 }) {
  const root = makeTempDirSync("design-draft-");
  const draft = new DesignPageDraft({ chatRoot: root, now: () => now.at });
  return { root, draft, now };
}

describe("draftTargetRef", () => {
  const root = makeTempDirSync("design-draft-ref-");

  it("names an HTML page of the deliverable area, relative to the chat folder", () => {
    expect(draftTargetRef(root, "workspace_create", "artifacts/cafe/cafe.html")).toBe(
      "artifacts/cafe/cafe.html"
    );
    expect(draftTargetRef(root, "workspace_create", path.join(root, "artifacts/a/b.htm"))).toBe(
      "artifacts/a/b.htm"
    );
    expect(draftTargetRef(root, "workspace_create", "artifacts\\cafe\\cafe.html")).toBe(
      "artifacts/cafe/cafe.html"
    );
  });

  it("names an artifact entry the way the save will", () => {
    expect(draftTargetRef(root, "create_artifact", "artifacts/cafe")).toBe(
      "artifacts/cafe/cafe.html"
    );
    expect(draftTargetRef(root, "create_artifact", "artifacts/cafe/index.html")).toBe(
      "artifacts/cafe/index.html"
    );
    expect(draftTargetRef(root, "workspace_create", "artifacts/cafe/index.html")).toBe(
      "artifacts/cafe/index.html"
    );
    fs.mkdirSync(path.join(root, "artifacts/old"), { recursive: true });
    fs.writeFileSync(path.join(root, "artifacts/old/index.html"), "<p>kept</p>");
    expect(draftTargetRef(root, "update_artifact", "artifacts/old/index.html")).toBe(
      "artifacts/old/index.html"
    );
  });

  it("refuses everything that is not a page of artifacts/", () => {
    expect(draftTargetRef(root, "workspace_create", "src/app.html")).toBeNull();
    expect(draftTargetRef(root, "workspace_create", "artifacts/notes.md")).toBeNull();
    expect(draftTargetRef(root, "workspace_create", "artifacts/../secret.html")).toBeNull();
    expect(draftTargetRef(root, "workspace_create", "/etc/artifacts/x.html")).toBeNull();
    expect(draftTargetRef(root, "workspace_create", "")).toBeNull();
  });
});

describe("draftTargetRef on the code surface", () => {
  const root = makeTempDirSync("design-draft-code-ref-");
  const ref = (tool: string, raw: string) => draftTargetRef(root, tool, raw, "code");

  it("names a mockup page by its workspace-relative path", () => {
    expect(ref("workspace_create", ".mokun/mockups/home/index.html")).toBe(
      ".mokun/mockups/home/index.html"
    );
    expect(ref("workspace_append", path.join(root, ".mokun/mockups/home/b.htm"))).toBe(
      ".mokun/mockups/home/b.htm"
    );
    expect(ref("workspace_create", ".mokun/mockups/home/../a/x.html")).toBe(
      ".mokun/mockups/a/x.html"
    );
  });

  it("refuses everything outside .mokun/mockups/, dot segments and other writers", () => {
    expect(ref("workspace_create", "src/app.tsx")).toBeNull();
    expect(ref("workspace_create", "public/index.html")).toBeNull();
    expect(ref("workspace_create", "artifacts/a/a.html")).toBeNull();
    expect(ref("workspace_create", ".mokun/mockups/a.md")).toBeNull();
    expect(ref("workspace_create", ".mokun/mockups/index.html.bak")).toBeNull();
    expect(ref("workspace_create", ".mokun/mockups/.git/x.html")).toBeNull();
    expect(ref("workspace_create", ".mokun/Mockups/a/x.html")).toBeNull();
    expect(ref("workspace_create", ".mokun/mockups/../../x.html")).toBeNull();
    expect(ref("workspace_create", "/elsewhere/.mokun/mockups/a/x.html")).toBeNull();
    expect(ref("create_artifact", ".mokun/mockups/a/x.html")).toBeNull();
    expect(ref("patch_artifact", ".mokun/mockups/a/x.html")).toBeNull();
  });
});

describe("DesignPageDraft on the code surface", () => {
  const mockup = ".mokun/mockups/home/index.html";

  it("continues the mockup on disk, but not a link out of the mockups folder", () => {
    const root = makeTempDirSync("design-draft-code-append-");
    const outside = makeTempDirSync("design-draft-code-outside-");
    fs.mkdirSync(path.join(root, ".mokun/mockups/home"), { recursive: true });
    fs.writeFileSync(path.join(root, mockup), "<!doctype html><html><body><p>Kept</p>");
    fs.writeFileSync(path.join(outside, "secret.html"), "<p>Not for the page</p>");
    fs.symlinkSync(outside, path.join(root, ".mokun/mockups/link"));
    const draft = new DesignPageDraft({ chatRoot: root, surface: "code", now: () => 5_000 });
    const body = "<p>More</p><p>Even mor";
    draft.observe("c1", "workspace_append", streamed(mockup, body, 9999));
    expect(draft.html(mockup)).toContain("Kept");

    draft.observe(
      "c2",
      "workspace_append",
      streamed(".mokun/mockups/link/secret.html", body, 9999)
    );
    const stolen = draft.source(".mokun/mockups/link/secret.html");
    expect(stolen).not.toContain("Not for the page");
    expect(stolen).toContain("More");
  });

  it("names a file of the working directory by its ref, symlinks resolved", () => {
    const root = makeTempDirSync("design-draft-code-of-file-");
    fs.mkdirSync(path.join(root, ".mokun/mockups/home"), { recursive: true });
    const draft = new DesignPageDraft({ chatRoot: root, surface: "code" });
    expect(draft.refOfFile(path.join(root, mockup))).toBe(mockup);
    expect(draft.refOfFile(path.join(fs.realpathSync(root), mockup))).toBe(mockup);
    expect(draft.refOfFile(path.join(root, "..", "elsewhere", "x.html"))).toBeNull();
    expect(draft.refOfFile(root)).toBeNull();
  });
});

describe("DesignPageDraft", () => {
  const path_ = "artifacts/cafe/cafe.html";

  it("publishes nothing until the target page and its content have started", () => {
    const { draft } = setup();
    expect(draft.observe("c1", "workspace_create", '{"pa')).toBeUndefined();
    expect(draft.observe("c1", "workspace_create", `{"path":"${path_}","con`)).toBeUndefined();
    expect(draft.source(path_)).toBeNull();
  });

  it("publishes an invisible draft from the first content on, with the streamed length", () => {
    const { draft, now } = setup();
    const head = PAGE.slice(0, PAGE.indexOf("<body>"));
    const first = draft.observe("c1", "workspace_create", streamed(path_, head, 400));
    expect(first).toEqual({
      ref: path_,
      revision: 0,
      startedAt: now.at,
      visible: false,
      chars: head.length
    });
    expect(draft.html(path_)).toBeNull();
    expect(draft.source(path_)).toBe(head);

    const withScript = `${head}<body><canvas></canvas><script>const scene = new THREE.Scene();`;
    now.at += DESIGN_DRAFT_MIN_INTERVAL_MS;
    const grown = draft.observe("c1", "workspace_create", streamed(path_, withScript, 9999));
    expect(grown).not.toBe(first);
    expect(grown).toMatchObject({ visible: true, chars: withScript.length });
    expect(draft.source(path_)).toBe(withScript);
  });

  it("keeps the revision while only a script body grows, and the object while nothing changed", () => {
    const { draft, now } = setup();
    const opening = `${PAGE.slice(0, PAGE.indexOf("<body>"))}<body><h1>Car</h1><script>let a = 1;`;
    const first = draft.observe("c1", "workspace_create", streamed(path_, opening, 9999))!;
    expect(first.visible).toBe(true);
    now.at += DESIGN_DRAFT_MIN_INTERVAL_MS;
    const grown = draft.observe(
      "c1",
      "workspace_create",
      streamed(path_, `${opening} let b = 2;`, 9999)
    )!;
    expect(grown.revision).toBe(first.revision);
    expect(grown.chars).toBeGreaterThan(first.chars);
    expect(grown).not.toBe(first);
    now.at += DESIGN_DRAFT_MIN_INTERVAL_MS;
    expect(
      draft.observe("c1", "workspace_create", streamed(path_, `${opening} let b = 2;`, 9999))
    ).toBe(grown);
  });

  it("counts the file an append continues in the streamed length and the source", () => {
    const root = makeTempDirSync("design-draft-source-");
    const draft = new DesignPageDraft({
      chatRoot: root,
      now: () => 1,
      readBase: () => "<body>base"
    });
    const step = draft.observe(
      "c1",
      "workspace_append",
      streamed("artifacts/deck/deck.html", "<p>more", 9999)
    );
    expect(step?.chars).toBe("<body>base<p>more".length);
    expect(draft.source("artifacts/deck/deck.html")).toBe("<body>base<p>more");
  });

  it("publishes a renderable draft with a revision, repaired from partial arguments", () => {
    const { draft, now } = setup();
    const cut = PAGE.indexOf('<p class="lead">');
    const step = draft.observe("c1", "workspace_create", streamed(path_, PAGE.slice(0, cut), 9999));
    expect(step).toMatchObject({ ref: path_, revision: 1, startedAt: now.at, visible: true });
    expect(draft.html(path_)).toContain("<h1>Cafe Mond</h1>");

    // Cut mid-escape and mid-tag in the arguments: still a document.
    const args = streamed(path_, PAGE, 9999);
    now.at += DESIGN_DRAFT_MIN_INTERVAL_MS;
    const midTag = args.indexOf('class=\\"lead') + 8;
    const next = draft.observe("c1", "workspace_create", args.slice(0, midTag));
    expect(next?.revision).toBe(1);
    now.at += DESIGN_DRAFT_MIN_INTERVAL_MS;
    const later = draft.observe(
      "c1",
      "workspace_create",
      args.slice(0, args.indexOf("<li>Filter"))
    );
    expect(later).toMatchObject({ ref: path_, revision: 2, startedAt: step!.startedAt });
    expect(draft.html(path_)).toContain("Espresso");
    expect(draft.html(path_)).not.toContain("Filter");
  });

  it("reports the first renderable draft once, with the write mode and whether the page stood", () => {
    const now = { at: 1_000 };
    const root = makeTempDirSync("design-draft-first-");
    const seen: unknown[] = [];
    const draft = new DesignPageDraft({
      chatRoot: root,
      now: () => now.at,
      onFirstVisible: (first) => seen.push(first)
    });
    const cut = PAGE.indexOf('<p class="lead">');
    // A head with nothing to show is not a first draft.
    draft.observe("c1", "workspace_create", streamed(path_, "<!doctype html><html><head>", 9999));
    expect(seen).toEqual([]);
    now.at += DESIGN_DRAFT_MIN_INTERVAL_MS;
    draft.observe("c1", "workspace_create", streamed(path_, PAGE.slice(0, cut), 9999));
    expect(seen).toEqual([{ at: now.at, mode: "replace", pageExisted: false }]);

    now.at += DESIGN_DRAFT_MIN_INTERVAL_MS;
    draft.observe("c1", "workspace_create", streamed(path_, PAGE, 9999));
    fs.mkdirSync(path.dirname(path.join(root, path_)), { recursive: true });
    fs.writeFileSync(path.join(root, path_), PAGE);
    draft.observe("c2", "workspace_create", streamed(path_, PAGE, 9999));
    expect(seen).toHaveLength(1);
  });

  it("names a refine of a page that stood on disk", () => {
    const root = makeTempDirSync("design-draft-first-existing-");
    fs.mkdirSync(path.dirname(path.join(root, path_)), { recursive: true });
    fs.writeFileSync(path.join(root, path_), PAGE);
    const seen: unknown[] = [];
    const draft = new DesignPageDraft({
      chatRoot: root,
      now: () => 2_000,
      onFirstVisible: (first) => seen.push(first)
    });
    draft.observe("c1", "workspace_create", streamed(path_, PAGE, 9999));
    expect(seen).toEqual([{ at: 2_000, mode: "replace", pageExisted: true }]);
  });

  it("counts an untouched starter copy as no page, so the first write is a new page", () => {
    const root = makeTempDirSync("design-draft-first-starter-");
    const abs = path.join(root, path_);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, "<title>Placeholder</title><p>starter</p>");
    noteStarterCopy(abs, createHash("sha256").update(fs.readFileSync(abs)).digest("hex"));
    const seen: unknown[] = [];
    const draft = new DesignPageDraft({
      chatRoot: root,
      now: () => 3_000,
      onFirstVisible: (first) => seen.push(first)
    });
    draft.observe("c1", "workspace_create", streamed(path_, PAGE, 9999));
    expect(seen).toEqual([{ at: 3_000, mode: "replace", pageExisted: false }]);
    resetStarterCopiesForTests();
  });

  it("survives a cut at any byte of the arguments, escapes included", () => {
    const page = `${PAGE}\n<p>Caf\u00e9 \\ "quoted" \u{1f600}</p>`;
    const args = streamed(path_, page, Number.MAX_SAFE_INTEGER);
    for (let cut = 1; cut <= args.length; cut += 3) {
      const draft = new DesignPageDraft({ chatRoot: makeTempDirSync("design-draft-cut-") });
      const slice = args.slice(0, cut);
      expect(() => draft.observe("c1", "workspace_create", slice)).not.toThrow();
      const html = draft.html(path_);
      if (html !== null) {
        expect(html).not.toMatch(/\\u[0-9a-f]{0,3}$/i);
        expect(page.startsWith(html.replace(/<\/(?:style|title)>$/, ""))).toBe(true);
      }
    }
  });

  it("reads the arguments in either key order", () => {
    const { draft } = setup();
    const args = streamed(path_, PAGE, 9999, ["content", "path"]);
    expect(draft.observe("c1", "workspace_create", args.slice(0, args.indexOf("Filter")))).toBe(
      undefined
    );
    expect(draft.observe("c2", "workspace_create", args)?.ref).toBe(path_);
  });

  it("never carries a half-written script into the draft", () => {
    const { draft } = setup();
    const args = streamed(path_, PAGE, 9999);
    draft.observe("c1", "workspace_create", args.slice(0, args.indexOf("document.title")));
    expect(draft.html(path_)).toContain("<h2>Menu</h2>");
    expect(draft.html(path_)).not.toContain("<script");
  });

  it("rebuilds at most once per interval", () => {
    const { draft, now } = setup();
    const args = streamed(path_, PAGE, 9999);
    const first = draft.observe("c1", "workspace_create", args.slice(0, args.indexOf("Coffee")));
    now.at += DESIGN_DRAFT_MIN_INTERVAL_MS - 1;
    const again = draft.observe(
      "c1",
      "workspace_create",
      args.slice(0, args.indexOf("<li>Filter"))
    );
    expect(again).toBe(first);
    expect(draft.html(path_)).not.toContain("Espresso");
    now.at += 1;
    expect(
      draft.observe("c1", "workspace_create", args.slice(0, args.indexOf("<li>Filter")))
    ).toMatchObject({
      revision: 2
    });
  });

  it("ignores writes that are no page of the deliverable area, and other tools", () => {
    const { draft } = setup();
    expect(
      draft.observe("a", "workspace_create", streamed("src/app.html", PAGE, 9999))
    ).toBeUndefined();
    expect(
      draft.observe("b", "workspace_create", streamed("artifacts/a.md", PAGE, 9999))
    ).toBeUndefined();
    expect(draft.observe("c", "workspace_read", streamed(path_, PAGE, 9999))).toBeUndefined();
    expect(draft.html(path_)).toBeNull();
  });

  it("continues the file on disk when a chunk is appended", () => {
    const root = makeTempDirSync("design-draft-append-");
    fs.mkdirSync(path.join(root, "artifacts/deck"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "artifacts/deck/deck.html"),
      "<!doctype html><html><body><section>Slide one</section>"
    );
    const draft = new DesignPageDraft({ chatRoot: root, now: () => 5_000 });
    const step = draft.observe(
      "c1",
      "workspace_append",
      streamed("artifacts/deck/deck.html", "<section>Slide two</section><section>Sli", 9999)
    );
    expect(step?.ref).toBe("artifacts/deck/deck.html");
    const html = draft.html("artifacts/deck/deck.html")!;
    expect(html).toContain("Slide one");
    expect(html).toContain("Slide two");
  });

  it("stops following a draft past the size cap and keeps the last state", () => {
    const { draft, now } = setup();
    const small = draft.observe("c1", "workspace_create", streamed(path_, PAGE, 9999));
    now.at += DESIGN_DRAFT_MIN_INTERVAL_MS;
    const huge = `<body><p>${"x".repeat(DESIGN_DRAFT_MAX_CHARS)}</p>`;
    expect(draft.observe("c1", "workspace_create", streamed(path_, huge, huge.length * 2))).toBe(
      small
    );
    expect(draft.html(path_)).toContain("Cafe Mond");
  });

  it("drops a draft when its write completes or its step no longer carries it", () => {
    const { draft } = setup();
    draft.observe("c1", "workspace_create", streamed(path_, PAGE, 9999));
    draft.observe("c2", "workspace_create", streamed("artifacts/two/two.html", PAGE, 9999));
    draft.retain(new Set(["c2"]));
    expect(draft.html(path_)).toBeNull();
    expect(draft.source(path_)).toBeNull();
    expect(draft.html("artifacts/two/two.html")).not.toBeNull();
    draft.end("c2");
    expect(draft.html("artifacts/two/two.html")).toBeNull();
    draft.observe("c3", "workspace_create", streamed(path_, PAGE, 9999));
    draft.clear();
    expect(draft.html(path_)).toBeNull();
  });

  it("follows a write whose paths resolve against another root, the ref staying relative to it", () => {
    const { draft, root } = setup();
    const worktree = makeTempDirSync("design-draft-worktree-");
    const ref = "artifacts/two/two.html";
    // Absolute inside the worktree: outside the holder's own root, so only the root makes it a page.
    const absolute = path.join(worktree, ref);
    expect(
      draft.observe("own", "workspace_create", streamed(absolute, PAGE, 9999))
    ).toBeUndefined();
    const step = draft.observe(
      childDraftCallId("agent-1", "c1"),
      "workspace_create",
      streamed(absolute, PAGE, 9999),
      worktree
    );
    expect(step).toMatchObject({ ref, visible: true });
    expect(draft.html(ref)).toContain("Cafe Mond");
    expect(path.relative(root, absolute).startsWith("..")).toBe(true);

    // An edit reads the page from that root, not from the holder's.
    const edited = "artifacts/three/three.html";
    fs.mkdirSync(path.join(worktree, "artifacts/three"), { recursive: true });
    fs.writeFileSync(path.join(worktree, edited), "<body><p>old copy</p><p>stay</p></body>");
    const edit = JSON.stringify({ path: edited, old_string: "old copy", new_string: "new copy" });
    draft.observe(childDraftCallId("agent-2", "c1"), "workspace_replace", edit, worktree);
    expect(draft.source(edited)).toContain("new copy");
    expect(childDraftCallId("agent-1", "c1")).not.toBe(childDraftCallId("agent-2", "c1"));
  });

  it("keeps a write that has not published yet while the rail is reconciled", () => {
    const { draft, now } = setup();
    draft.observe("c1", "workspace_create", `{"path":"${path_}","con`);
    draft.retain(new Set());
    now.at += DESIGN_DRAFT_MIN_INTERVAL_MS;
    expect(draft.observe("c1", "workspace_create", streamed(path_, PAGE, 9999))).toMatchObject({
      revision: 1
    });
  });

  it("is found through the store that owns it", () => {
    const { draft } = setup();
    const store = {};
    expect(designDraftOf(store)).toBeNull();
    bindDesignDraft(store, draft);
    expect(designDraftOf(store)).toBe(draft);
    bindDesignDraft(store, null);
    expect(designDraftOf(store)).toBeNull();
  });
});
