import { describe, expect, it } from "vitest";

import { type DeckSpec, para, scheme, solid, sp } from "../fixtures/office/build-slide-deck.js";
import { convertDeck as convert } from "../fixtures/office/convert-slide.js";
import { probe } from "../fixtures/office/slide-probe.js";

const BAND = { x: 0, y: 0, cx: 12_192_000, cy: 300_000 };
const oneSlide = (shapes: string, extra: Partial<DeckSpec> = {}): DeckSpec => ({
  layouts: [{ name: "Title &amp; Content" }],
  slides: [{ layout: 1, shapes }],
  ...extra
});

describe("convertSlideToHtml: stage and frames", () => {
  it("writes a 1920 x 1080 section named after the layout and sizes boxes by the slide width", async () => {
    const { html, notes } = await convert(
      oneSlide(
        sp({
          name: "Card",
          box: { x: 1_219_200, y: 685_800, cx: 6_096_000, cy: 1_371_600 },
          fill: solid("2E7D6B")
        })
      )
    );
    expect(html.startsWith('<section data-slide data-layout="Title &amp; Content"')).toBe(true);
    expect(html).toContain("width:1920px;height:1080px");
    const card = probe(html, "Card");
    expect([card.px("left"), card.px("top"), card.px("width"), card.px("height")]).toEqual([
      192, 108, 960, 216
    ]);
    expect(card.style.background).toBe("#2e7d6b");
    expect(notes).toEqual([]);
  });

  it("centres a 4:3 slide at a uniform scale and says so", async () => {
    const { html, notes } = await convert(
      oneSlide(
        sp({
          name: "Corner",
          box: { x: 0, y: 0, cx: 914_400, cy: 914_400 },
          fill: solid("2E7D6B")
        }),
        {
          size: { cx: 9_144_000, cy: 6_858_000 }
        }
      )
    );
    const corner = probe(html, "Corner");
    expect(corner.px("left")).toBe(240);
    expect(corner.px("top")).toBe(0);
    expect(corner.px("width")).toBe(144);
    expect(notes).toEqual([
      "letterboxed 4:3: the slide is centred at a uniform scale on the 16:9 canvas"
    ]);
  });

  it("converts the same slide to the same markup every time", async () => {
    const spec = oneSlide(
      sp({
        name: "A",
        box: BAND,
        fill: '<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs></a:gsLst></a:gradFill>',
        ln: `<a:ln w="12700" cap="rnd"><a:prstDash val="dash"/>${solid("14202B")}</a:ln>`
      })
    );
    expect((await convert(spec)).html).toBe((await convert(spec)).html);
  });
});

describe("convertSlideToHtml: color tokens and fonts", () => {
  it("writes a color equal to a token as var(--token), a scheme color through the map, alpha as a mix", async () => {
    const { html } = await convert(
      oneSlide(
        sp({ name: "Token", box: BAND, fill: solid("D9480F") }) +
          sp({ name: "Scheme", box: BAND, fill: solid(scheme("accent1")) }) +
          sp({ name: "Plain", box: BAND, fill: solid("2E7D6B") }) +
          sp({
            name: "Ghost",
            box: BAND,
            fill: solid(scheme("accent1", '<a:alpha val="40000"/>'))
          }) +
          sp({
            name: "Dim",
            box: BAND,
            fill: solid(
              "2E7D6B".replace(
                "2E7D6B",
                '<a:srgbClr val="2E7D6B"><a:alpha val="50000"/></a:srgbClr>'
              )
            )
          })
      )
    );
    expect(probe(html, "Token").style.background).toBe("var(--accent)");
    expect(probe(html, "Scheme").style.background).toBe("var(--accent)");
    expect(probe(html, "Plain").style.background).toBe("#2e7d6b");
    expect(probe(html, "Ghost").style.background).toBe(
      "color-mix(in srgb, var(--accent) 40%, transparent)"
    );
    expect(probe(html, "Dim").style.background).toBe("rgba(46, 125, 107, 0.5)");
  });

  it("writes the theme fonts as the system's font variables when they are equal", async () => {
    const { html } = await convert(
      oneSlide(
        sp({
          name: "Head",
          box: BAND,
          paragraphs: para("Hello", { rPr: '<a:latin typeface="+mj-lt"/>' }) + para("World")
        })
      ),
      { fonts: { display: "Harbor Display", body: "harbor text" } }
    );
    const head = probe(html, "Head");
    expect(head.inner).toContain("font-family:var(--font-display, 'Harbor Display', sans-serif)");
    expect(head.inner).toContain("font-family:var(--font-body, 'Harbor Text', sans-serif)");
  });
});

