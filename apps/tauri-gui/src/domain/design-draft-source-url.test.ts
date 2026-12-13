import { describe, expect, it } from "vitest";

import { designDraftSourceUrl } from "./design-draft-source-url.js";

const STAGED = "mokun-design://localhost/abc/artifacts/a/index.html";

describe("designDraftSourceUrl", () => {
  it("asks the draft's own URL for its source, whatever revision it is on", () => {
    expect(designDraftSourceUrl(`${STAGED}?draft=1&rev=12&r=4`)).toBe(`${STAGED}?draft=1&source=1`);
    expect(designDraftSourceUrl(`${STAGED}?draft=1&rev=13&r=5`)).toBe(`${STAGED}?draft=1&source=1`);
  });

  it("has none for a page, an earlier version, or no frame", () => {
    expect(designDraftSourceUrl(`${STAGED}?r=1`)).toBeNull();
    expect(designDraftSourceUrl(`${STAGED}?version=run-1&r=2`)).toBeNull();
    expect(designDraftSourceUrl(null)).toBeNull();
  });
});
