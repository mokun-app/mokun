import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { codeComponentFiles } from "./design-system-code-components.js";
import { componentListingLines } from "./design-system-component-listing.js";
import { readDesignSystemComponents } from "./design-system-component-summary.js";
import { flowKitFindings } from "./design-page-kit-flow.js";
import { writeReactLibrary } from "./fixtures/react-library/build.js";

/** The importer's files laid out as a system's `design-system/` folder. */
async function system(): Promise<string> {
  const root = makeTempDirSync("mokun-flow-library-");
  writeReactLibrary(root);
  const out = (await codeComponentFiles({ root, toolchain: null }))!;
  const dir = makeTempDirSync("mokun-flow-system-");
  for (const [rel, bytes] of out.files) {
    const target = path.join(dir, ...rel.split("/"));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  return dir;
}

describe("the notice's component listing for a system built from code", () => {
  it("lists each component by section with its props", async () => {
    const dir = await system();
    const components = readDesignSystemComponents(dir)!;
    const lines = componentListingLines(components, "components.json");
    expect(lines[0]).toContain("snippet components/<id>.html");
    const body = lines.slice(1).join("\n");
    expect(body).toContain("button (props variant, size, disabled, children)");
    expect(body).toContain("badge (props tone)");
    expect(body).toMatch(/card \(props title, children\)/);
  });
});

describe("flowKitFindings", () => {
  it("is silent for a system without code components (a sample deck is no kit for a web page)", () => {
    const dir = makeTempDirSync("mokun-flow-empty-");
    expect(flowKitFindings("<html><body><p>hi</p></body></html>", dir)).toBeNull();
  });

  it("reports a page that takes none of the code components and accepts one that does", async () => {
    const dir = await system();
    const plain = flowKitFindings(
      '<html><body><button class="my-own-button">Go</button></body></html>',
      dir
    );
    expect(plain).toHaveLength(1);
    expect(plain![0]).toMatch(/no element is built from one of the system's 7 code components/);
    const built = flowKitFindings(
      '<html><body><main><button class="btn" data-component="button">Go</button></main></body></html>',
      dir
    );
    expect(built).toEqual([]);
    // A mark that names no component of the system does not count.
    expect(
      flowKitFindings('<html><body><b data-component="not-ours">x</b></body></html>', dir)
    ).toHaveLength(1);
  });

  it("points to the bundle when the system has one", async () => {
    const dir = await system();
    mkdirSync(path.join(dir, "components"), { recursive: true });
    writeFileSync(path.join(dir, "components", "bundle.js"), "window.X = {};");
    expect(flowKitFindings("<html><body></body></html>", dir)![0]).toContain(
      "components/bundle.js"
    );
  });
});