describe("convertSlideToHtml: font fallback", () => {
  const run = (latin: string, text = "x") =>
    `<a:p><a:r><a:rPr lang="en-US">${latin}</a:rPr><a:t>${text}</a:t></a:r></a:p>`;

  it("ends every stack in a generic family chosen from pitchFamily's class, sans-serif without one", async () => {
    const faces: Array<[string, string, string]> = [
      ["Roman", '<a:latin typeface="Quay Serif" pitchFamily="18"/>', "'Quay Serif', serif"],
      ["Swiss", '<a:latin typeface="Quay Sans" pitchFamily="34"/>', "'Quay Sans', sans-serif"],
      ["Modern", '<a:latin typeface="Quay Mono" pitchFamily="49"/>', "'Quay Mono', monospace"],
      ["Script", '<a:latin typeface="Quay Hand" pitchFamily="66"/>', "'Quay Hand', cursive"],
      ["Deco", '<a:latin typeface="Quay Show" pitchFamily="82"/>', "'Quay Show', fantasy"],
      ["None", '<a:latin typeface="Quay Plain"/>', "'Quay Plain', sans-serif"],
      [
        "EastAsia",
        '<a:latin typeface="Quay Latin"/><a:ea typeface="Quay Kai" pitchFamily="18"/>',
        "'Quay Latin', serif"
      ]
    ];
    const { html } = await convert(
      oneSlide(
        faces.map(([name, latin]) => sp({ name, box: BAND, paragraphs: run(latin) })).join("")
      )
    );
    for (const [name, , expected] of faces) {
      expect(probe(html, name).inner).toContain(`font-family:${expected}`);
    }
  });

  it("takes a theme font's family class from the theme and keeps the name and generic inside the variable", async () => {
    const spec = oneSlide(
      sp({
        name: "Head",
        box: BAND,
        paragraphs:
          run('<a:latin typeface="+mj-lt"/>', "a") + run('<a:latin typeface="+mn-lt"/>', "b")
      }),
      {
        themeFonts: {
          major: '<a:latin typeface="Harbor Display" pitchFamily="18"/>',
          minor: '<a:latin typeface="Harbor Text" pitchFamily="34"/>'
        }
      }
    );
    const plain = probe((await convert(spec)).html, "Head").inner;
    expect(plain).toContain("font-family:'Harbor Display', serif");
    expect(plain).toContain("font-family:'Harbor Text', sans-serif");
    const system = probe(
      (await convert(spec, { fonts: { display: "Harbor Display", body: "Harbor Text" } })).html,
      "Head"
    ).inner;
    expect(system).toContain("font-family:var(--font-display, 'Harbor Display', serif)");
    expect(system).toContain("font-family:var(--font-body, 'Harbor Text', sans-serif)");
  });
});

describe("convertSlideToHtml: gradient text", () => {
  const gradient =
    '<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="D9480F"/></a:gs><a:gs pos="100000"><a:srgbClr val="F2C14E"/></a:gs></a:gsLst><a:lin ang="5400000"/></a:gradFill>';
  const spec = (runPr: string): DeckSpec => ({
    layouts: [
      {
        name: "Brand Title",
        shapes: sp({
          name: "Layout Title",
          ph: { type: "title" },
          lst: `<a:lvl1pPr><a:defRPr>${gradient}</a:defRPr></a:lvl1pPr>`,
          paragraphs: para("Prompt")
        })
      }
    ],
    slides: [
      {
        layout: 1,
        shapes: sp({
          name: "Title",
          ph: { type: "title" },
          paragraphs: `<a:p><a:r><a:rPr lang="en-US">${runPr}</a:rPr><a:t>Harbor review</a:t></a:r></a:p>`
        })
      }
    ]
  });

  it("paints text a layout placeholder fills with a gradient as a clipped background, color being its first stop", async () => {
    const title = probe((await convert(spec(""))).html, "Title").inner;
    expect(title).toContain(
      "color:var(--accent);background-image:linear-gradient(180deg, var(--accent) 0%, #f2c14e 100%);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent"
    );
  });

  it("lets a run's own solid color take the text out of the gradient again", async () => {
    const title = probe((await convert(spec(solid("2E7D6B")))).html, "Title").inner;
    expect(title).toContain(
      '<span style="color:#2e7d6b;background-image:none;-webkit-text-fill-color:currentcolor">Harbor review</span>'
    );
  });
});

