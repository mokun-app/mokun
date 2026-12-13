// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MarkdownRenderer } from "./MarkdownRenderer.js";
import {
  advanceStreamingBlocks,
  openFenceParts,
  paintIntervalMs,
  splitStreamingBlocks,
  type StreamingBlocks
} from "./streaming-markdown-blocks.js";

const SAMPLE = [
  "# Release notes",
  "",
  "Intro paragraph with **bold** text and a [link](https://example.com).",
  "",
  "## Changes",
  "",
  "- first item",
  "",
  "- second item with a loose gap",
  "",
  "1. step one",
  "2. step two",
  "",
  "Plain paragraph after the lists.",
  "",
  "```ts",
  "const a = 1;",
  "",
  "Not a paragraph: still code",
  "```",
  "",
  "| col a | col b |",
  "| ----- | ----- |",
  "| 1     | 2     |",
  "",
  "> quoted line",
  "",
  "Setext title",
  "------------",
  "",
  "***",
  "",
  "**Closing** thought.",
  ""
].join("\n");

/** Markup without the whitespace-only text nodes between block elements (inert in the flex column). */
function html(node: HTMLElement): string {
  return node.innerHTML.replace(/>\s*\n\s*</g, "><");
}

describe("splitStreamingBlocks", () => {
  it("reassembles to the input at every prefix", () => {
    for (let end = 0; end <= SAMPLE.length; end += 1) {
      const text = SAMPLE.slice(0, end);
      const split = splitStreamingBlocks(text);
      if (split) expect(split.settled.join("") + split.tail).toBe(text);
    }
  });

  it("settles paragraphs at blank-line boundaries", () => {
    const split = splitStreamingBlocks("First paragraph.\n\nSecond paragraph.\n\nThird");
    // The unfinished last line could still become a setext heading, so it does not open a block yet.
    expect(split).toEqual({
      settled: ["First paragraph.\n\n"],
      tail: "Second paragraph.\n\nThird"
    });
    expect(
      splitStreamingBlocks("First paragraph.\n\nSecond paragraph.\n\nThird\n\nx")?.settled
    ).toEqual(["First paragraph.\n\n", "Second paragraph.\n\n"]);
  });

  it("keeps a blank line inside a code fence in one block", () => {
    const split = splitStreamingBlocks("Intro\n\n```\ncode\n\nmore code\n```\n\nAfter\n\nEnd");
    expect(split?.settled).toEqual(["Intro\n\n", "```\ncode\n\nmore code\n```\n\n"]);
    expect(split?.tail).toBe("After\n\nEnd");
  });

  it("does not split an open fence", () => {
    const split = splitStreamingBlocks("Intro\n\n```\ncode\n\nmore");
    expect(split?.settled).toEqual(["Intro\n\n"]);
  });

  it("does not split before list items, headings or a possible setext heading", () => {
    expect(splitStreamingBlocks("- a\n\n- b\n\n- c")?.settled).toEqual([]);
    expect(splitStreamingBlocks("para\n\n## Head\n\nmore")?.settled).toEqual([]);
    expect(splitStreamingBlocks("para\n\nTitle\n")?.settled).toEqual([]);
    expect(splitStreamingBlocks("para\n\nTitle\n--")?.settled).toEqual([]);
    expect(splitStreamingBlocks("para\n\nTitle\n===\n\nmore")?.settled).toEqual([]);
    expect(splitStreamingBlocks("para\n\nTitle\nmore\n===\n\nend\n\nx")?.settled).toEqual([
      "para\n\nTitle\nmore\n===\n\n"
    ]);
    expect(splitStreamingBlocks("para\n\nTitle\nbody\n\nlast\n\nend")?.settled).toEqual([
      "para\n\n",
      "Title\nbody\n\n"
    ]);
  });

  it("tracks fences and boundaries in CRLF text", () => {
    const split = splitStreamingBlocks(
      "Intro\r\n\r\n```js\r\ncode\r\n\r\nmore code\r\n```\r\n\r\nAfter\r\n\r\nEnd"
    );
    expect(split?.settled).toEqual([
      "Intro\r\n\r\n",
      "```js\r\ncode\r\n\r\nmore code\r\n```\r\n\r\n"
    ]);
    expect(split?.tail).toBe("After\r\n\r\nEnd");
    expect(splitStreamingBlocks("para\r\n\r\n-\r\n\r\nmore")?.settled).toEqual([]);
  });

  it("does not split before indented lines", () => {
    expect(splitStreamingBlocks("- item\n\n    continued\n\nend para\n\nx")?.settled).toEqual([
      "- item\n\n    continued\n\n"
    ]);
  });

  it("keeps earlier paragraphs settled when a footnote appears", () => {
    const split = splitStreamingBlocks(
      "First.\n\nSecond.\n\nThird has a note[^1].\n\nFourth.\n\nLast\n\n[^1]: The note."
    );
    expect(split.settled).toEqual(["First.\n\n", "Second.\n\n"]);
    expect(split.tail).toBe("Third has a note[^1].\n\nFourth.\n\nLast\n\n[^1]: The note.");
  });

  it("stops splitting at the first HTML block start or definition", () => {
    expect(splitStreamingBlocks("a\n\n<!-- open\n\nstill comment\n\nb\n\nc")).toEqual({
      settled: ["a\n\n"],
      tail: "<!-- open\n\nstill comment\n\nb\n\nc"
    });
    expect(splitStreamingBlocks("a\n\n<pre>\nx\n\ny\n</pre>\n\nb\n\nc").settled).toEqual(["a\n\n"]);
    expect(splitStreamingBlocks("a\n\nb\n\n[d]: https://example.com\n\nc\n\nd").settled).toEqual([
      "a\n\n",
      "b\n\n"
    ]);
  });

  it("ignores cross-block lookalikes inside fences and mid-line", () => {
    const text =
      "a\n\n```html\n<pre>\n[^1]\n```\n\nUse `<!-- x -->` or <pre> inline.\n\nb\n\nc\n\nd";
    expect(splitStreamingBlocks(text).settled).toEqual([
      "a\n\n",
      "```html\n<pre>\n[^1]\n```\n\n",
      "Use `<!-- x -->` or <pre> inline.\n\n",
      "b\n\n"
    ]);
  });

  it("reopens the settled blocks that may use a late definition", () => {
    const text =
      "Intro.\n\nSee [the docs][Docs] now.\n\nMiddle.\n\nMore.\n\n[docs]: https://example.com";
    const before = splitStreamingBlocks(text.slice(0, text.indexOf("[docs]")));
    expect(before.settled).toEqual(["Intro.\n\n", "See [the docs][Docs] now.\n\n", "Middle.\n\n"]);
    const after = advanceStreamingBlocks(before, text);
    expect(after.settled).toEqual(["Intro.\n\n"]);
    expect(after.tail).toBe(text.slice("Intro.\n\n".length));
    expect(after).toEqual(splitStreamingBlocks(text));
  });

  it("settles the text before an unindented fence and paints an open fence unparsed", () => {
    const open = splitStreamingBlocks("Lead-in line\n```ts\nconst a = 1;\n\nmore");
    expect(open).toEqual({
      settled: ["Lead-in line\n"],
      tail: "```ts\nconst a = 1;\n\nmore",
      tailIsOpenFence: true
    });
    const closed = advanceStreamingBlocks(open, "Lead-in line\n```ts\nconst a = 1;\n\nmore\n```\n");
    expect(closed.tailIsOpenFence).toBeUndefined();
    expect(closed.tail).toBe("```ts\nconst a = 1;\n\nmore\n```\n");
  });

  it("does not paint indented, diagram or still-typed fences as plain code", () => {
    expect(splitStreamingBlocks("x\n\n  ```ts\ncode").tailIsOpenFence).toBeUndefined();
    expect(splitStreamingBlocks("x\n\n```math\ny = 1").tailIsOpenFence).toBeUndefined();
    expect(splitStreamingBlocks("x\n\n```mermaid\ngraph TD").tailIsOpenFence).toBeUndefined();
    expect(splitStreamingBlocks("x\n\n```ts").tailIsOpenFence).toBeUndefined();
    expect(splitStreamingBlocks("x\n\n```ts\n").tailIsOpenFence).toBe(true);
  });

  it("reads the language and code of an open fence", () => {
    expect(openFenceParts("```ts {1,3}\nconst a = 1;\n")).toEqual({
      language: "ts",
      code: "const a = 1;"
    });
    expect(openFenceParts("~~~\r\nline\r\n\r\n")).toEqual({ language: "", code: "line\r\n" });
    expect(openFenceParts("```\n")).toEqual({ language: "", code: "" });
  });
});

