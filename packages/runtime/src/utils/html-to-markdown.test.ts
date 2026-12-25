import { describe, expect, it } from "vitest";

import {
  absolutizeMarkdownUrls,
  decodeEntities,
  extractTitle,
  htmlToMarkdown
} from "./html-to-markdown.js";

describe("htmlToMarkdown", () => {
  it("converts headings, emphasis, and inline code", () => {
    const md = htmlToMarkdown(
      "<h1>Title</h1><h3>Sub</h3><p>Use <strong>bold</strong>, <em>italic</em> and <code>npm ci</code>.</p>"
    );
    expect(md).toContain("# Title");
    expect(md).toContain("### Sub");
    expect(md).toContain("**bold**");
    expect(md).toContain("*italic*");
    expect(md).toContain("`npm ci`");
  });

  it("preserves links with their hrefs", () => {
    const md = htmlToMarkdown('<p>See <a href="https://example.com/docs">the docs</a>.</p>');
    expect(md).toContain("[the docs](https://example.com/docs)");
  });

  it("drops anchor and javascript links but keeps their text", () => {
    const md = htmlToMarkdown(
      '<p><a href="#section">jump</a> <a href="javascript:void(0)">click</a></p>'
    );
    expect(md).toContain("jump");
    expect(md).toContain("click");
    expect(md).not.toContain("](#");
    expect(md).not.toContain("javascript:");
  });

  it("renders fenced code blocks with language and decoded entities", () => {
    const md = htmlToMarkdown(
      '<pre><code class="language-ts">const ok = a &amp;&amp; b &lt; 3;</code></pre>'
    );
    expect(md).toContain("```ts");
    expect(md).toContain("const ok = a && b < 3;");
    expect(md).toContain("```");
  });

  it("renders unordered and ordered lists", () => {
    const md = htmlToMarkdown(
      "<ul><li>one</li><li>two</li></ul><ol><li>first</li><li>second</li></ol>"
    );
    expect(md).toContain("- one");
    expect(md).toContain("- two");
    expect(md).toContain("1. first");
    expect(md).toContain("2. second");
  });

  it("renders tables with a header separator", () => {
    const md = htmlToMarkdown(
      "<table><tr><th>Name</th><th>Type</th></tr><tr><td>id</td><td>string</td></tr></table>"
    );
    expect(md).toContain("| Name | Type |");
    expect(md).toContain("| --- | --- |");
    expect(md).toContain("| id | string |");
  });

  it("strips boilerplate subtrees entirely", () => {
    const md = htmlToMarkdown(
      "<nav><a href='/x'>Menu</a></nav><script>alert(1)</script><style>.a{}</style>" +
        "<p>Content</p><footer>Copyright</footer><form><input/></form>"
    );
    expect(md).toBe("Content");
  });

  it("keeps described images with an absolute src, drops decoration", () => {
    const md = htmlToMarkdown(
      '<p><img src="media/x.png" alt="diagram"/> and <img src="/y.png"/>' +
        '<img src="data:image/png;base64,AAAA" alt="inline"/></p>',
      { baseUrl: "https://docs.example.com/en-us/help/unenroll-android" }
    );
    expect(md).toContain("![diagram](https://docs.example.com/en-us/help/media/x.png)");
    expect(md).not.toContain("y.png");
    expect(md).toContain("![inline]");
    expect(md).not.toContain("base64");
  });

  it("makes relative Markdown link and image targets absolute for any engine", () => {
    const md = absolutizeMarkdownUrls(
      '![shot](media/a.png) [next](../b "B") [abs](https://x.example/c) [top](#t)',
      "https://docs.example.com/en-us/help/page"
    );
    expect(md).toBe(
      '![shot](https://docs.example.com/en-us/help/media/a.png) [next](https://docs.example.com/en-us/b "B") [abs](https://x.example/c) [top](#t)'
    );
    expect(absolutizeMarkdownUrls("[a](b)", "file:///x")).toBe("[a](b)");
  });

  it("renders blockquotes", () => {
    const md = htmlToMarkdown("<blockquote>wise words</blockquote>");
    expect(md).toContain("> wise words");
  });

  it("collapses whitespace without merging paragraphs", () => {
    const md = htmlToMarkdown("<p>first   paragraph</p>\n\n\n<p>second</p>");
    expect(md).toBe("first paragraph\n\nsecond");
  });

  it("survives malformed HTML without throwing", () => {
    expect(() => htmlToMarkdown("<div><p>unclosed <b>bold")).not.toThrow();
  });
});

const PROSE =
  "The harbour authority publishes tide tables every spring, and the ferry company adjusts its crossings to match them. ";

