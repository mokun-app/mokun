import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  artifactCommentsPath,
  parseArtifactCommentOps,
  parseArtifactCommentPinIds,
  readArtifactComments,
  updateArtifactComments
} from "./artifact-comments.js";
import { artifactCommentsSend } from "./artifact-comments-send.js";

const anchor = {
  selector: "main > button.cta",
  label: "Button · “Weiter”",
  rect: { x: 10, y: 600, width: 300, height: 48 },
  viewport: { width: 390, height: 844 }
};

function page(): string {
  const dir = makeTempDirSync("mokun-pins-");
  const abs = path.join(dir, "artifacts", "onboarding", "a-calm.html");
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, "<html></html>");
  return abs;
}

describe("artifact comment pins", () => {
  it("shows one pin per id when the stored file repeats an id, keeping the first", () => {
    const abs = page();
    const stored = (id: string, text: string) => ({ id, text, anchor });
    mkdirSync(path.dirname(artifactCommentsPath(abs)), { recursive: true });
    writeFileSync(
      artifactCommentsPath(abs),
      JSON.stringify({
        revision: 3,
        comments: [stored("c1", "first"), stored("c2", "other"), stored("c1", "repeated")]
      })
    );
    expect(readArtifactComments(abs).comments.map((c) => [c.id, c.text])).toEqual([
      ["c1", "first"],
      ["c2", "other"]
    ]);
  });

  it("sets a corrupt comments file aside instead of overwriting it on the next edit", () => {
    const abs = page();
    const file = artifactCommentsPath(abs);
    mkdirSync(path.dirname(file), { recursive: true });
    const damaged = '{"revision": 4, "comments": [{"id": "c1", "text": "keep me"';
    writeFileSync(file, damaged);

    expect(readArtifactComments(abs)).toEqual({ revision: 0, comments: [] });
    const added = updateArtifactComments(abs, 0, [{ op: "add", anchor, text: "fresh pin" }]);

    expect(added).toMatchObject({ ok: true });
    expect(readFileSync(`${file}.corrupt`, "utf8")).toBe(damaged);
    expect(readArtifactComments(abs).comments.map((c) => c.text)).toEqual(["fresh pin"]);
  });

  it("refuses adds with a code and the data its phrase names", () => {
    const abs = page();
    expect(updateArtifactComments(abs, 0, [{ op: "add", anchor: { selector: "" } }])).toMatchObject(
      { ok: false, code: "comment_no_anchor" }
    );
    const many = Array.from({ length: 400 }, () => ({ op: "add" as const, anchor, text: "x" }));
    expect(updateArtifactComments(abs, 0, many)).toMatchObject({
      ok: false,
      code: "comments_full",
      args: { count: expect.any(Number) }
    });
  });

  it("adds, edits and sends pins with revision checks", () => {
    const abs = page();
    expect(readArtifactComments(abs)).toEqual({ revision: 0, comments: [] });

    // An add without an element is refused with its reason, never dropped silently.
    expect(updateArtifactComments(abs, 0, [{ op: "add", anchor: { selector: "" } }])).toMatchObject(
      {
        ok: false,
        conflict: false,
        error: "The comment has no element to pin to."
      }
    );
    const added = updateArtifactComments(abs, 0, [
      { op: "add", anchor, text: "bigger and rounder" }
    ]);
    if (!added.ok) throw new Error("conflict");
    expect(added.file.revision).toBe(1);
    expect(added.file.comments).toHaveLength(1);
    const id = added.file.comments[0]!.id;
    expect(artifactCommentsPath(abs)).toContain(
      path.join(".mokun", "specs", "a-calm.html.comments.json")
    );

    const stale = updateArtifactComments(abs, 0, [{ op: "remove", id }]);
    expect(stale).toMatchObject({ ok: false, conflict: true, file: { revision: 1 } });

    const target = { ref: "artifacts/onboarding/a-calm.html", abs };
    const message = artifactCommentsSend(target, added.file);
    expect(message?.ids).toEqual([id]);
    expect(message?.text).toBe("bigger and rounder");
    expect(message?.pins[0]).toMatchObject({
      label: anchor.label,
      selector: "main > button.cta",
      detached: false
    });
    expect(message?.pins[0]?.markdown).toContain("- CSS selector: `main > button.cta`");
    expect(message?.pins[0]?.markdown).toContain("`artifacts/onboarding/a-calm.html`");

    const sent = updateArtifactComments(abs, 1, [{ op: "mark_sent", ids: [id] }]);
    if (!sent.ok) throw new Error("conflict");
    expect(sent.file.comments[0]!.sentAt).toBeDefined();
    expect(artifactCommentsSend({ ref: "x.html", abs }, sent.file)).toBeNull();

    const resolved = updateArtifactComments(abs, 2, [
      { op: "update", id, resolved: true, excluded: false }
    ]);
    if (!resolved.ok) throw new Error("conflict");
    expect(resolved.file.comments[0]).toMatchObject({ resolved: true });
    expect(resolved.file.comments[0]).not.toHaveProperty("excluded");
    expect(readArtifactComments(abs).revision).toBe(3);
  });

  it("applies every open pin of the page as one message, each with its element and note", () => {
    const abs = page();
    const added = updateArtifactComments(abs, 0, [
      { op: "add", anchor, text: "bigger" },
      { op: "add", anchor: { ...anchor, selector: "h1", label: "h1 · Title" }, text: "shorter" },
      { op: "add", anchor: { ...anchor, selector: "footer" }, text: "more air" }
    ]);
    if (!added.ok) throw new Error("refused");
    const message = artifactCommentsSend({ ref: "artifacts/p.html", abs }, added.file);
    expect(message?.ids).toEqual(added.file.comments.map((comment) => comment.id));
    const lines = message!.text.split("\n");
    expect(lines).toEqual([
      `${anchor.label}: bigger`,
      "h1 · Title: shorter",
      `${anchor.label}: more air`
    ]);
    expect(message!.pins[1]!.markdown).toContain("- CSS selector: `h1`");
  });

  it("shows the element's markup from the page file and names only the surface's edit tools", () => {
    const abs = page();
    const added = updateArtifactComments(abs, 0, [{ op: "add", anchor, text: "bigger" }]);
    if (!added.ok) throw new Error("refused");
    const pageHtml = '<html><body><main><button class="cta">Start</button></main></body></html>';
    const target = { ref: "artifacts/onboarding/a-calm.html", abs };
    const chat = artifactCommentsSend(target, added.file, undefined, {
      surface: "design-preview",
      pageHtml
    })!;
    expect(chat.pins[0]).toMatchObject({ scoped: true });
    expect(chat.pins[0]!.markdown).toContain(
      'HTML in the page file:\n```html\n<button class="cta">Start</button>\n```'
    );
    expect(chat.pins[0]!.markdown).toContain("`artifact` (action=patch)");
    const code = artifactCommentsSend(target, added.file, undefined, {
      surface: "code-viewer",
      pageHtml
    })!;
    expect(code.pins[0]!.markdown).toContain("`workspace_replace`");
    expect(code.pins[0]!.markdown).not.toContain("`artifact`");
  });

  it("sends only the pins a per-pin Send names", () => {
    const abs = page();
    const added = updateArtifactComments(abs, 0, [
      { op: "add", anchor, text: "bigger" },
      { op: "add", anchor: { ...anchor, selector: "h1" }, text: "shorter" },
      { op: "add", anchor: { ...anchor, selector: "footer" }, text: "" }
    ]);
    if (!added.ok) throw new Error("refused");
    const [first, second, empty] = added.file.comments.map((comment) => comment.id);
    const excluded = updateArtifactComments(abs, 1, [
      { op: "update", id: second!, excluded: true }
    ]);
    if (!excluded.ok) throw new Error("conflict");

    const p = { ref: "p.html", abs };
    // Absent = every open pin, as before: the excluded one stays out.
    expect(artifactCommentsSend(p, excluded.file)?.ids).toEqual([first]);
    // Named = only those, even one left out of the bulk Send; a pin without text never goes.
    const one = artifactCommentsSend(p, excluded.file, [second!, empty!]);
    expect(one?.ids).toEqual([second]);
    expect(one?.text).toBe("shorter");
    expect(one?.text).not.toContain("bigger");
    expect(artifactCommentsSend(p, excluded.file, [])).toBeNull();
    expect(artifactCommentsSend(p, excluded.file, ["cm-gone"])).toBeNull();

    expect(parseArtifactCommentPinIds(undefined)).toBeUndefined();
    expect(parseArtifactCommentPinIds("cm-1")).toBeUndefined();
    expect(parseArtifactCommentPinIds(["cm-1", 2, ""])).toEqual(["cm-1"]);
  });

  it("refuses adds past the pin limit with a reason", () => {
    const abs = page();
    const many = Array.from({ length: 200 }, () => ({ op: "add" as const, anchor, text: "x" }));
    const filled = updateArtifactComments(abs, 0, many);
    if (!filled.ok) throw new Error("refused");
    const over = updateArtifactComments(abs, 1, [{ op: "add", anchor, text: "one more" }]);
    expect(over).toMatchObject({ ok: false, conflict: false, file: { revision: 1 } });
    expect(!over.ok && !over.conflict && over.error).toContain("200 comments");
    expect(readArtifactComments(abs).comments).toHaveLength(200);
  });

  it("drops malformed ops", () => {
    expect(
      parseArtifactCommentOps([
        { op: "add", anchor, text: "x" },
        { op: "update" },
        { op: "remove", id: "cm-1" },
        { op: "mark_sent", ids: ["a", 3] },
        { op: "drop_table" },
        "nope"
      ])
    ).toEqual([
      { op: "add", anchor, text: "x" },
      { op: "remove", id: "cm-1" },
      { op: "mark_sent", ids: ["a"] }
    ]);
  });
});
