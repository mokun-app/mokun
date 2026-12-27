import { describe, expect, it } from "vitest";
import { compactHtmlArtifactContent, htmlQualityReport } from "./artifact-html-quality.js";

function statusOf(html: string, id: string): string | undefined {
  return htmlQualityReport(html, "mokun:garden-log:state").checks.find((check) => check.id === id)
    ?.status;
}

const SHELL = (head: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width">${head}</head><body>${body}</body></html>`;

describe("htmlQualityReport icon check", () => {
  it("passes inline SVG icons without an icon-font stylesheet", () => {
    const html = SHELL(
      "",
      '<button aria-label="Water"><svg viewBox="0 0 24 24"><path d="M12 2 6 12a6 6 0 0 0 12 0Z"/></svg></button>'
    );
    expect(statusOf(html, "icons")).toBe("pass");
  });

  it("passes text labels with no icons at all", () => {
    expect(statusOf(SHELL("", "<button>Log watering</button>"), "icons")).toBe("pass");
  });

  it("leaves an emoji inside a sentence alone", () => {
    expect(statusOf(SHELL("", "<p>Day 3 done 💪</p>"), "icons")).toBe("pass");
  });

  it("warns on emoji used as icons", () => {
    expect(statusOf(SHELL("", "<button>💧 Log watering</button>"), "icons")).toBe("warn");
  });
});

describe("htmlQualityReport state checks", () => {
  it("asks for persistence only on a page that takes input", () => {
    expect(statusOf(SHELL("", "<p>Opening hours</p>"), "persistence")).toBeUndefined();
    expect(statusOf(SHELL("", '<label>Reps <input type="number"></label>'), "persistence")).toBe(
      "warn"
    );
    expect(
      statusOf(
        SHELL("", '<input id="reps"><script>localStorage.setItem("k", "1")</script>'),
        "persistence"
      )
    ).toBe("pass");
  });

  it("never asks a page for a theme toggle or dark palette", () => {
    const ids = htmlQualityReport(
      SHELL("", "<p>Opening hours</p>"),
      "mokun:garden-log:state"
    ).checks.map((check) => check.id);
    expect(ids).not.toContain("theme");
    expect(ids).not.toContain("dark-mode");
  });
});

describe("htmlQualityReport generic page checks", () => {
  it("warns on placeholder copy and passes real copy", () => {
    expect(statusOf(SHELL("", "<td>N/A</td>"), "realistic-data")).toBe("warn");
    expect(statusOf(SHELL("", "<h1>Garden log</h1>"), "realistic-data")).toBe("pass");
  });

  it("warns on repeated table rows", () => {
    const row = "<tr><td>Tomatoes</td><td>4</td></tr>";
    expect(statusOf(SHELL("", `<table>${row}${row}</table>`), "duplicate-rows")).toBe("warn");
    expect(
      statusOf(
        SHELL("", `<table>${row}<tr><td>Beans</td><td>2</td></tr></table>`),
        "duplicate-rows"
      )
    ).toBe("pass");
  });

  it("warns on duplicate ids, dead links and raw markdown links", () => {
    expect(statusOf(SHELL("", '<p id="a"></p><p id="a"></p>'), "duplicate-ids")).toBe("warn");
    expect(statusOf(SHELL("", '<a href="#">Settings</a>'), "dead-controls")).toBe("warn");
    expect(
      statusOf(SHELL("", "<p>[docs](https://example.org)</p>"), "markdown-link-rendering")
    ).toBe("warn");
  });

  it("no longer emits renderer-only checks", () => {
    const ids = htmlQualityReport(SHELL("", "<p>x</p>"), "k").checks.map((c) => c.id);
    expect(ids.some((id) => id.startsWith("planner-") || id === "template-scaffold")).toBe(false);
    expect(ids).not.toContain("signature-data");
  });
});

describe("htmlQualityReport false-warning guards", () => {
  const header = "<tr><th>Crop</th><th>Count</th></tr>";

  it("lets two tables share a header row but still flags a repeated data row", () => {
    const a = `<table>${header}<tr><td>Beans</td><td>2</td></tr></table>`;
    const b = `<table>${header}<tr><td>Peas</td><td>5</td></tr></table>`;
    expect(statusOf(SHELL("", a + b), "duplicate-rows")).toBe("pass");
    const row = "<tr><td>Beans</td><td>2</td></tr>";
    expect(statusOf(SHELL("", `<table>${header}${row}${row}</table>`), "duplicate-rows")).toBe(
      "warn"
    );
  });

  it("does not repeat-flag the same data row in two different tables", () => {
    const t = `<table>${header}<tr><td>Beans</td><td>2</td></tr></table>`;
    expect(statusOf(SHELL("", t + t), "duplicate-rows")).toBe("pass");
  });

  it("accepts N/A inside a sentence but not as a whole cell", () => {
    expect(statusOf(SHELL("", "<p>Telefon: N/A bei Selbstständigen</p>"), "realistic-data")).toBe(
      "pass"
    );
    expect(statusOf(SHELL("", "<td> N/A </td>"), "realistic-data")).toBe("warn");
  });

  it("asks a table-only page for neither accessibility nor an overflow guard", () => {
    const html = SHELL("", `<table>${header}<tr><td>Beans</td><td>2</td></tr></table>`);
    expect(statusOf(html, "accessibility")).toBe("pass");
    expect(statusOf(html, "horizontal-overflow")).toBe("pass");
  });

  it("still checks accessibility on a form and overflow on a wide table", () => {
    expect(statusOf(SHELL("", '<input id="reps">'), "accessibility")).toBe("warn");
    expect(statusOf(SHELL("", '<label for="r">Reps</label><input id="r">'), "accessibility")).toBe(
      "pass"
    );
    const wide = `<table><tr>${"<td>x</td>".repeat(7)}</tr></table>`;
    expect(statusOf(SHELL("", wide), "horizontal-overflow")).toBe("warn");
    expect(
      statusOf(SHELL("<style>pre{width:900px}</style>", "<pre>a</pre>"), "horizontal-overflow")
    ).toBe("warn");
  });
});

describe("htmlQualityReport warnings say where", () => {
  const report = (html: string, id: string) =>
    htmlQualityReport(html, "mokun:garden-log:state").checks.find((check) => check.id === id);

  it("names the line and element of a placeholder link", () => {
    const html = [
      '<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body>',
      '<nav><a href="#beete">Beete</a></nav>',
      '<a href="#" class="brand">Gartenlog</a>',
      "</body></html>"
    ].join("\n");
    const check = report(html, "dead-controls");
    expect(check?.status).toBe("warn");
    expect(check?.message).toContain('Found at line 3: <a href="#" class="brand">Gartenlog</a>');
  });

  it("counts rendered emoji as icons but not text symbols such as stars and ticks", () => {
    const typographic = SHELL("", '<div class="stars">★★★★★</div><li><span>✓</span> Gießen</li>');
    expect(report(typographic, "icons")?.status).toBe("pass");
    const emoji = SHELL("", '<div class="icon">🌱</div><span class="mail">✉️</span>');
    const check = report(emoji, "icons");
    expect(check?.status).toBe("warn");
    expect(check?.message).toMatch(/Found at line 1: .*🌱/u);
  });
});

// Each cluster straddles the cut: 79 units of filler, then a cluster that is two or more units.
const SPLIT_CASES: Array<[string, string, RegExp]> = [
  ["emoji", "\u{1F331}", /[\ud800-\udbff](?![\udc00-\udfff])/],
  ["Devanagari", "\u0915\u093F", /\u0915(?!\u093F)/],
  ["Cyrillic with a combining accent", "\u0438\u0306", /\u0438(?!\u0306)/]
];

describe.each(SPLIT_CASES)("grapheme-safe cuts (%s)", (_script, cluster, broken) => {
  it("keeps a cluster whole at the end of a 'Found at' snippet", () => {
    const html = [
      '<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body>',
      `<a href="#">${"x".repeat(67)}${cluster}</a>`,
      "</body></html>"
    ].join("\n");
    const message = htmlQualityReport(html, "mokun:a:state").checks.find(
      (check) => check.id === "dead-controls"
    )?.message;
    expect(message).toContain("Found at line 2:");
    expect(message).not.toMatch(broken);
  });

  it("keeps a cluster whole at the end of the compact head excerpt", () => {
    const content = `${"x".repeat(999)}${cluster}${"y".repeat(3_000)}`;
    const compact = compactHtmlArtifactContent(content, "artifacts/a/index.html", null, 4_000);
    expect(compact).not.toMatch(broken);
    expect(compact).toContain("## Excerpt: Head");
  });
});

describe("htmlQualityReport hostile fragments", () => {
  it("handles many unclosed script openers in the title", () => {
    const html = SHELL(`<title>Garden${"<script ".repeat(20_000)}</title>`, "<h1>Garden</h1>");
    const compact = compactHtmlArtifactContent(html, "artifacts/a/index.html", null, 4_000);
    expect(compact).toContain("H1: Garden");
  });

  it("keeps a word break where a script span was removed", () => {
    const html = SHELL("", "<h1>a<script>x</script>b</h1>");
    const compact = compactHtmlArtifactContent(html, "artifacts/a/index.html", null, 4_000);
    expect(compact).toContain("H1: a b");
  });
});

describe("htmlQualityReport malformed closing tags", () => {
  it("warns on a closing tag with attributes and passes space before `>`", () => {
    expect(statusOf(SHELL("", '<div>x</div class="a">'), "malformed-tags")).toBe("warn");
    expect(statusOf(SHELL("", "<div>x</div >"), "malformed-tags")).toBe("pass");
  });

  it("checks a closing tag followed by a long run of white space in linear time", () => {
    const start = performance.now();
    htmlQualityReport(`</a${"\t".repeat(200_000)}${"<style".repeat(20_000)}`, "k");
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe("htmlQualityReport viewport and Markdown link scans", () => {
  it("finds a viewport tag and a raw link", () => {
    const meta = '<meta charset="utf-8"><meta content="width=device-width" name="viewport">';
    expect(statusOf(SHELL(meta, "<p>x</p>"), "viewport")).toBe("pass");
    const plain = SHELL("", "<p>see [the guide](https://example.com/a_(b))</p>");
    expect(statusOf(plain, "markdown-link-rendering")).toBe("warn");
  });

  it("reads unclosed tags and brackets in linear time", () => {
    const start = performance.now();
    htmlQualityReport("<meta ".repeat(40_000), "k");
    htmlQualityReport("[a](https://a".repeat(20_000), "k");
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
