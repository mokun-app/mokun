import { describe, expect, it } from "vitest";

import { readDeckSlideNotes } from "../tools/artifact/design-deck-notes.js";
import { editDeckNotes } from "./design-deck-notes-edit.js";
import { applyDesignEdit } from "./design-edits.js";

const DECK = `<!doctype html><html><body>
<h1>Outside</h1><aside data-notes>Not a slide note</aside>
<div data-deck>
  <section data-slide><h1>Cover</h1></section>
  <section data-slide class="b"><h1>Numbers</h1>
    <aside data-notes><p>Old line</p></aside>
  </section>
  <section data-slide><h1>Split</h1>
    <aside data-notes>First</aside><p>Body</p><div data-notes>Second</div>
  </section>
</div>
</body></html>`;

function write(html: string, slide: number, notes: string): string {
  const result = editDeckNotes(html, { slide, notes });
  if (!result.ok) throw new Error(result.error);
  return result.html;
}

describe("editDeckNotes", () => {
  it("inserts a notes element as the slide's last child", () => {
    const html = write(DECK, 0, "Say hello\nThen the agenda");
    expect(html).toContain(
      "<h1>Cover</h1><aside data-notes><p>Say hello</p><p>Then the agenda</p></aside>\n</section>"
    );
    expect(readDeckSlideNotes(html)[0]!.notes).toBe("Say hello\nThen the agenda");
  });

  it("replaces the content of the existing notes element in place", () => {
    const html = write(DECK, 1, "New line");
    expect(html).toContain("<aside data-notes><p>New line</p></aside>");
    expect(html).not.toContain("Old line");
  });

  it("writes several notes elements into the first and removes the rest", () => {
    const html = write(DECK, 2, "One\nTwo");
    expect(html).toContain("<aside data-notes><p>One</p><p>Two</p></aside><p>Body</p>");
    expect(html).not.toContain("Second");
    expect(readDeckSlideNotes(html)[2]!.notes).toBe("One\nTwo");
  });

  it("clears the notes with empty text and leaves the rest untouched", () => {
    const html = write(DECK, 2, "  \n ");
    expect(html).toContain("<h1>Split</h1>\n    <p>Body</p>");
    expect(readDeckSlideNotes(html)[2]!.notes).toBe("");
    expect(html).toContain("Not a slide note");
    expect(write(DECK, 0, "")).toBe(DECK);
  });

  it("round-trips text with markup characters, scripts and emoji", () => {
    const text = 'a < b && c > d\n"quoted" it\'s\n日本語のノート 🎤\n  <script>x</script>  \n\nÄÖ';
    const html = write(DECK, 1, text);
    expect(readDeckSlideNotes(html)[1]!.notes).toBe(
      ["a < b && c > d", '"quoted" it\'s', "日本語のノート 🎤", "<script>x</script>", "ÄÖ"].join(
        "\n"
      )
    );
    expect(html).toContain("a &lt; b &amp;&amp; c &gt; d");
  });

  it("refuses an index outside the stage and a page without one", () => {
    expect(editDeckNotes(DECK, { slide: 3, notes: "x" })).toMatchObject({
      ok: false,
      code: "deck_slide_not_found"
    });
    expect(editDeckNotes(DECK, { slide: -1, notes: "x" })).toMatchObject({ ok: false });
    expect(editDeckNotes("<p>plain</p>", { slide: 0, notes: "x" })).toMatchObject({
      ok: false,
      code: "deck_not_found"
    });
  });

  it("is reachable through applyDesignEdit", () => {
    const result = applyDesignEdit(DECK, { kind: "notes", slide: 0, notes: "Hi" });
    expect(result.ok && readDeckSlideNotes(result.html)[0]!.notes).toBe("Hi");
  });

  it("keeps the slide hash when only the notes change", () => {
    const before = readDeckSlideNotes(DECK);
    const after = readDeckSlideNotes(write(DECK, 1, "Different"));
    expect(after.map((slide) => slide.hash)).toEqual(before.map((slide) => slide.hash));
  });
});
