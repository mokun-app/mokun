import { describe, expect, it } from "vitest";

import {
  cssQuoted,
  parseDesignTokens,
  parseDesignTokensCss,
  renderDesignTokensCss
} from "./design-system-tokens.js";
import { renderFigTokensCss } from "./fig-design-system-files.js";
import type { FigDesignSystem } from "./fig-design-system.js";

const HOSTILE_FAMILY = 'Evil"}\n:root{--injected:1}\r\n/* \\ </style><b>';

describe("cssQuoted", () => {
  it("keeps quotes, backslashes, line breaks and markup inside the string", () => {
    const quoted = cssQuoted(HOSTILE_FAMILY);
    expect(quoted.startsWith('"')).toBe(true);
    expect(quoted.endsWith('"')).toBe(true);
    const inner = quoted.slice(1, -1);
    expect(inner).not.toMatch(/["\n\r<>]/);
    // Every backslash starts a hex escape, so none can escape the closing quote.
    expect(inner.replace(/\\[0-9a-f]+ /g, "")).not.toContain("\\");
    expect(cssQuoted("Inter Tight")).toBe('"Inter Tight"');
  });
});

describe("generated token stylesheets", () => {
  it("keeps hostile font families and file names inside their @font-face strings", () => {
    const parsed = parseDesignTokens({
      color: { themes: [{ id: "light", name: "Light" }], tokens: [{ name: "bg", value: "#fff" }] },
      type: {
        fonts: [{ family: HOSTILE_FAMILY, weight: "400", file: 'fonts/a"){}.woff2' }]
      }
    });
    const css = renderDesignTokensCss(parsed)!;
    const face = css.split("\n").find((line) => line.startsWith("@font-face"))!;
    expect(face).toBeDefined();
    expect(
      face.match(
        /^@font-face\{font-family:"[^"]*";src:url\("[^"]*"\) format\("woff2"\);font-weight:400;font-display:swap\}$/
      )
    ).not.toBeNull();
    const rootBlocks = parseDesignTokensCss(css).filter((block) => block.path.join() === ":root");
    expect(rootBlocks).toHaveLength(1);
  });

  it("drops token values that contain line breaks or comment openers", () => {
    const parsed = parseDesignTokens({
      color: {
        themes: [{ id: "light", name: "Light" }],
        tokens: [
          { name: "ok", value: "#112233" },
          { name: "multiline", value: "red\n}" },
          { name: "comment", value: "blue /* open" }
        ]
      }
    });
    const css = renderDesignTokensCss(parsed)!;
    expect(css).toContain("--ok: #112233;");
    expect(css).not.toContain("--multiline");
    expect(css).not.toContain("--comment");
  });

  it("quotes the font stack a Figma file's family name feeds into", () => {
    const system = {
      title: "Evil */:root{--injected:1}/* x **//",
      pages: [],
      components: [],
      modes: [],
      colors: [],
      numbers: [],
      textStyles: [],
      shadows: [],
      grid: null,
      radii: [],
      spacing: [],
      roles: {},
      fonts: { body: HOSTILE_FAMILY, families: [] },
      images: [],
      thumbnail: null,
      chart: []
    } as unknown as FigDesignSystem;
    const css = renderFigTokensCss(system);
    const blocks = parseDesignTokensCss(css);
    expect(blocks.flatMap((block) => [...block.vars.keys()])).toEqual(["font-body"]);
    const bodyLine = css.split("\n").find((line) => line.includes("--font-body"))!;
    expect(bodyLine.endsWith(", system-ui, sans-serif;")).toBe(true);
    expect(bodyLine).not.toMatch(/[\r]/);
  });
});
