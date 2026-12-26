import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { DESIGN_DRAFT_MIN_INTERVAL_MS } from "./design-edit-properties.js";
import { DesignPageDraft } from "../agent/design-page-draft.js";
import { DESIGN_DRAFT_MAX_CHARS } from "../agent/design-draft-target.js";

const PAGE = [
  "<!doctype html><html><head><title>Harbor</title><style>body{margin:0}</style></head>",
  '<body><header><h1 class="brand">Harbor Books</h1></header>',
  '<main><p class="lead">Used books by the sea.</p>',
  "<ul><li>Poetry</li><li>Travel</li></ul></main>",
  "<script>window.shelf = 'poetry';</script></body></html>"
].join("\n");

const CHAT_PAGE = "artifacts/harbor/harbor.html";
const MOCKUP = ".mokun/mockups/harbor/index.html";

function setup(page: string, ref: string, surface: "chat" | "code" = "chat") {
  const root = makeTempDirSync("design-draft-edit-");
  fs.mkdirSync(path.dirname(path.join(root, ref)), { recursive: true });
  fs.writeFileSync(path.join(root, ref), page);
  const now = { at: 1_000 };
  const draft = new DesignPageDraft({ chatRoot: root, surface, now: () => now.at });
  const tick = () => (now.at += DESIGN_DRAFT_MIN_INTERVAL_MS);
  return { root, draft, tick };
}

/** The call's arguments up to just after `marker` (+ `extra` characters), as the stream stands there. */
function until(args: object, marker: string, extra = 0): string {
  const text = JSON.stringify(args);
  return text.slice(0, text.indexOf(marker) + marker.length + extra);
}

describe("DesignPageDraft with a streaming narrow edit", () => {
  const replace = {
    path: CHAT_PAGE,
    old_string: '<p class="lead">Used books by the sea.</p>',
    new_string: '<p class="lead">Rare books, first editions and maps.</p>'
  };

  it("shows a workspace_replace in place as its new text streams, the page ref unchanged", () => {
    const { draft, tick } = setup(PAGE, CHAT_PAGE);
    expect(
      draft.observe("c1", "workspace_replace", until(replace, "Used books by the sea.<"))
    ).toBe(undefined);
    expect(draft.html(CHAT_PAGE)).toBeNull();

    tick();
    const first = draft.observe("c1", "workspace_replace", until(replace, "Rare books, first"))!;
    expect(first).toMatchObject({ ref: CHAT_PAGE, visible: true, startedAt: 1_700 });
    expect(draft.html(CHAT_PAGE)).toContain('<p class="lead">Rare books, first\n<ul>');
    expect(draft.html(CHAT_PAGE)).toContain("Harbor Books");
    expect(draft.html(CHAT_PAGE)).not.toContain("Used books by the sea.");

    tick();
    const later = draft.observe("c1", "workspace_replace", JSON.stringify(replace))!;
    expect(later.revision).toBeGreaterThan(first.revision);
    expect(draft.html(CHAT_PAGE)).toContain("Rare books, first editions and maps.");
    expect(draft.source(CHAT_PAGE)).toContain("<li>Travel</li>");
  });

  it("repairs a half-written tag of the replacement so the page still renders", () => {
    const { draft } = setup(PAGE, CHAT_PAGE);
    const tagged = { ...replace, new_string: '<p>Rare books</p><p class="le' };
    draft.observe("c1", "workspace_replace", until(tagged, 'books</p><p class=\\"le'));
    const html = draft.html(CHAT_PAGE)!;
    expect(html).toContain("<p>Rare books</p>\n<ul>");
    expect(html).not.toContain('class="le');
  });

  it("applies the replacements of a patch_artifact in order", () => {
    const { draft, tick } = setup(PAGE, CHAT_PAGE);
    const patch = {
      path: CHAT_PAGE,
      replacements: [
        { old_string: "Harbor Books", new_string: "Harbor Books & Maps" },
        { old_string: "<li>Travel</li>", new_string: "<li>Atlases</li>" }
      ]
    };
    draft.observe("c1", "patch_artifact", until(patch, "Harbor Books & Maps"));
    expect(draft.html(CHAT_PAGE)).toContain("Harbor Books & Maps");
    expect(draft.html(CHAT_PAGE)).toContain("<li>Travel</li>");
    tick();
    draft.observe("c1", "patch_artifact", until(patch, "<li>Atl"));
    expect(draft.html(CHAT_PAGE)).toContain("Harbor Books & Maps</h1>");
    expect(draft.html(CHAT_PAGE)).toContain("<li>Poetry</li><li>Atl</ul>");
    expect(draft.html(CHAT_PAGE)).not.toContain("Travel");
  });

  it("reads edits[] with the file of the call or of each edit", () => {
    const { draft } = setup(PAGE, CHAT_PAGE);
    const edits = {
      edits: [
        { path: CHAT_PAGE, old_string: "Poetry", new_string: "Verse" },
        { path: "src/other.ts", old_string: "Poetry", new_string: "Prose" }
      ]
    };
    draft.observe("c1", "workspace_replace", JSON.stringify(edits));
    expect(draft.html(CHAT_PAGE)).toContain("<li>Verse</li>");
    expect(draft.html(CHAT_PAGE)).not.toContain("Prose");
  });

  it("never writes the file", () => {
    const { root, draft } = setup(PAGE, CHAT_PAGE);
    draft.observe("c1", "workspace_replace", JSON.stringify(replace));
    expect(fs.readFileSync(path.join(root, CHAT_PAGE), "utf8")).toBe(PAGE);
  });

  it("shows nothing for an old text that is missing or ambiguous, and withdraws when a later edit misses", () => {
    const missing = setup(PAGE, CHAT_PAGE);
    missing.draft.observe(
      "c1",
      "workspace_replace",
      JSON.stringify({ ...replace, old_string: "Not on the page" })
    );
    expect(missing.draft.html(CHAT_PAGE)).toBeNull();

    const ambiguous = setup(PAGE, CHAT_PAGE);
    ambiguous.draft.observe(
      "c1",
      "workspace_replace",
      JSON.stringify({ path: CHAT_PAGE, old_string: "<li>", new_string: '<li class="x">' })
    );
    expect(ambiguous.draft.html(CHAT_PAGE)).toBeNull();

    const later = setup(PAGE, CHAT_PAGE);
    const patch = {
      path: CHAT_PAGE,
      replacements: [
        { old_string: "Harbor Books", new_string: "Harbor" },
        { old_string: "Gone", new_string: "x" }
      ]
    };
    const shown = later.draft.observe(
      "c1",
      "patch_artifact",
      until(patch, '"new_string":"Harbor', 1)
    )!;
    expect(shown.visible).toBe(true);
    later.tick();
    const withdrawn = later.draft.observe("c1", "patch_artifact", until(patch, "Gone", 12))!;
    expect(withdrawn).toMatchObject({ ref: CHAT_PAGE, visible: false });
    expect(later.draft.html(CHAT_PAGE)).toBeNull();
  });

  it("follows no edit of a non-page, a missing file, or a file past the size cap", () => {
    const code = setup("export const a = 1;", "src/app.ts");
    expect(
      code.draft.observe(
        "c1",
        "workspace_replace",
        JSON.stringify({ path: "src/app.ts", old_string: "1", new_string: "2" })
      )
    ).toBeUndefined();

    const missing = setup(PAGE, CHAT_PAGE);
    expect(
      missing.draft.observe(
        "c1",
        "workspace_replace",
        JSON.stringify({ ...replace, path: "artifacts/none/none.html" })
      )
    ).toBeUndefined();

    const huge = setup(`<body>${"x".repeat(DESIGN_DRAFT_MAX_CHARS)}<p>end</p>`, CHAT_PAGE);
    expect(
      huge.draft.observe(
        "c1",
        "workspace_replace",
        JSON.stringify({ path: CHAT_PAGE, old_string: "<p>end</p>", new_string: "<p>fin</p>" })
      )
    ).toBeUndefined();
  });

  it("keeps the last state when the edit grows the page past the cap", () => {
    const { draft, tick } = setup(PAGE, CHAT_PAGE);
    const small = draft.observe("c1", "workspace_replace", until(replace, "Rare books"))!;
    tick();
    const grown = { ...replace, new_string: "x".repeat(DESIGN_DRAFT_MAX_CHARS) };
    expect(draft.observe("c1", "workspace_replace", JSON.stringify(grown))).toBe(small);
    expect(draft.html(CHAT_PAGE)).toContain("Rare books");
  });

  it("drops the draft when the call completes", () => {
    const { draft } = setup(PAGE, CHAT_PAGE);
    draft.observe("c1", "workspace_replace", until(replace, "Rare books"));
    draft.end("c1");
    expect(draft.html(CHAT_PAGE)).toBeNull();
  });
});