describe("htmlToMarkdown on a real DOM", () => {
  it("nests lists to any depth", () => {
    const md = htmlToMarkdown(
      "<ul><li>fruit<ul><li>apple</li><li>pear<ol><li>green</li><li>yellow</li></ol></li></ul></li><li>stone</li></ul>"
    );
    expect(md).toBe("- fruit\n  - apple\n  - pear\n    1. green\n    2. yellow\n- stone");
  });

  it("writes a GFM table with escaped pipes and a thead", () => {
    const md = htmlToMarkdown(
      "<table><thead><tr><th>Flag</th><th>Meaning</th></tr></thead><tbody>" +
        "<tr><td><code>a|b</code></td><td>either <b>one</b></td></tr></tbody></table>"
    );
    expect(md).toBe("| Flag | Meaning |\n| --- | --- |\n| `a\\|b` | either **one** |");
  });

  it("closes unclosed tags where the parser would", () => {
    const md = htmlToMarkdown("<div><p>first <b>bold <i>both<p>second paragraph<ul><li>one<li>two");
    expect(md).toContain("first bold both");
    expect(md).not.toContain("*");
    expect(md).toContain("second paragraph");
    expect(md).toContain("- one\n- two");
  });

  it("keeps the code language and decodes entities inside code", () => {
    const md = htmlToMarkdown(
      '<pre class="highlight"><code class="language-ts">if (a &lt; b &amp;&amp; c) {\n  run("```");\n}</code></pre>'
    );
    expect(md).toContain('````ts\nif (a < b && c) {\n  run("```");\n}\n````');
  });

  it("decodes entities in running text", () => {
    expect(htmlToMarkdown("<p>Fish &amp; chips &mdash; &pound;5 &#x2713; caf&eacute;</p>")).toBe(
      "Fish & chips — £5 ✓ café"
    );
  });

  it("returns something for a broken document instead of throwing", () => {
    const broken = "<<html><body><p>kept text</p></div></span><table><td>cell<tr></body><a href=";
    const md = htmlToMarkdown(broken);
    expect(md).toContain("kept text");
    expect(md).toContain("cell");
    expect(() => htmlToMarkdown("\u0000<\ud800>&#99999999999;<p>x")).not.toThrow();
    expect(htmlToMarkdown("")).toBe("");
  });

  it("survives a hostile nesting depth", () => {
    const deep = `${"<div>".repeat(20_000)}deep text${"</div>".repeat(20_000)}`;
    expect(htmlToMarkdown(deep, { article: true })).toBe("deep text");
  });
});

describe("htmlToMarkdown article mode", () => {
  const page = (body: string) =>
    `<!doctype html><html><head><title>Ferry notes</title></head><body>${body}</body></html>`;

  it("takes the article and leaves nav, footer and sidebar boilerplate behind", () => {
    const md = htmlToMarkdown(
      page(
        '<header><nav><ul><li><a href="/a">Alpha</a></li><li><a href="/b">Beta</a></li></ul></nav></header>' +
          `<main><article><h1>Tide tables</h1>${`<p>${PROSE}</p>`.repeat(6)}</article></main>` +
          "<aside>Subscribe to the newsletter</aside><footer>Copyright Harbour Ltd, terms and cookies</footer>"
      ),
      { article: true, baseUrl: "https://ferry.example/notes/tides" }
    );
    expect(md).toContain("# Tide tables");
    expect(md).toContain("tide tables every spring");
    expect(md).not.toContain("Alpha");
    expect(md).not.toContain("newsletter");
    expect(md).not.toContain("Copyright");
  });

  it("falls back to the whole document for a page with no article", () => {
    const rows = Array.from(
      { length: 40 },
      (_, i) => `<tr><td>Port ${i}</td><td>${i * 3} km</td></tr>`
    ).join("");
    const md = htmlToMarkdown(
      page(`<table><tr><th>Port</th><th>Distance</th></tr>${rows}</table>`),
      { article: true }
    );
    expect(md).toContain("| Port | Distance |");
    expect(md).toContain("| Port 39 | 117 km |");
  });

  it("keeps a docs index made of links", () => {
    const links = Array.from(
      { length: 30 },
      (_, i) => `<li><a href="/docs/topic-${i}">Topic ${i}</a></li>`
    ).join("");
    const md = htmlToMarkdown(page(`<h1>Docs</h1><ul>${links}</ul>`), {
      article: true,
      baseUrl: "https://docs.example/"
    });
    expect(md).toContain("[Topic 29](https://docs.example/docs/topic-29)");
    expect(md).toContain("[Topic 0](https://docs.example/docs/topic-0)");
  });

  it("does not reduce a page to nothing when the whole body sits in a form", () => {
    const md = htmlToMarkdown(page(`<form><h1>Statement</h1><p>${PROSE}</p></form>`), {
      article: true
    });
    expect(md).toContain("Statement");
    expect(md).toContain("tide tables");
  });

  it("keeps links and images absolute against the page URL", () => {
    const md = htmlToMarkdown(
      page(
        `<article><h1>Guide</h1>${`<p>${PROSE}</p>`.repeat(5)}` +
          '<p><a href="../next">Next</a> <img src="img/a.png" alt="chart"></p></article>'
      ),
      { article: true, baseUrl: "https://docs.example/en/guide/start" }
    );
    expect(md).toContain("[Next](https://docs.example/en/next)");
    expect(md).toContain("![chart](https://docs.example/en/guide/img/a.png)");
  });
});

describe("decodeEntities", () => {
  it("leaves markup and unknown references as text", () => {
    expect(decodeEntities("x <b>y</b> &amp; &bogus; &lt;i&gt;")).toBe("x <b>y</b> & &bogus; <i>");
    expect(decodeEntities("plain")).toBe("plain");
    expect(decodeEntities("a&nbsp;b")).toBe("a b");
  });

  it("decodes named, decimal, and hex entities", () => {
    expect(decodeEntities("a &lt; b &amp;&amp; c &gt; d")).toBe("a < b && c > d");
    expect(decodeEntities("&#65;&#x42;")).toBe("AB");
    expect(decodeEntities("&quot;x&quot; &mdash; y&hellip;")).toBe('"x" — y…');
  });
});

describe("extractTitle", () => {
  it("extracts and decodes the page title", () => {
    expect(extractTitle("<head><title>API &amp; SDK Guide</title></head>")).toBe("API & SDK Guide");
  });

  it("returns undefined when there is no title", () => {
    expect(extractTitle("<p>no title here</p>")).toBeUndefined();
  });
});
