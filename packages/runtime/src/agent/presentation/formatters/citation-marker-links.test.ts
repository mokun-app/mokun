import { describe, expect, it } from "vitest";

import { linkCitationMarkers } from "./citation-marker-links.js";

const A = "https://www.kites.example/guide/";
const B = "https://tides.example/report";
const sources = [{ url: A, title: "Kite guide" }, { url: B }];
const one = `[1](<${A}>)`;
const two = `[2](<${B}>)`;

const link = (text: string) => linkCitationMarkers(text, sources);

describe("linkCitationMarkers", () => {
  it("links [n] and, without labels, [Sn]", () => {
    expect(link("Lift [1]. Tide [S2].[1][2]")).toBe(`Lift ${one}. Tide ${two}.${one}${two}`);
  });

  it("reads [Sn] as a label once a source carries one", () => {
    const labeled = [{ url: A }, { url: B, label: "S1" }];
    expect(linkCitationMarkers("Tide [S1], other [S2].", labeled)).toBe(`Tide ${two}, other [S2].`);
  });

  it("keeps unknown numbers and glued brackets as written", () => {
    const text = "See [3], [0], x[1], a_[1], [[2]] and [S9].";
    expect(link(text)).toBe(text);
  });

  it("links a marker that follows a word of an unspaced script", () => {
    expect(link("凧は上がる[1]。")).toBe(`凧は上がる${one}。`);
  });

  it("never touches code", () => {
    const text = [
      "`a [1]` and ``b ` [2] ``",
      "~~~",
      `curl ${B} [1]`,
      "~~~",
      "````",
      "```",
      "[2]",
      "```",
      "````",
      "   - ```",
      "```"
    ].join("\n");
    expect(link(text)).toBe(text);
    expect(link(`${text}\nEnd [1]`)).toBe(`${text}\nEnd ${one}`);
    expect(link("```\n[1]\n```\nEnd [1]")).toBe(`\`\`\`\n[1]\n\`\`\`\nEnd ${one}`);
  });

  it("turns bare source addresses into their number", () => {
    expect(link(`Read ${B}/ now (${A}) or (see ${B}).`)).toBe(
      `Read ${two} now ${one} or (see ${two}).`
    );
    expect(link(`Klug (${A}).`)).toBe(`Klug ${one}.`);
    expect(link(`At${A}`)).toBe(`At${one}`);
  });

  it("leaves links, autolinks, definitions and unknown addresses alone", () => {
    const text = [
      `[Guide](${B}) <${A}> [${A}](<${A}>) ![kite](${B}) https://other.example/x`,
      `[1]: ${A}`,
      "As in [the guide][1]."
    ].join("\n");
    expect(link(text)).toBe(text);
  });

  it("repairs doubled and glued citation links", () => {
    expect(link(`Fact ${one}(<${A}>) and 2(${B}).`)).toBe(`Fact ${one} and ${two}.`);
    const unrelated = "Step 2(https://other.example/x) done.";
    expect(link(unrelated)).toBe(unrelated);
  });

  const X = "https://a.example/x";
  const x = (text: string) => linkCitationMarkers(text, [{ url: X }]);

  it.each([
    ["indented code", "Text.\n\n    values = [1]\n    curl https://a.example/x\n"],
    ["tab-indented code", "\tvalues = [1]"],
    ["a fence in a quote", "> ```\n> a[0] = [1]\n> ```"],
    ["a title in single quotes", "[t](https://a.example/x 'Title')"],
    ["a title in parentheses", "[t](https://a.example/x (Title))"],
    ["a link over two lines", "[the long\ntitle](https://a.example/x)"],
    ["inline math", "Solve $f([1])$ first."],
    ["display math", "$$x \\in [1]$$"],
    ["a display math block", "$$\nx \\in [1]\n\ny = [1]\n$$"],
    ["parenthesis math", "\\(a_{[1]}\\) and \\[ [1] \\]"],
    ["a math line block", "\\[\nx = [1]\n\\]"],
    ["an escaped bracket", "Literal \\[1] here."],
    ["raw HTML", "<p>https://a.example/x</p>"],
    ["an HTML anchor", 'See <a href="https://a.example/x">https://a.example/x</a> now.'],
    ["a pre block", "<pre>\n\n[1] https://a.example/x\n</pre>"],
    ["another query", "Read https://a.example/x?page=2 now"],
    ["a fragment", "Read https://a.example/x#install-on-windows now"],
    ["another host", "Read https://www.a.example/x now"]
  ])("leaves %s as written", (_name, text) => {
    expect(x(text)).toBe(text);
  });

  it("keeps sentence punctuation behind the link", () => {
    expect(x("Read https://a.example/x? Or **https://a.example/x**.")).toBe(
      `Read [1](<${X}>)? Or **[1](<${X}>)**.`
    );
  });

  it("links prose next to the protected spans", () => {
    expect(x("$5 [1] or $30 [1]; `[1]` $x$ [1]")).toBe(
      `$5 [1](<${X}>) or $30 [1](<${X}>); \`[1]\` $x$ [1](<${X}>)`
    );
    expect(x("- item\n\n    continued [1]")).toBe(`- item\n\n    continued [1](<${X}>)`);
  });

  it("encodes what would end the link destination", () => {
    const odd = "https://a.example/q?a=>b c\nd";
    expect(linkCitationMarkers("Fact [1].", [{ url: odd }])).toBe(
      "Fact [1](<https://a.example/q?a=%3Eb%20c%0Ad>)."
    );
  });

  it("keeps harness passages word for word", () => {
    const note = "Still open: check [1] at https://a.example/x";
    expect(linkCitationMarkers(`Done [1].\n\n${note}`, [{ url: X }], [note])).toBe(
      `Done [1](<${X}>).\n\n${note}`
    );
  });

  it("changes nothing on a second run or without sources", () => {
    const once = link(`Lift [1], see (${B}) and [S2].`);
    expect(link(once)).toBe(once);
    expect(linkCitationMarkers("Claim [1].", [])).toBe("Claim [1].");
  });
});
