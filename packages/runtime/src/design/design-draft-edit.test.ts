import { describe, expect, it } from "vitest";

import { applyStreamedEdits, streamedArguments, streamedEditsOf } from "./design-draft-edit.js";

const PAGE = [
  "<!doctype html><html><head><title>Atlas</title></head><body>",
  '<h1 class="title">Atlas Cafe</h1>',
  '<p class="lead">Beans from three farms.</p>',
  "<ul><li>Filter</li><li>Espresso</li></ul>",
  "<script>const roast = 'dark';</script>",
  "</body></html>"
].join("\n");

const anyPage = () => true;

/** Arguments cut where the stream stands: JSON text parsed leniently, like the holder does. */
function streamedAt(full: object, cutAfter: string, extra = 0): Record<string, unknown> {
  const text = JSON.stringify(full);
  return streamedArguments(text.slice(0, text.indexOf(cutAfter) + cutAfter.length + extra))!;
}

describe("streamedEditsOf", () => {
  const full = {
    path: "artifacts/atlas/atlas.html",
    replacements: [
      { old_string: "Atlas Cafe", new_string: "Atlas Roastery" },
      { old_string: "Filter", new_string: "Pour-over" }
    ]
  };

  it("closes a key once another key or edit follows it", () => {
    const early = streamedEditsOf(streamedAt(full, '"old_string":"Atlas Cafe'), anyPage);
    expect(early).toMatchObject([{ old: "Atlas Cafe", oldComplete: false, nextComplete: false }]);

    const afterOld = streamedEditsOf(streamedAt(full, '"new_string":"Atlas Ro'), anyPage);
    expect(afterOld).toMatchObject([{ oldComplete: true, next: "Atlas Ro", nextComplete: false }]);

    const second = streamedEditsOf(streamedAt(full, '{"old_string":"Fil'), anyPage);
    expect(second).toMatchObject([
      { old: "Atlas Cafe", oldComplete: true, nextComplete: true },
      { old: "Fil", oldComplete: false }
    ]);
  });

  it("reads the flat pair, a bare edit object and edits[] of workspace_replace", () => {
    expect(
      streamedEditsOf(
        { path: "a.html", old_string: "x", new_string: "y", replace_all: true },
        anyPage
      )
    ).toMatchObject([{ old: "x", next: "y", replaceAll: true, nextComplete: true }]);
    expect(
      streamedEditsOf({ path: "a.html", edits: { old_string: "x", new_string: "y" } }, anyPage)
    ).toHaveLength(1);
    expect(
      streamedEditsOf(
        { path: "a.html", edits: [{ old_string: "x", new_string: "y" }, { old_string: "p" }] },
        anyPage
      )
    ).toHaveLength(2);
  });

  it("keeps only the edits of the page, each by its own path or the call's", () => {
    const args = {
      path: "artifacts/a/a.html",
      edits: [
        { old_string: "one", new_string: "1" },
        { path: "artifacts/b/b.html", old_string: "two", new_string: "2" }
      ]
    };
    expect(streamedEditsOf(args, (raw) => raw.includes("/a/"))).toMatchObject([{ old: "one" }]);
    expect(streamedEditsOf(args, (raw) => raw.includes("/b/"))).toMatchObject([{ old: "two" }]);
    expect(streamedEditsOf({ edits: [{ old_string: "one" }] }, anyPage)).toEqual([]);
  });

  it("reads a patch transaction and unrelated arguments as no edits", () => {
    expect(streamedEditsOf({ patch: "*** Begin Patch\n*** End Patch" }, anyPage)).toEqual([]);
    expect(streamedEditsOf({ path: "a.html", content: "<p>x</p>" }, anyPage)).toEqual([]);
  });
});

describe("applyStreamedEdits", () => {
  const edit = (over: Partial<Parameters<typeof applyStreamedEdits>[1][number]>) => ({
    old: "Atlas Cafe",
    next: "",
    oldComplete: true,
    nextComplete: false,
    replaceAll: false,
    ...over
  });

  it("puts the streamed part of the replacement in place of a complete, unique old text", () => {
    const result = applyStreamedEdits(PAGE, [edit({ next: "Atlas Roas" })]);
    expect(result).toEqual({
      status: "applied",
      content: PAGE.replace("Atlas Cafe", "Atlas Roas")
    });
  });

  it("waits while old is unfinished or nothing of the replacement has streamed", () => {
    expect(applyStreamedEdits(PAGE, [edit({ oldComplete: false, next: "x" })])).toEqual({
      status: "pending"
    });
    expect(applyStreamedEdits(PAGE, [edit({ next: "" })])).toEqual({ status: "pending" });
    expect(applyStreamedEdits(PAGE, [edit({ next: "", nextComplete: true })])).toMatchObject({
      status: "applied"
    });
  });

  it("applies only an old text found exactly once, unless replace_all", () => {
    expect(applyStreamedEdits(PAGE, [edit({ old: "<li>", next: "<li class='x'>" })])).toEqual({
      status: "unmatched"
    });
    expect(applyStreamedEdits(PAGE, [edit({ old: "Nowhere", next: "x" })])).toEqual({
      status: "unmatched"
    });
    const all = applyStreamedEdits(PAGE, [
      edit({ old: "<li>", next: "<li class='x'>", replaceAll: true, nextComplete: true })
    ]);
    expect(all).toMatchObject({ status: "applied" });
    expect((all as { content: string }).content.match(/class='x'/g)).toHaveLength(2);
  });

  it("applies several edits in order, later ones seeing earlier results", () => {
    const result = applyStreamedEdits(PAGE, [
      edit({ old: "Atlas Cafe", next: "Atlas Roastery", nextComplete: true }),
      edit({ old: "Atlas Roastery", next: "Atlas Roastery Co", nextComplete: true }),
      edit({ old: "Filter", next: "Pour-ov" })
    ]);
    expect(result).toMatchObject({ status: "applied" });
    const { content } = result as { content: string };
    expect(content).toContain("Atlas Roastery Co");
    expect(content).toContain("<li>Pour-ov</li>");
  });

  it("withdraws when a later edit cannot apply, as the atomic call will fail", () => {
    expect(
      applyStreamedEdits(PAGE, [
        edit({ next: "Atlas Roastery", nextComplete: true }),
        edit({ old: "Not on the page", next: "x" })
      ])
    ).toEqual({ status: "unmatched" });
  });

  it("trims a half-written tag of the replacement and drops a half-written script", () => {
    const tag = applyStreamedEdits(PAGE, [
      edit({ old: '<p class="lead">Beans from three farms.</p>', next: '<p>Fresh</p><p class="le' })
    ]);
    const { content } = tag as { content: string };
    expect(content).toContain("<p>Fresh</p>\n<ul>");
    expect(content).not.toContain('class="le');

    const script = applyStreamedEdits(PAGE, [
      edit({ old: "<ul>", next: "<ul><script>let half = " })
    ]);
    expect((script as { content: string }).content).not.toContain("half");
  });

  it("holds back a replacement inside a script until it is complete", () => {
    const old = "const roast = 'dark';";
    expect(applyStreamedEdits(PAGE, [edit({ old, next: "const roast = 'li" })])).toEqual({
      status: "pending"
    });
    expect(
      applyStreamedEdits(PAGE, [edit({ old, next: "const roast = 'light';", nextComplete: true })])
    ).toMatchObject({ status: "applied" });
  });

  it("never mutates the base", () => {
    const base = String(PAGE);
    applyStreamedEdits(base, [edit({ next: "x" })]);
    expect(base).toBe(PAGE);
  });
});