describe("convertSlideToHtml: text inheritance", () => {
  const withTitle = (slideBox = "") =>
    oneSlide(
      sp({
        name: "Title",
        ph: { type: "title" },
        ...(slideBox ? {} : {}),
        paragraphs: para("Harbor review")
      }),
      {
        layouts: [{ name: "Title Only" }]
      }
    );

  it("takes a title's frame from the master and its look from the master's title style", async () => {
    const { html } = await convert(withTitle());
    const title = probe(html, "Title");
    expect([title.px("left"), title.px("top"), title.px("width"), title.px("height")]).toEqual([
      96, 62.99, 1728, 157.48
    ]);
    // 44 pt on the canvas is 88 px; bold, title color tx2 -> dk2, major font, 90 % line spacing.
    expect(title.inner).toContain("font-size:88px");
    expect(title.inner).toContain("font-weight:700");
    expect(title.inner).toContain("color:#23395b");
    expect(title.inner).toContain("font-family:'Harbor Display'");
    expect(title.inner).toContain("line-height:1.08");
    expect(title.style["justify-content"]).toBe("flex-start");
  });

  it("lets the layout placeholder move the frame and the shape's own list style win over both", async () => {
    const { html } = await convert({
      layouts: [
        {
          name: "Wide Title",
          shapes: sp({
            name: "Layout Title",
            ph: { type: "title" },
            box: { x: 0, y: 0, cx: 6_096_000, cy: 914_400 },
            bodyPr: 'anchor="ctr"',
            lst: '<a:lvl1pPr algn="ctr"><a:defRPr sz="3200"/></a:lvl1pPr>',
            paragraphs: para("Prompt")
          })
        }
      ],
      slides: [
        {
          layout: 1,
          shapes:
            sp({ name: "Title", ph: { type: "title" }, paragraphs: para("Harbor review") }) +
            sp({
              name: "Own",
              ph: { type: "title" },
              box: { x: 0, y: 2_000_000, cx: 6_096_000, cy: 914_400 },
              lst: '<a:lvl1pPr algn="r"/>',
              paragraphs: para("Right")
            })
        }
      ]
    });
    const title = probe(html, "Title");
    expect(title.px("width")).toBe(960);
    expect(title.style["justify-content"]).toBe("center");
    expect(title.inner).toContain("font-size:64px");
    expect(title.inner).toContain("text-align:center");
    expect(title.inner).toContain("font-weight:700");
    expect(probe(html, "Own").inner).toContain("text-align:right");
  });

  it("runs override the paragraph, which overrides the style; only differences are written on a run", async () => {
    const { html } = await convert(
      oneSlide(
        sp({
          name: "Mix",
          box: { x: 0, y: 0, cx: 6_096_000, cy: 914_400 },
          paragraphs:
            `<a:p><a:pPr algn="ctr"><a:lnSpc><a:spcPct val="150000"/></a:lnSpc><a:spcBef><a:spcPts val="600"/></a:spcBef></a:pPr><a:r><a:rPr b="1"/><a:t>Bold </a:t></a:r><a:r><a:rPr b="1" i="1" u="sng" cap="all" spc="200">${solid("2E7D6B")}</a:rPr><a:t>shout</a:t></a:r></a:p>` +
            `<a:p><a:pPr algn="just"/><a:r><a:rPr lang="en-US"/><a:t>Second</a:t></a:r><a:br/><a:r><a:rPr lang="en-US"/><a:t>line</a:t></a:r></a:p>`
        })
      )
    );
    const mix = probe(html, "Mix").inner;
    expect(mix).toContain("text-align:center;line-height:1.8");
    expect(mix).toContain("font-size:36px;font-family:'Harbor Text', sans-serif;color:var(--ink)");
    expect(mix).toContain('<span style="font-weight:700">Bold </span>');
    expect(mix).toContain(
      '<span style="font-weight:700;font-style:italic;color:#2e7d6b;text-decoration:underline;text-transform:uppercase;letter-spacing:4px">shout</span>'
    );
    expect(mix).toContain("text-align:justify");
    expect(mix).toContain("Second<br>line");
  });

  it("escapes markup in text and keeps spaces", async () => {
    const { html } = await convert(
      oneSlide(sp({ name: "T", box: BAND, paragraphs: para("a &amp; b &lt;c&gt;  d") }))
    );
    expect(probe(html, "T").inner).toContain("a &amp; b &lt;c&gt;  d");
  });

  it("writes a hyperlink as an anchor and drops one the export cannot keep", async () => {
    const { html, notes } = await convert({
      layouts: [{ name: "L" }],
      slides: [
        {
          layout: 1,
          rels: [
            ["rId6", "hyperlink", "https://example.com/harbor"],
            ["rId7", "hyperlink", "file:///etc/hosts"]
          ],
          shapes: sp({
            name: "Links",
            box: BAND,
            paragraphs:
              para("web", { rPr: '<a:hlinkClick r:id="rId6"/>' }) +
              para("file", { rPr: '<a:hlinkClick r:id="rId7"/>' })
          })
        }
      ]
    });
    const links = probe(html, "Links").inner;
    expect(links).toContain(
      '<a href="https://example.com/harbor"><span style="color:#0b6fb5;text-decoration:underline">web</span></a>'
    );
    expect(links).not.toContain("file:///");
    expect(notes).toEqual(["hyperlink-dropped: target is not a web, mail or phone address"]);
  });
});

