import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fuzzParams } from "../fuzz-config.js";

import { extractTitle, htmlToMarkdown } from "./html-to-markdown.js";

const TOKENS = [
  "<div>",
  "</div>",
  "<p>",
  "</p>",
  "<span class='a'>",
  "<a href='/next'>",
  '<a href="javascript:alert(1)">',
  "</a>",
  "<table><tr><td>",
  "</td></tr></table>",
  "<ul><li>",
  "</li></ul>",
  "<pre><code>",
  "</code></pre>",
  "<h1>",
  "</h1>",
  "<img src='x.png' alt='pic'>",
  "<svg><g>",
  "</svg>",
  "<style>p{color:red}</style>",
  "<!--",
  "-->",
  "<![CDATA[",
  "]]>",
  "<",
  ">",
  "</",
  "&amp;",
  "&#0;",
  "&#x110000;",
  "&bogus;",
  "plain words ",
  "\n\n\n",
  "<br/>",
  "<nav>",
  "<form><button>",
  "<template>",
  "<article>",
  "<main>"
];

const markup = fc
  .array(fc.oneof(fc.constantFrom(...TOKENS), fc.string({ maxLength: 12 })), { maxLength: 60 })
  .map((parts) => parts.join(""));

/** Markup whose tags are all closed, so a script element after it starts in element context. */
const closedMarkup = fc
  .array(
    fc.oneof(
      fc.constantFrom(
        ...TOKENS.filter((t) => !["<", "</", "<!--", "<![CDATA[", "&#0;"].includes(t))
      ),
      fc.string({ maxLength: 12 }).map((s) => s.replace(/[<>&]/g, " "))
    ),
    { maxLength: 60 }
  )
  .map((parts) => parts.join(""));

/** A script element whose body only a leaking converter could print. */
const CANARY = "ZQXLEAKCANARY";
const withScript = fc
  .tuple(closedMarkup, closedMarkup)
  .map(([before, after]) => `${before}<script>${CANARY}()</script>${after}`);

const nesting = fc
  .tuple(
    fc.constantFrom("<div>", "<span>", "<ul><li>", "<blockquote>", "<table><tr><td>", "<b>", "<a>"),
    fc.integer({ min: 1, max: 4000 })
  )
  .map(([tag, depth]) => `${tag.repeat(depth)}deep text`);

/** @provenance design wall-clock cap that only a hang or a runaway path reaches, even on a loaded machine */
const MAX_CONVERT_MS = 15_000;

function timed<T>(run: () => T): { value: T; ms: number } {
  const start = performance.now();
  const value = run();
  return { value, ms: performance.now() - start };
}

describe("htmlToMarkdown properties", () => {
  it("returns a string for any text, within a time bound", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          markup,
          fc.string({ maxLength: 400 }),
          fc.string({ unit: "binary", maxLength: 200 })
        ),
        (html) => {
          const { value, ms } = timed(() => htmlToMarkdown(html));
          expect(typeof value).toBe("string");
          expect(ms).toBeLessThan(MAX_CONVERT_MS);
        }
      ),
      fuzzParams(120)
    );
  });

  it("never prints the body of a script element", () => {
    fc.assert(
      fc.property(withScript, fc.boolean(), (html, article) => {
        expect(htmlToMarkdown(html, { article })).not.toContain(CANARY);
      }),
      fuzzParams(120)
    );
  });

  it("survives deep nesting and broken tags", () => {
    fc.assert(
      fc.property(nesting, markup, (deep, broken) => {
        for (const html of [
          deep,
          `${broken}${deep}${broken}`,
          `${deep}<script>${CANARY}</script>`
        ]) {
          const { value, ms } = timed(() => htmlToMarkdown(html, { article: true }));
          expect(typeof value).toBe("string");
          expect(value).not.toContain(CANARY);
          expect(ms).toBeLessThan(MAX_CONVERT_MS);
        }
      }),
      fuzzParams(12, 40)
    );
  });

  it("leaves no script tag from markup that carries no entities", () => {
    fc.assert(
      fc.property(withScript, (html) => {
        fc.pre(!html.includes("&") && !/<(?:textarea|title|xmp|plaintext|noscript)/i.test(html));
        expect(htmlToMarkdown(html).toLowerCase()).not.toContain("<script");
      }),
      fuzzParams(120)
    );
  });

  it("extractTitle returns a trimmed string or undefined", () => {
    fc.assert(
      fc.property(markup, (html) => {
        const title = extractTitle(html);
        expect(title === undefined || (typeof title === "string" && title === title.trim())).toBe(
          true
        );
      }),
      fuzzParams(80)
    );
  });
});
