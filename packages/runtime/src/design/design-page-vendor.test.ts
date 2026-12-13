import { describe, expect, it } from "vitest";

import { vendorReferences, vendorSourceDirs, vendorSourcePaths } from "./design-page-vendor.js";

describe("shared page scripts", () => {
  it("finds the vendor/ files a page loads, once each, without query or traversal", () => {
    const html = `<script src="vendor/anime.umd.min.js?v=1"></script><script src='vendor/clip/lib/a.js'></script>
      <script src="vendor/anime.umd.min.js"></script><script src="vendor/../secret.js"></script><link href="vendor/x.css">`;
    expect(vendorReferences(html)).toEqual(["anime.umd.min.js", "clip/lib/a.js", "x.css"]);
  });

  it("looks in the skill's references/vendor folder, then at the skill root", () => {
    expect(vendorSourcePaths("clip/clip.js")).toEqual([
      "references/vendor/clip/clip.js",
      "clip/clip.js"
    ]);
    expect(vendorSourceDirs("/skills/design-animation")).toEqual([
      "/skills/design-animation/references/vendor",
      "/skills/design-animation"
    ]);
  });
});
