import { describe, expect, it } from "vitest";

import { buildBundle, entrySource, type BundleEntry, type Toolchain } from "./bundle.js";
import { renderRequest } from "./samples.js";

const entry: BundleEntry = {
  key: "Button",
  file: "/work/src/Button.tsx",
  exportName: "Button",
  framework: "react"
};

describe("buildBundle", () => {
  const tool = (inputs: Record<string, unknown>, fail = false): Toolchain => ({
    nodePaths: ["/tools/node_modules"],
    esbuild: {
      build: async () => {
        if (fail) throw new Error("Could not resolve ./missing\nmore detail");
        return {
          outputFiles: [
            { path: "/work/.mokun-bundle/stdin.js", text: "var X={}" },
            { path: "/work/.mokun-bundle/stdin.css", text: ".a{}" }
          ],
          metafile: { inputs }
        };
      }
    }
  });

  it("returns the script and the stylesheet when every input is inside the source or the toolchain", async () => {
    const bundle = await buildBundle(
      tool({ "src/Button.tsx": {}, "../tools/node_modules/react/index.js": {} }),
      "/work",
      [entry],
      "Ns"
    );
    expect(bundle).toMatchObject({ js: "var X={}", css: ".a{}" });
  });

  it("refuses a bundle that read a file outside the source", async () => {
    const outside = await buildBundle(
      tool({ "src/Button.tsx": {}, "../../home/.ssh/key": {} }),
      "/work",
      [entry],
      "Ns"
    );
    expect(outside).toBeNull();
  });

  it("names the entries that do not bundle and keeps the others", async () => {
    let calls = 0;
    const flaky: Toolchain = {
      nodePaths: [],
      esbuild: {
        build: async (options) => {
          calls += 1;
          const contents = String((options.stdin as { contents: string }).contents);
          if (contents.includes("Broken.tsx")) throw new Error("Could not resolve ./gone");
          return { outputFiles: [{ path: "stdin.js", text: "ok" }], metafile: { inputs: {} } };
        }
      }
    };
    const bundle = await buildBundle(
      flaky,
      "/work",
      [entry, { ...entry, key: "Broken", file: "/work/src/Broken.tsx", exportName: "Broken" }],
      "Ns"
    );
    expect(bundle?.failed.get("Broken")).toBe("Could not resolve ./gone");
    expect(bundle?.failed.has("Button")).toBe(false);
    expect(calls).toBe(4);
    expect(await buildBundle(tool({}, true), "/work", [entry], "Ns")).toBeNull();
  });

  it("exposes each component by its key and a mount function", () => {
    const source = entrySource([entry, { ...entry, key: "Badge", exportName: "default" }]);
    expect(source).toContain('export const Badge = m1["default"];');
    expect(source).toContain("export function mount(");
    expect(source).toContain('import * as m0 from "/work/src/Button.tsx";');
  });
});

describe("renderRequest", () => {
  it("passes children and the required props by type, and one variant per value of the first union prop", () => {
    const request = renderRequest("Button", "Button", [
      { name: "tone", type: '"a" | "b"', required: true, values: ["a", "b"] },
      { name: "label", type: "string", required: true },
      { name: "count", type: "number", required: true },
      { name: "open", type: "boolean", required: true },
      { name: "rows", type: "string[]", required: true },
      { name: "onPick", type: "() => void", required: true },
      { name: "size", type: '"sm" | "lg"', required: false, values: ["sm", "lg"], default: '"sm"' }
    ]);
    expect(request.variants[0]).toEqual({
      label: null,
      props: { children: "Button", tone: "a", label: "label", count: 1, open: false, rows: [] }
    });
    // The first union prop varies; its first value is the base, so only the other one is added.
    expect(request.variants.map((variant) => variant.label)).toEqual([null, "tone=b"]);
  });

  it("skips the default value of the variant prop", () => {
    const request = renderRequest("Tag", "Tag", [
      {
        name: "kind",
        type: '"x" | "y" | "z"',
        required: false,
        values: ["x", "y", "z"],
        default: "'x'"
      }
    ]);
    expect(request.variants.map((variant) => variant.label)).toEqual([null, "kind=y", "kind=z"]);
  });
});
