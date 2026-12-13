import { describe, expect, it } from "vitest";

import { hasVisiblePartialContent, repairPartialHtml } from "./design-draft-html.js";

describe("repairPartialHtml", () => {
  const cases: Array<{ name: string; partial: string; repaired: string }> = [
    {
      name: "keeps a document that is only cut between elements",
      partial: "<!doctype html><html><body><h1>Trip</h1><p>Day one",
      repaired: "<!doctype html><html><body><h1>Trip</h1><p>Day one"
    },
    {
      name: "cuts a start tag that has not ended",
      partial: '<body><section class="hero"><a href="/pla',
      repaired: '<body><section class="hero">'
    },
    {
      name: "cuts an attribute value that holds a greater-than sign only once its quote closes",
      partial: '<body><div data-x="a>b" class="k">ok</div><span title="x > y',
      repaired: '<body><div data-x="a>b" class="k">ok</div>'
    },
    {
      name: "cuts an end tag that has not ended",
      partial: "<body><p>a</p></bo",
      repaired: "<body><p>a</p>"
    },
    {
      name: "cuts a lone angle bracket at the end",
      partial: "<body><p>a</p><",
      repaired: "<body><p>a</p>"
    },
    {
      name: "keeps an angle bracket that is plain text",
      partial: "<body><p>1 < 2 and 3",
      repaired: "<body><p>1 < 2 and 3"
    },
    {
      name: "cuts an unterminated comment",
      partial: "<body><p>a</p><!-- todo: more",
      repaired: "<body><p>a</p>"
    },
    {
      name: "keeps a closed comment",
      partial: "<body><!-- note --><p>a",
      repaired: "<body><!-- note --><p>a"
    },
    {
      name: "closes a style element that is still open",
      partial: "<head><style>:root{--a:#fff}.card{padding:1",
      repaired: "<head><style>:root{--a:#fff}.card{padding:1</style>"
    },
    {
      name: "leaves a closed style alone",
      partial: "<head><style>.a{b:c}</style></head><body>x",
      repaired: "<head><style>.a{b:c}</style></head><body>x"
    },
    {
      name: "drops a script that has not reached its end tag",
      partial: "<body><p>a</p><script>const items = [1,2,",
      repaired: "<body><p>a</p>"
    },
    {
      name: "drops a script whose end tag is cut off",
      partial: "<body><p>a</p><script>run();</scr",
      repaired: "<body><p>a</p>"
    },
    {
      name: "drops a script whose end tag has no closing bracket",
      partial: "<body><p>a</p><script>run();</script",
      repaired: "<body><p>a</p>"
    },
    {
      name: "keeps a finished script and sees no markup inside it",
      partial: '<body><p>a</p><script>document.write("<p>x</p>")</script><b>t',
      repaired: '<body><p>a</p><script>document.write("<p>x</p>")</script><b>t'
    },
    {
      name: "does not read markup inside an open style as a tag",
      partial: '<style>.a::after{content:"<b"}',
      repaired: '<style>.a::after{content:"<b"}</style>'
    },
    {
      name: "closes an open title and textarea",
      partial: "<head><title>My pla",
      repaired: "<head><title>My pla</title>"
    },
    {
      name: "matches the script end tag regardless of case",
      partial: "<body><SCRIPT>a=1</Script><p>b",
      repaired: "<body><SCRIPT>a=1</Script><p>b"
    }
  ];

  it.each(cases)("$name", ({ partial, repaired }) => {
    expect(repairPartialHtml(partial)).toBe(repaired);
  });

  it("is idempotent", () => {
    for (const { partial } of cases) {
      const once = repairPartialHtml(partial);
      expect(repairPartialHtml(once)).toBe(once);
    }
  });
});

describe("hasVisiblePartialContent", () => {
  it("waits for the first body content of a document", () => {
    expect(hasVisiblePartialContent("<!doctype html><html><head><title>a</title>")).toBe(false);
    expect(hasVisiblePartialContent("<html><head></head><body>")).toBe(false);
    expect(hasVisiblePartialContent("<html><head></head><body>\n  ")).toBe(false);
    expect(hasVisiblePartialContent("<html><head></head><body><h1>Hi</h1>")).toBe(true);
    expect(hasVisiblePartialContent("<body><!-- only a note -->")).toBe(false);
  });

  it("shows a document without a body once the head is over, and a fragment from its first tag", () => {
    expect(hasVisiblePartialContent("<head><title>a</title></head>")).toBe(false);
    expect(hasVisiblePartialContent("<head></head><main>x</main>")).toBe(true);
    expect(hasVisiblePartialContent("plain words")).toBe(false);
    expect(hasVisiblePartialContent("<section>one</section>")).toBe(true);
  });
});
