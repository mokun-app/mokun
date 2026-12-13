import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { readBundleInstallPolicy } from "./lib/bundle-dep-registry.mjs";

describe("readBundleInstallPolicy", () => {
  it("carries the root overrides and install-script approvals", () => {
    const root = makeTempDirSync("mokun-install-policy-");
    writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({
        overrides: { "zip-reader": "2.1.1" },
        allowScripts: { "term-addon@1.0.0": true, "ads-banner": false }
      })
    );
    expect(readBundleInstallPolicy(root)).toEqual({
      overrides: { "zip-reader": "2.1.1" },
      allowScripts: { "term-addon@1.0.0": true, "ads-banner": false }
    });
  });

  it("is empty when the root declares neither", () => {
    const root = makeTempDirSync("mokun-install-policy-");
    writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "demo" }));
    expect(readBundleInstallPolicy(root)).toEqual({ overrides: {}, allowScripts: {} });
  });
});
