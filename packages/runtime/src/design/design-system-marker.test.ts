import { describe, expect, it } from "vitest";

import {
  DESIGN_SYSTEM_MARKER,
  withSystemMarker,
  withSystemMarkerInFiles
} from "./design-system-marker.js";
import { renderDesignTokensCss, parseDesignTokens } from "./design-system-tokens.js";

const MARKER = `${DESIGN_SYSTEM_MARKER}:;`;

describe("withSystemMarker", () => {
  it("declares the empty marker in the first top-level :root rule", () => {
    expect(withSystemMarker(":root{--bg:#fff}")).toBe(`:root{${MARKER}--bg:#fff}`);
    expect(withSystemMarker("html {\n  --bg: #fff;\n}")).toBe(
      `html {\n  ${MARKER}\n  --bg: #fff;\n}`
    );
  });

  it("skips a :root rule inside a group rule or a comment and takes the next top-level one", () => {
    const css =
      "/* :root { } */\n@media (min-width: 1px) { :root { --bg: #000; } }\n:root{--fg:#111}";
    expect(withSystemMarker(css)).toBe(css.replace(":root{--fg", `:root{${MARKER}--fg`));
  });

  it("adds a :root rule after the preamble when the sheet has no plain :root rule", () => {
    const css =
      '/* tokens { } */\n@charset "utf-8";\n@import url(a.css);\n@layer base;\n[data-theme="dark"]{--fg:#111}';
    const out = withSystemMarker(css);
    expect(out).toBe(css.replace("[data-theme", `:root{${MARKER}}\n[data-theme`));
  });

  it("is idempotent and leaves a stylesheet without roles alone", () => {
    const once = withSystemMarker("/* c */\n:root{--accent:#06f}");
    expect(withSystemMarker(once)).toBe(once);
    const plain = ".card{color:red}\n@font-face{font-family:x;src:url(x.woff)}";
    expect(withSystemMarker(plain)).toBe(plain);
    const own = ":root{--design-system: ;--bg:#fff}";
    expect(withSystemMarker(own)).toBe(own);
  });

  it("does not take a property that merely ends in a role name for a role", () => {
    const css = ":root{--brand-bg:#fff}";
    expect(withSystemMarker(css)).toBe(css);
  });
});

describe("withSystemMarkerInFiles", () => {
  it("marks stylesheets that define roles and keeps every other file's bytes", () => {
    const text = new TextEncoder();
    const other = text.encode(".a{color:red}");
    const binary = new Uint8Array([1, 2, 3]);
    const files = new Map([
      ["tokens.css", text.encode(":root{--bg:#fff}")],
      ["components.css", other],
      ["logo.png", binary]
    ]);
    const out = withSystemMarkerInFiles(files);
    expect(new TextDecoder().decode(out.get("tokens.css"))).toBe(`:root{${MARKER}--bg:#fff}`);
    expect(out.get("components.css")).toBe(other);
    expect(out.get("logo.png")).toBe(binary);
  });
});

describe("the token writer", () => {
  it("declares the marker in the stylesheet it renders", () => {
    const css = renderDesignTokensCss(
      parseDesignTokens({
        color: { themes: [{ id: "light", name: "Light" }], tokens: [{ name: "bg", value: "#fff" }] }
      })
    );
    expect(css).toContain(MARKER);
  });
});