describe("convertSlideToHtml: bullets", () => {
  it("writes inherited bullets as nested lists and auto-numbering as an ordered list", async () => {
    const { html } = await convert(
      oneSlide(
        sp({
          name: "Body",
          ph: { type: "body", idx: 1 },
          paragraphs:
            para("One") +
            para("Two", { pPr: 'lvl="1"' }) +
            para("Three") +
            para("Plain", { pPr: "<a:buNone/>" })
        }) +
          sp({
            name: "Steps",
            box: { x: 0, y: 3_000_000, cx: 5_000_000, cy: 1_500_000 },
            paragraphs:
              para("First", {
                pPr: '<a:buFont typeface="+mj-lt"/><a:buAutoNum type="alphaLcPeriod" startAt="3"/>'
              }) + para("Second", { pPr: '<a:buAutoNum type="alphaLcPeriod"/>' })
          })
      )
    );
    const body = probe(html, "Body").inner;
    expect(body.match(/<ul /g)).toHaveLength(2);
    expect(body).toContain("list-style-type:disc");
    expect(body).toContain("list-style-type:'– '");
    expect(body.indexOf("One")).toBeLessThan(body.indexOf("<ul", body.indexOf("One")));
    expect(body.indexOf("Plain")).toBeGreaterThan(body.indexOf("Three"));
    expect(body).toContain("padding-left:54px");
    const steps = probe(html, "Steps").inner;
    expect(steps).toContain('<ol start="3"');
    expect(steps).toContain("list-style-type:lower-alpha");
    expect(steps.match(/<li /g)).toHaveLength(2);
  });

  it("colors a marker apart from its text", async () => {
    const { html } = await convert(
      oneSlide(
        sp({
          name: "Marked",
          box: BAND,
          paragraphs: para("Item", {
            pPr: `<a:buClr><a:srgbClr val="D9480F"/></a:buClr><a:buChar char="&#8226;"/>`,
            rPr: solid("14202B")
          })
        })
      )
    );
    const marked = probe(html, "Marked").inner;
    expect(marked).toMatch(/<li style="[^"]*color:var\(--accent\)"/);
    expect(marked).toContain('<span style="color:var(--ink)">Item</span>');
  });
});
