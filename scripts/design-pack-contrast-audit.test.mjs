import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { vendorFile } from "./design-pack-contrast-audit.mjs";

describe("audit server: vendor/ scripts of a template page", () => {
  const stage = makeTempDirSync("audit-vendor-");
  const skill = path.join(stage, "design-pack", "skills", "film");
  const put = (file, text) => {
    mkdirSync(path.dirname(path.join(skill, file)), { recursive: true });
    writeFileSync(path.join(skill, file), text);
  };
  put("templates/clip/example.html", "<html></html>");
  put("templates/clip/vendor/own.js", "own");
  put("references/vendor/kit.js", "kit");
  put("clip/engine.js", "engine");
  const url = (rest) => `/design-pack/skills/film/templates/clip/vendor/${rest}`;

  it("resolves a shared script from the skill's references/vendor folder, then from the skill root", () => {
    expect(vendorFile(stage, url("kit.js"))).toBe(path.join(skill, "references/vendor/kit.js"));
    expect(vendorFile(stage, url("clip/engine.js"))).toBe(path.join(skill, "clip/engine.js"));
  });

  it("prefers a file in the template folder, and does not look past the template for a missing one", () => {
    expect(vendorFile(stage, url("own.js"))).toBe(path.join(skill, "templates/clip/vendor/own.js"));
    const missing = vendorFile(stage, url("nope.js"));
    expect(missing).toBe(path.join(stage, url("nope.js")));
    expect(vendorFile(stage, url("../kit.js"))).not.toContain("references/vendor");
  });
});