describe("DesignPageDraft with a streaming narrow edit on the code surface", () => {
  it("follows workspace_replace of a mockup page only", () => {
    const { draft } = setup(PAGE, MOCKUP, "code");
    const edit = { path: MOCKUP, old_string: "Poetry", new_string: "Verse and prose" };
    expect(draft.observe("c1", "workspace_replace", until(edit, "Verse and"))?.ref).toBe(MOCKUP);
    expect(draft.html(MOCKUP)).toContain("<li>Verse and</li>");
  });

  it("ignores other files, artifact patches and a link out of the mockups folder", () => {
    const { root, draft } = setup(PAGE, MOCKUP, "code");
    fs.mkdirSync(path.join(root, "public"), { recursive: true });
    fs.writeFileSync(path.join(root, "public/index.html"), PAGE);
    const edit = { old_string: "Poetry", new_string: "Verse" };
    expect(
      draft.observe(
        "a",
        "workspace_replace",
        JSON.stringify({ path: "public/index.html", ...edit })
      )
    ).toBeUndefined();
    expect(
      draft.observe("b", "patch_artifact", JSON.stringify({ path: MOCKUP, replacements: [edit] }))
    ).toBeUndefined();

    const outside = makeTempDirSync("design-draft-edit-outside-");
    fs.writeFileSync(path.join(outside, "secret.html"), "<p>Poetry</p>");
    fs.symlinkSync(outside, path.join(root, ".mokun/mockups/link"));
    expect(
      draft.observe(
        "c",
        "workspace_replace",
        JSON.stringify({ path: ".mokun/mockups/link/secret.html", ...edit })
      )
    ).toBeUndefined();
  });
});
