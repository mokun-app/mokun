import { describe, expect, it } from "vitest";

import { editText } from "./design-text-edit.js";

const PAGE = `<html><body>
<h1 id="t">Hello &amp; welcome</h1>
<p>Same</p>
<section><p>Same</p></section>
<button>Same <b>bold</b></button>
</body></html>`;

describe("text edit", () => {
  it("replaces exactly the picked element's text and keeps its surrounding whitespace", () => {
    const result = editText(PAGE, { from: "Same", to: "Other", selector: "body > section > p" });
    expect(result).toMatchObject({ ok: true });
    if (result.ok) {
      expect(result.html).toContain("<section><p>Other</p></section>");
      expect(result.html).toContain("<p>Same</p>\n<section>");
    }
  });

  it("reads an entity-escaped source and writes escaped text", () => {
    const result = editText(PAGE, { from: "Hello & welcome", to: "A < B", selector: "#t" });
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(result.html).toContain('<h1 id="t">A &lt; B</h1>');
  });

  it("writes the text the user typed in the page: all of it deleted, and a line break the page would collapse", () => {
    const emptied = editText(PAGE, { from: "Same", to: "", selector: "body > section > p" });
    expect(emptied).toMatchObject({ ok: true });
    if (emptied.ok) expect(emptied.html).toContain("<section><p></p></section>");

    const typed = editText(PAGE, {
      from: "Hello & welcome",
      to: "  Hello\nworld  ",
      selector: "#t"
    });
    expect(typed).toMatchObject({ ok: true });
    if (typed.ok) expect(typed.html).toContain('<h1 id="t">Hello\nworld</h1>');
  });

  it("falls back to a unique text node when the selector does not place the text", () => {
    const result = editText(PAGE, { from: "Hello & welcome", to: "Hi", selector: "body > h9" });
    expect(result).toMatchObject({ ok: true });
  });

  it("refuses, instead of editing a look-alike, when the picked element's text changed", () => {
    const result = editText(PAGE, { from: "Other", to: "x", selector: "body > p" });
    expect(result).toMatchObject({ ok: false });
    expect(editText(PAGE, { from: "Same", to: "x", selector: "body > p" })).toMatchObject({
      ok: true
    });
    // A pick that no longer names an element falls back to the exactly-once rule.
    const gone = editText(PAGE, {
      from: "Same",
      to: "x",
      selector: "body > section > p:nth-of-type(2)"
    });
    expect(gone.ok).toBe(false);
  });

  it("refuses ambiguous text without a selector, and text split by markup", () => {
    expect(editText(PAGE, { from: "Same", to: "x" })).toEqual({
      ok: false,
      code: "edit_text_ambiguous",
      args: { count: 3 },
      error: "This text appears 3 times in the page — ask Mokun to change the one you mean."
    });
    expect(editText(PAGE, { from: "Same bold", to: "x", selector: "button" })).toMatchObject({
      ok: false
    });
    expect(editText(PAGE, { from: " ", to: "x" })).toMatchObject({ code: "edit_no_text" });
  });

  it("does not treat script content as page text", () => {
    const page = "<body><script>var s = 'Hello';</script><p>Hello</p></body>";
    const result = editText(page, { from: "Hello", to: "Hi" });
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(result.html).toContain("var s = 'Hello';");
  });

  describe("runs", () => {
    const LINE = `<html><body>
<h3 id="l"><strong>Identity:</strong> Explore interests &amp; talents</h3>
<p id="x">Plain <b>one</b> and <i>two <u>deep</u></i></p>
<p id="bad">Hi <div>block</div> there</p>
</body></html>`;

    it("replaces each own text node and leaves markup, attributes and whitespace alone", () => {
      const result = editText(LINE, {
        selector: "#l",
        runs: [{ from: "Explore interests & talents", to: "Find <talents>" }]
      });
      expect(result).toMatchObject({ ok: true });
      if (result.ok) {
        expect(result.html).toContain(
          '<h3 id="l"><strong>Identity:</strong> Find &lt;talents&gt;</h3>'
        );
      }
    });

    it("edits several runs of one line", () => {
      const result = editText(LINE, {
        selector: "#x",
        runs: [
          { from: "Plain", to: "Simple" },
          { from: "and", to: "or" }
        ]
      });
      expect(result).toMatchObject({ ok: true });
      if (result.ok) {
        expect(result.html).toContain('<p id="x">Simple <b>one</b> or <i>two <u>deep</u></i></p>');
      }
    });

    it("refuses a changed run count, block children and text that moved on", () => {
      expect(editText(LINE, { selector: "#x", runs: [{ from: "Plain", to: "A" }] })).toMatchObject({
        ok: false,
        code: "edit_text_split"
      });
      expect(
        editText(LINE, {
          selector: "#bad",
          runs: [
            { from: "Hi", to: "A" },
            { from: "there", to: "B" }
          ]
        })
      ).toMatchObject({ ok: false, code: "edit_text_split" });
      expect(
        editText(LINE, { selector: "#l", runs: [{ from: "Something else", to: "A" }] })
      ).toMatchObject({ ok: false, code: "edit_text_changed" });
    });
  });
});