describe("advanceStreamingBlocks", () => {
  const FIXTURES: Array<[string, string]> = [
    ["release notes", SAMPLE],
    ["CRLF", SAMPLE.replace(/\n/g, "\r\n")],
    [
      "footnotes",
      "Intro.\n\nClaim one[^a] holds.\n\n- list\n- more\n\nClaim two[^b].\n\n[^a]: First note.\n[^b]: Second note.\n\nEnd.\n"
    ],
    [
      "definitions",
      "Start.\n\nSee [the guide][Guide] and [other].\n\nMiddle.\n\n[guide]: https://example.com/g\n[other]: https://example.com/o\n\nEnd.\n"
    ],
    ["html blocks", "a\n\n<!-- note\n\nstill hidden -->\n\nb\n\n<pre>\nraw\n\nraw\n</pre>\n\nc\n"],
    [
      "late setext heading",
      "Lead.\n\nTitle line\nsecond line\n----------\n\nBody.\n\nNext title\n===\n\nEnd.\n"
    ],
    [
      "fences",
      "Text\n```js\nlet x = 1;\n\nlet y = 2;\n```\nafter\n\n~~~\nplain\n~~~\n\n    indented\n\n```\nopen"
    ]
  ];

  it.each(FIXTURES)("equals the full scan at every prefix (%s)", (_name, text) => {
    let previous: StreamingBlocks | null = null;
    for (let end = 0; end <= text.length; end += 1) {
      const prefix = text.slice(0, end);
      previous = advanceStreamingBlocks(previous, prefix);
      expect(previous, `prefix ${end}`).toEqual(splitStreamingBlocks(prefix));
      expect(previous.settled.join("") + previous.tail).toBe(prefix);
    }
  });

  it("equals the full scan when the text is cut back", () => {
    const first = advanceStreamingBlocks(null, "One.\n\nTwo.\n\nThree.\n\nFour");
    const cut = advanceStreamingBlocks(first, "One.\n\nTwo.\n\nTh");
    expect(cut).toEqual(splitStreamingBlocks("One.\n\nTwo.\n\nTh"));
  });

  it("keeps the settled array and its blocks across an append", () => {
    const first = advanceStreamingBlocks(null, "One.\n\nTwo.\n\nThree.\n\nFo");
    expect(first.settled).toEqual(["One.\n\n", "Two.\n\n"]);
    const grown = advanceStreamingBlocks(first, "One.\n\nTwo.\n\nThree.\n\nFour");
    expect(grown.settled).toBe(first.settled);
    const longer = advanceStreamingBlocks(grown, "One.\n\nTwo.\n\nThree.\n\nFour\n\nFive.\n\nx");
    expect(longer.settled.slice(0, 2)).toEqual(first.settled);
    expect(longer.settled[0]).toBe(first.settled[0]);
  });

  it("keeps the settled array across appends once footnotes end the splitting", () => {
    const text = "One.\n\nTwo[^1].\n\nThree.\n\n[^1]: Note.\n\nFour";
    const first = advanceStreamingBlocks(null, text);
    expect(first.settled).toEqual(["One.\n\n"]);
    const grown = advanceStreamingBlocks(first, `${text} and more\n\nFive`);
    expect(grown.settled).toBe(first.settled);
  });

  it("rescans only from the last boundary", () => {
    const head = Array.from({ length: 400 }, (_, i) => `Paragraph ${i}.`).join("\n\n");
    const first = advanceStreamingBlocks(null, `${head}\n\nTail start`);
    const slice = vi.spyOn(String.prototype, "split");
    advanceStreamingBlocks(first, `${head}\n\nTail start grows`);
    const longestSplit = Math.max(...slice.mock.instances.map((value) => String(value).length), 0);
    slice.mockRestore();
    expect(longestSplit).toBeLessThan(40);
  });
});

