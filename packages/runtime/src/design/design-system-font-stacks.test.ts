import { describe, expect, it } from "vitest";

import {
  designFontStack,
  hasLocalFontFace,
  localFontFaces,
  metricSubstitute,
  stackFamilies
} from "./design-system-font-stacks.js";
import { parseFontFaces } from "./design-system-tokens.js";

describe("metricSubstitute", () => {
  it("lists the five published metric-compatible pairs and guesses no other", () => {
    expect(
      ["Calibri", "Cambria", "Arial", "Times New Roman", "Courier New"].map(metricSubstitute)
    ).toEqual(["Carlito", "Caladea", "Arimo", "Tinos", "Cousine"]);
    expect(metricSubstitute("  CALIBRI ")).toBe("Carlito");
    expect(metricSubstitute("Segoe UI")).toBeUndefined();
    expect(metricSubstitute("Helvetica")).toBeUndefined();
  });
});

describe("designFontStack", () => {
  it("puts the open counterpart right after its proprietary family and ends in the generic", () => {
    expect(designFontStack(["Calibri", "Lora"], "sans-serif")).toBe(
      '"Calibri", "Carlito", "Lora", sans-serif'
    );
    expect(designFontStack(["Times New Roman"], "serif")).toBe('"Times New Roman", "Tinos", serif');
  });

  it("ends a family without a counterpart in its generic family, with nothing guessed", () => {
    expect(designFontStack(["Segoe UI"], "sans-serif")).toBe('"Segoe UI", sans-serif');
    expect(designFontStack([], "monospace")).toBe("monospace");
  });

  it("names a family once, whatever the case, even when the deck lists the stand-in itself", () => {
    expect(designFontStack(["Calibri", "carlito", "CALIBRI"], "sans-serif")).toBe(
      '"Calibri", "Carlito", sans-serif'
    );
  });
});

describe("stackFamilies", () => {
  it("lists the named families in order, without generics or odd names", () => {
    expect(
      stackFamilies(`"Calibri", Carlito, 'Open Sans', system-ui, sans-serif, url(evil)`)
    ).toEqual(["Calibri", "Carlito", "Open Sans"]);
  });
});

describe("localFontFaces", () => {
  it("declares the four styles of an installed family by their face names, with no file", () => {
    const css = localFontFaces("Calibri");
    expect(css.match(/@font-face/g)).toHaveLength(4);
    expect(css).toContain('src:local("Calibri"),local("Calibri Regular"),local("Calibri-Regular")');
    expect(css).toContain('font-weight:700;src:local("Calibri Bold"),local("Calibri-Bold")');
    expect(css).toContain(
      'font-style:italic;font-weight:700;src:local("Calibri Bold Italic"),local("Calibri-BoldItalic")'
    );
    expect(css).not.toContain("url(");
    // A stylesheet reader that wants files sees no font file in it.
    expect(parseFontFaces(css)).toEqual([]);
    expect(hasLocalFontFace(css, "Calibri")).toBe(true);
    expect(hasLocalFontFace(css, "Cambria")).toBe(false);
  });

  it("keeps a family name from leaving its string", () => {
    expect(localFontFaces('A"); } body { x: y')).not.toContain('"); }');
  });
});
