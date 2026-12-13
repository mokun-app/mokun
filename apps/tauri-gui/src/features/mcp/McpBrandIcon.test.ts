import { describe, expect, it } from "vitest";
import { mcpIconDataUri, mcpInlineBrandSvg } from "./McpBrandIcon.js";

describe("mcpIconDataUri", () => {
  it("base64-encodes SVG so brand fill #hex survives WebView data URIs", () => {
    const svg = '<svg viewBox="0 0 24 24" fill="#181717"><path d="M0 0h24v24H0z"/></svg>';
    const uri = mcpIconDataUri(svg);
    expect(uri.startsWith("data:image/svg+xml;base64,")).toBe(true);
    const encoded = uri.slice("data:image/svg+xml;base64,".length);
    expect(atob(encoded)).toBe(svg);
  });
});

describe("mcpInlineBrandSvg", () => {
  it("forces fill-box sizing so inline marks match the 34×34 tile padding", () => {
    const out = mcpInlineBrandSvg(
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="#181717"><circle r="10"/></svg>'
    );
    expect(out).toContain('width="100%"');
    expect(out).toContain('height="100%"');
    expect(out).toContain('shape-rendering="geometricPrecision"');
    expect(out).not.toContain('width="24"');
    expect(out).toContain('viewBox="0 0 24 24"');
  });
});