describe("paintIntervalMs", () => {
  const withTail = (size: number): StreamingBlocks => ({ settled: [], tail: "x".repeat(size) });

  it("keeps 33 ms for a small tail and slows down at the measured thresholds", () => {
    expect(paintIntervalMs(withTail(0))).toBe(33);
    expect(paintIntervalMs(withTail(3_000))).toBe(33);
    expect(paintIntervalMs(withTail(3_001))).toBe(66);
    expect(paintIntervalMs(withTail(6_000))).toBe(66);
    expect(paintIntervalMs(withTail(6_001))).toBe(100);
  });

  it("does not slow down for an open fence, which is not parsed", () => {
    expect(paintIntervalMs({ settled: [], tail: "x".repeat(20_000), tailIsOpenFence: true })).toBe(
      33
    );
  });
});

const MULTILINE_SETEXT = [
  "Opening paragraph.",
  "",
  "Wrapped title",
  "over two lines",
  "=============",
  "",
  "Body under the title.",
  "",
  "Another wrapped",
  "subtitle line",
  "-------------",
  "",
  "Closing paragraph.",
  ""
].join("\n");

const LISTY = [
  "Intro text",
  "",
  "1. one",
  "",
  "   continued paragraph in the item",
  "",
  "2. two",
  "",
  "Text after the list",
  "",
  "- [ ] open task",
  "- [x] done task",
  "",
  "        indented code",
  "",
  "Quote below",
  "",
  "> a quote",
  "> second line",
  "",
  "Final line",
  ""
].join("\n");

