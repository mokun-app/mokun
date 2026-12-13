import { describe, expect, it } from "vitest";

import { fillSlots } from "./slot-fill.js";

const SNIPPET = [
  '<section data-component="Title and content" style="width:1280px">',
  '  <h1 style="margin:0" data-slot="t1">Harbor&#x200B;Light review</h1>',
  '  <ul><li data-slot="t2">First <b>point</b><br>second line</li><li data-slot="t3">Third</li></ul>',
  '  <img data-slot="img1" src="design-system/assets/pier.png" alt="Pier">',
  '  <div data-image-slot data-slot="img2" role="img" style="left:10px"></div>',
  '  <table data-slot="tbl1"><tr><td>Pier</td></tr></table>',
  '  <script type="application/json" data-mokun-chart-data data-slot="chart1">{"a":1}</script>',
  "</section>"
].join("\n");

const fill = (slots: Record<string, string>, source = SNIPPET) =>
  fillSlots(source, slots, '"kit/title.html"');

function filled(slots: Record<string, string>, source = SNIPPET): string {
  const result = fill(slots, source);
  if (!result.ok) throw new Error(result.error);
  return result.text;
}

describe("fillSlots", () => {
  it("replaces an element's content and keeps every other byte, the slot attribute included", () => {
    const text = filled({ t3: "Fourth <i>point</i>" });
    expect(text).toBe(SNIPPET.replace(">Third<", ">Fourth <i>point</i><"));
    expect(text).toContain('data-slot="t3"');
  });

  it("replaces mixed content up to the matching close, nested tags included", () => {
    expect(filled({ t2: "Only" })).toContain('<li data-slot="t2">Only</li><li data-slot="t3">');
  });

  it("empties an element on an empty value", () => {
    expect(filled({ t1: "" })).toContain('<h1 style="margin:0" data-slot="t1"></h1>');
  });

  it("sets the src of a void element and escapes the quote of the attribute", () => {
    const text = filled({ img1: 'design-system/assets/a&b"c.png' });
    expect(text).toContain(
      '<img data-slot="img1" src="design-system/assets/a&amp;b&quot;c.png" alt="Pier">'
    );
  });

  it("fills an empty image slot like any element with content", () => {
    expect(filled({ img2: '<img src="x.png" alt="">' })).toContain(
      'style="left:10px"><img src="x.png" alt=""></div>'
    );
  });

  it("fills a table and the raw text of a chart script", () => {
    const text = filled({ tbl1: "<tr><td>Berths</td></tr>", chart1: '{"b":2}' });
    expect(text).toContain('<table data-slot="tbl1"><tr><td>Berths</td></tr></table>');
    expect(text).toContain('data-slot="chart1">{"b":2}</script>');
  });

  it("fills several slots in one call and leaves the unnamed ones as they are", () => {
    const text = filled({ t1: "A", t3: "C" });
    expect(text).toContain('data-slot="t1">A</h1>');
    expect(text).toContain('data-slot="t2">First <b>point</b><br>second line</li>');
    expect(text).toContain('data-slot="t3">C</li>');
  });

  it("returns the snippet itself for no slots", () => {
    expect(filled({})).toBe(SNIPPET);
  });

  it("fails on an unknown id and lists the snippet's ids", () => {
    const result = fill({ t9: "x", t1: "y" });
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? "" : result.error).toContain('"t9" is not a slot of "kit/title.html"');
    expect(result.ok ? "" : result.error).toContain(
      'Slots of "kit/title.html": t1, t2, t3, img1, img2, tbl1, chart1.'
    );
  });

  it("fails on an id the snippet carries twice", () => {
    const twice = `${SNIPPET}\n${SNIPPET}`;
    const result = fill({ t1: "x" }, twice);
    expect(result.ok ? "" : result.error).toContain('"t1" appears 2 times in "kit/title.html"');
  });

  it("fails on a slot inside a slot that is filled too", () => {
    const nested = '<div data-slot="t1"><p data-slot="t2">x</p></div>';
    const result = fill({ t1: "a", t2: "b" }, nested);
    expect(result.ok ? "" : result.error).toContain('"t2" lies inside "t1"');
    expect(filled({ t2: "b" }, nested)).toBe('<div data-slot="t1"><p data-slot="t2">b</p></div>');
  });

  it("fails on a void element without a quoted src and on a script value that closes the script", () => {
    expect(fill({ a: "x" }, '<img data-slot="a" src=x.png>').ok).toBe(false);
    expect(fill({ a: "x" }, '<img data-slot="a">').ok).toBe(false);
    expect(fill({ chart1: '{"a":"</script>"}' }).ok).toBe(false);
  });

  it("keeps the deck's earlier text out of reach: two copies fill independently", () => {
    const deck = filled({ t1: "One" }) + "\n" + filled({ t1: "Two" });
    expect(deck).toContain('data-slot="t1">One</h1>');
    expect(deck).toContain('data-slot="t1">Two</h1>');
  });
});

