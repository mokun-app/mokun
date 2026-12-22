import { describe, expect, it } from "vitest";
import { displaySvg, naturalSize, standaloneSvg } from "./diagram-svg.js";

const MERMAID_ROOT =
  '<svg id="mokun-mermaid-1" width="100%" xmlns="http://www.w3.org/2000/svg" class="flowchart" style="max-width: 1946px;" viewBox="0 0 1946 160" role="graphics-document document" aria-roledescription="flowchart-v2"><g><rect width="5"/></g></svg>';

/** Mermaid 13 shape: the root style carries the colour variables every element reads. */
const THEMED_ROOT =
  '<svg id="mokun-mermaid-2" viewBox="0 0 196 280" width="100%" style="max-width:196px;--_ff:var(--mermaid-fontFamily,Arimo, &quot;Liberation Sans&quot;, sans-serif);--_p:var(--mermaid-primaryColor,#eeeeee);--_mb:var(--mermaid-mainBkg,var(--_p))"><rect fill="var(--_mb)"/></svg>';

describe("naturalSize", () => {
  it("reads the viewBox of Mermaid output, not its 100 percent width", () => {
    expect(naturalSize(MERMAID_ROOT)).toEqual({ width: 1946, height: 160 });
  });

  it("accepts comma separated and offset viewBoxes", () => {
    expect(naturalSize('<svg viewBox="-8,-8,1058.5,612"><g/></svg>')).toEqual({
      width: 1058.5,
      height: 612
    });
  });

  it("falls back to pixel width and height, never to percentages", () => {
    expect(naturalSize('<svg width="320" height="180"><g/></svg>')).toEqual({
      width: 320,
      height: 180
    });
    expect(naturalSize('<svg width="100%" height="100%"><g/></svg>')).toBeNull();
    expect(naturalSize("<div>no svg</div>")).toBeNull();
  });
});

describe("displaySvg", () => {
  it("drops the percent width and max-width and fills its box", () => {
    const out = displaySvg(MERMAID_ROOT);
    const root = out.slice(0, out.indexOf(">") + 1);
    expect(root).not.toContain("max-width");
    expect(root.match(/width=/g)).toHaveLength(1);
    expect(root).toContain('width="100%" height="100%" style="display:block"');
    expect(root).toContain('viewBox="0 0 1946 160"');
    expect(out).toContain('<g><rect width="5"/></g>');
  });

  it("keeps the root's custom properties beside its own box style", () => {
    const out = displaySvg(THEMED_ROOT);
    const root = out.slice(0, out.indexOf("><") + 1);
    expect(root).not.toContain("max-width");
    expect(root).toContain('style="display:block;--_ff:var(--mermaid-fontFamily,Arimo, &quot;');
    expect(root).toContain('--_mb:var(--mermaid-mainBkg,var(--_p))"');
  });

  it("leaves child elements' own width and style attributes alone", () => {
    const out = displaySvg('<svg viewBox="0 0 10 10"><rect width="5" style="fill:red"/></svg>');
    expect(out).toContain('<rect width="5" style="fill:red"/>');
  });
});

describe("standaloneSvg", () => {
  it("pins the natural pixel size and keeps the namespace", () => {
    const out = standaloneSvg(MERMAID_ROOT, { width: 1946, height: 160 });
    const root = out.slice(0, out.indexOf(">") + 1);
    expect(root).toContain('width="1946" height="160"');
    expect(root).not.toContain("max-width");
    expect(root.match(/xmlns=/g)).toHaveLength(1);
  });

  it("keeps the colour variables an exported file needs", () => {
    const out = standaloneSvg(displaySvg(THEMED_ROOT), { width: 196, height: 280 });
    const root = out.slice(0, out.indexOf("><") + 1);
    expect(root).toContain('width="196" height="280"');
    expect(root).not.toContain("display:block");
    expect(root).toContain("--_p:var(--mermaid-primaryColor,#eeeeee)");
  });

  it("adds the namespace when the sanitizer dropped it", () => {
    const out = standaloneSvg('<svg viewBox="0 0 4 3"><g/></svg>', { width: 4, height: 3 });
    expect(out.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
  });
});