const FOOTNOTED = [
  "Intro paragraph.",
  "",
  "A claim with a note[^a] and **bold**.",
  "",
  "- list item one",
  "- list item two",
  "",
  "Another claim[^b].",
  "",
  "[^a]: First note text.",
  "[^b]: Second note text.",
  "",
  "Closing words.",
  ""
].join("\n");

const REFERENCED = [
  "Opening.",
  "",
  "Read [the guide][Guide] or the [manual].",
  "",
  "Middle paragraph.",
  "",
  "[guide]: https://example.com/guide",
  "[manual]: https://example.com/manual",
  "",
  "Closing words.",
  ""
].join("\n");

const OPEN_FENCES = [
  "Lead-in text",
  "```ts",
  "const a = 1;",
  "",
  "const b = [^2];",
  "```",
  "Between.",
  "",
  "~~~",
  "plain",
  "~~~",
  "",
  "```",
  "unfinished code",
  "more"
].join("\n");

const LISTY_SAMPLES: Array<[string, string]> = [
  ["release notes", SAMPLE],
  ["lists and quotes", LISTY],
  ["multi-line setext headings", MULTILINE_SETEXT],
  ["CRLF line endings", SAMPLE.replace(/\n/g, "\r\n")],
  ["footnotes", FOOTNOTED],
  ["link definitions", REFERENCED],
  ["open and closed fences", OPEN_FENCES],
  ["open fences in CRLF", OPEN_FENCES.replace(/\n/g, "\r\n")]
];

describe("MarkdownRenderer blocks", () => {
  it.each(LISTY_SAMPLES)(
    "renders the same elements as the whole text at every prefix (%s)",
    (_name, sample) => {
      let previous: StreamingBlocks | null = null;
      for (let end = 1; end <= sample.length; end += 3) {
        const text = sample.slice(0, end);
        const whole = render(<MarkdownRenderer mode="light" text={text} />);
        const expected = html(whole.container);
        whole.unmount();
        previous = advanceStreamingBlocks(previous, text);
        const split = render(<MarkdownRenderer mode="light" text={text} blocks={previous} />);
        expect(html(split.container), `prefix ${end}`).toBe(expected);
        split.unmount();
      }
    }
  );

  it("keeps settled block elements while the tail grows", () => {
    const first = "One paragraph.\n\nTwo paragraph.\n\nThr";
    const initial = render(
      <MarkdownRenderer mode="light" text={first} blocks={splitStreamingBlocks(first)} />
    );
    const settled = initial.container.querySelectorAll("p")[0];
    const grown = `${first}ee more`;
    initial.rerender(
      <MarkdownRenderer mode="light" text={grown} blocks={splitStreamingBlocks(grown)} />
    );
    expect(initial.container.querySelectorAll("p")[0]).toBe(settled);
    expect(initial.container.textContent).toContain("Three more");
  });
});