describe("fillSlots: an icon box", () => {
  const MASK = "center/contain no-repeat";
  const ICON = `<div data-icon="anchor" data-slot="icon1" role="img" aria-label="Anchor" style="left:10px;top:20px;color:var(--accent);background:currentColor;-webkit-mask:url(design-system/assets/icons/anchor.svg) ${MASK};mask:url(design-system/assets/icons/anchor.svg) ${MASK}"></div>`;

  it("sets the file of every mask url, prefixed or not, and changes nothing else", () => {
    const text = filled({ icon1: "design-system/assets/icons/ship.svg" }, ICON);
    expect(text).toBe(ICON.replaceAll("anchor.svg", "ship.svg"));
    expect(text).toContain("color:var(--accent);background:currentColor;");
  });

  it("keeps a quoted url quoted the way it was, whichever quote that is", () => {
    const single = `<div data-slot="a" style="mask-image:url('a.svg');width:4px"> </div>`;
    expect(filled({ a: "c.svg" }, single)).toBe(
      `<div data-slot="a" style="mask-image:url('c.svg');width:4px"> </div>`
    );
    const double = `<div data-slot="a" style='-webkit-mask-image: url( "b.svg" );width:4px'></div>`;
    expect(filled({ a: "c.svg" }, double)).toBe(
      `<div data-slot="a" style='-webkit-mask-image: url("c.svg");width:4px'></div>`
    );
  });

  it("escapes the file for the css url and for the attribute's quote", () => {
    const text = filled({ icon1: 'my icons/a)b"c&d.svg' }, ICON);
    expect(text).toContain(
      "-webkit-mask:url('my icons/a)b&quot;c&amp;d.svg') center/contain no-repeat;mask:url('my icons/a)b&quot;c&amp;d.svg')"
    );
    const quoted = `<div data-slot="i" style='mask:url("x.svg")'></div>`;
    expect(filled({ i: 'a"b.svg' }, quoted)).toBe(
      `<div data-slot="i" style='mask:url("a\\"b.svg")'></div>`
    );
    const bare = `<div data-slot="i" style='mask:url(x.svg)'></div>`;
    expect(filled({ i: "it's.svg" }, bare)).toBe(
      `<div data-slot="i" style='mask:url(&#39;it\\&#39;s.svg&#39;)'></div>`
    );
  });

  it("fills an empty element without a mask url, or one with content, as content", () => {
    const plain = '<div data-slot="a" style="mask:none;left:1px"></div>';
    expect(filled({ a: "<b>x</b>" }, plain)).toBe(
      '<div data-slot="a" style="mask:none;left:1px"><b>x</b></div>'
    );
    const full = '<div data-slot="a" style="mask:url(x.svg)"><i>y</i></div>';
    expect(filled({ a: "z" }, full)).toBe('<div data-slot="a" style="mask:url(x.svg)">z</div>');
  });
});
