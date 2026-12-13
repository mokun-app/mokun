import { describe, expect, it } from "vitest";

import { rIdPattern } from "./pptx-ops.js";

describe("rIdPattern", () => {
  it("matches the id literally, not as a regular expression", () => {
    const tag = (id: string) => `<p:sldId id="256" r:id="${id}"/>`;
    const re = new RegExp(`<p:sldId\\b[^>]*r:id="${rIdPattern("rId.+")}"[^>]*/>`);
    expect(re.test(tag("rId.+"))).toBe(true);
    expect(re.test(tag("rId7"))).toBe(false);
  });

  it("follows the XML escaping of the raw text", () => {
    const re = new RegExp(`r:id="${rIdPattern('a"b&c')}"`);
    expect(re.test('r:id="a&quot;b&amp;c"')).toBe(true);
  });
});
