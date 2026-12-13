import { describe, expect, it } from "vitest";
import { buildFontsReadme, parseFontIndex } from "./design-pack-fonts-readme.mjs";

const entry = (file, family, weight, style = "normal", extra = {}) => ({
  file,
  family,
  style,
  weight,
  ...extra
});

const ENTRIES = [
  entry("Sample-700.woff", "Sample Serif", "700"),
  entry("Sample-400i.woff", "Sample Serif", "400", "italic"),
  entry("Sample-400.woff", "Sample Serif", "400"),
  entry("Block-400.woff", "Block Sans", "400", "normal", { note: "subset" })
];

describe("fonts README", () => {
  it("lists one row per family with sorted weights and its files", () => {
    const readme = buildFontsReadme(ENTRIES);
    expect(readme).toContain(
      "| Sample Serif | 400, 400 italic, 700 | `Sample-400.woff`, `Sample-400i.woff`, `Sample-700.woff` |"
    );
    expect(readme).toContain("| Block Sans (CJK subset) | 400 | `Block-400.woff` |");
    expect(readme.indexOf("Block Sans")).toBeLessThan(readme.indexOf("Sample Serif"));
  });

  it("gives the copy line and an @font-face rule for a listed file", () => {
    const readme = buildFontsReadme(ENTRIES);
    expect(readme).toContain(
      "read_skill_file path=fonts/Block-400.woff to=artifacts/<name>/assets/fonts/Block-400.woff"
    );
    expect(readme).toContain('src: url("assets/fonts/Block-400.woff") format("woff");');
    expect(readme).toContain("fonts.googleapis.com");
  });

  it("rejects an index that is not a list of font entries", () => {
    expect(() => parseFontIndex('{"fonts":["Inter"]}')).toThrow(/index\.json/);
    expect(() => parseFontIndex("[]")).toThrow(/index\.json/);
    expect(() => parseFontIndex('[{"file":"A.woff"}]')).toThrow(/index\.json/);
    expect(parseFontIndex(JSON.stringify(ENTRIES))).toHaveLength(4);
  });
});
