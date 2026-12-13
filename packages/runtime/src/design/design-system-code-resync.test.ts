import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { Toolchain } from "./code-components/bundle.js";
import type { RenderInput, RenderedComponent } from "./code-components/render.js";
import { codeComponentFiles } from "./design-system-code-components.js";
import {
  changedTokens,
  codeComponentHashes,
  designSystemSourceHash,
  resyncCodeComponents,
  systemTokenValues
} from "./design-system-code-resync.js";
import { writeReactLibrary } from "./fixtures/react-library/build.js";

/** A bundler that always builds: the render page is faked too, so no browser or esbuild runs. */
const bundler = (marker: string): Toolchain => ({
  nodePaths: [],
  esbuild: {
    build: async () => ({
      outputFiles: [
        { path: "mokun-components.js", text: `var Ns={/*${marker}*/}` },
        { path: "mokun-components.css", text: ".x{}" }
      ],
      metafile: { inputs: {} }
    })
  }
});

/** Every requested component renders as a button element; the keys asked for are recorded. */
function browser(asked: string[][], run = "later") {
  return async (input: RenderInput): Promise<Map<string, RenderedComponent>> => {
    asked.push(input.requests.map((request) => request.key));
    return new Map(
      input.requests.map((request) => [
        request.key,
        {
          variants: [
            {
              label: null,
              html: `<div class="${request.key.toLowerCase()}" data-run="${run}">x</div>`
            }
          ],
          picture: new Uint8Array([1, 2, 3])
        }
      ])
    );
  };
}

const read = (file: string) => readFileSync(file, "utf8");

/** A codebase and a design-system folder holding its components, rendered or described. */
async function setup(options: { rendered: boolean }) {
  const root = makeTempDirSync("mokun-resync-source-");
  writeReactLibrary(root);
  const systemDir = path.join(makeTempDirSync("mokun-resync-design-"), "design-system");
  const imported = await codeComponentFiles({
    root,
    toolchain: options.rendered ? bundler("first") : null,
    ...(options.rendered ? { render: browser([], "first") } : {})
  });
  for (const [rel, bytes] of imported!.files) {
    const file = path.join(systemDir, ...rel.split("/"));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
  return { root, systemDir, hashes: codeComponentHashes(systemDir, [root]) };
}

const base = { pending: [], limit: 8 };

describe("resyncCodeComponents", () => {
  it("finds nothing changed when the sources are as they were built", async () => {
    const { root, systemDir, hashes } = await setup({ rendered: false });
    const result = await resyncCodeComponents({ ...base, systemDir, roots: [root], hashes });
    expect(result).toMatchObject({ changed: [], rebuilt: [], pending: [], tokens: [] });
    expect(result.hashes).toEqual(hashes);
  });

  it("rebuilds only the component whose source changed", async () => {
    const { root, systemDir, hashes } = await setup({ rendered: true });
    const badgeBefore = read(path.join(systemDir, "components", "badge.html"));
    const buttonBefore = read(path.join(systemDir, "components", "button.html"));
    writeFileSync(
      path.join(root, "src", "components", "Badge.tsx"),
      `export default function Badge({ tone }: { tone: "info" | "warn" }) {
  return <strong className={"badge badge--" + tone} role="status">Badge</strong>;
}
`
    );
    const asked: string[][] = [];

    const result = await resyncCodeComponents({
      ...base,
      systemDir,
      roots: [root],
      hashes,
      toolchain: bundler("second"),
      render: browser(asked)
    });

    expect(result.changed).toEqual(["badge"]);
    expect(result.rebuilt).toEqual(["badge"]);
    // One render for one component; the rest of the catalog is only bundled.
    expect(asked).toEqual([["Badge"]]);
    expect(read(path.join(systemDir, "components", "badge.html"))).not.toBe(badgeBefore);
    expect(read(path.join(systemDir, "components", "button.html"))).toBe(buttonBefore);
    // The bundle covers every component again, and the catalog keeps its other entries.
    expect(read(path.join(systemDir, "components", "bundle.js"))).toContain("second");
    const catalog = JSON.parse(read(path.join(systemDir, "components.json"))) as Array<{
      id: string;
    }>;
    expect(catalog.map((entry) => entry.id).sort()).toEqual(
      ["badge", "broken", "button", "card", "card-footer", "crashy", "spinner"].sort()
    );
    // The new build is the baseline: a second run finds nothing.
    const again = await resyncCodeComponents({
      ...base,
      systemDir,
      roots: [root],
      hashes: result.hashes,
      toolchain: bundler("second"),
      render: browser(asked)
    });
    expect(again).toMatchObject({ changed: [], rebuilt: [] });
  });

  it("keeps a rendered snippet when only a description is possible, and tries again later", async () => {
    const { root, systemDir, hashes } = await setup({ rendered: true });
    const before = read(path.join(systemDir, "components", "button.html"));
    writeFileSync(
      path.join(root, "src", "components", "Button.tsx"),
      read(path.join(root, "src", "components", "Button.tsx")).replace('"btn"', '"btn btn--new"')
    );

    const noBrowser = await resyncCodeComponents({
      ...base,
      systemDir,
      roots: [root],
      hashes,
      toolchain: null
    });
    expect(noBrowser).toMatchObject({ changed: ["button"], rebuilt: [], pending: ["button"] });
    expect(read(path.join(systemDir, "components", "button.html"))).toBe(before);

    // Flagged once; the next run rebuilds it from the pending list, not as a new change.
    const later = await resyncCodeComponents({
      ...base,
      systemDir,
      roots: [root],
      hashes: noBrowser.hashes,
      pending: noBrowser.pending,
      toolchain: bundler("third"),
      render: browser([])
    });
    expect(later).toMatchObject({ changed: [], rebuilt: ["button"], pending: [] });
    expect(read(path.join(systemDir, "components", "button.html"))).not.toBe(before);
  });

  it("rebuilds at most `limit` components per run and leaves the rest pending", async () => {
    const { root, systemDir, hashes } = await setup({ rendered: false });
    for (const name of ["Badge", "Spinner"]) {
      const dir = name === "Spinner" ? "internal" : "components";
      const file = path.join(root, "src", dir, `${name}.tsx`);
      writeFileSync(file, `${read(file)}\n// edited\n`);
    }
    const result = await resyncCodeComponents({
      ...base,
      limit: 1,
      systemDir,
      roots: [root],
      hashes,
      toolchain: null
    });
    expect(result.changed.sort()).toEqual(["badge", "spinner"]);
    expect(result.rebuilt).toHaveLength(1);
    expect(result.pending).toHaveLength(1);
  });

  it("reports a component whose source is gone and writes nothing for it", async () => {
    const { root, systemDir, hashes } = await setup({ rendered: false });
    const before = read(path.join(systemDir, "components", "spinner.html"));
    rmSync(path.join(root, "src", "internal", "Spinner.tsx"));
    const result = await resyncCodeComponents({ ...base, systemDir, roots: [root], hashes });
    expect(result).toMatchObject({ changed: ["spinner"], rebuilt: [], pending: [] });
    expect(read(path.join(systemDir, "components", "spinner.html"))).toBe(before);
  });

  it("refreshes tokens.json and names the tokens whose value changed", async () => {
    const { root, systemDir, hashes } = await setup({ rendered: false });
    const sheet = path.join(root, "src", "tokens.css");
    writeFileSync(sheet, read(sheet).replace("--accent: #2457d6", "--accent: #d62457"));
    const result = await resyncCodeComponents({
      ...base,
      systemDir,
      roots: [root],
      hashes,
      refreshTokens: true
    });
    expect(result.tokens).toEqual(["accent"]);
    expect(read(path.join(systemDir, "tokens.json"))).toContain("#d62457");
    expect(result.changed).toEqual([]);
  });

  it("does nothing for a catalog without code components or a codebase that does not hold them", async () => {
    const { systemDir, hashes } = await setup({ rendered: false });
    const elsewhere = makeTempDirSync("mokun-resync-elsewhere-");
    expect(await resyncCodeComponents({ ...base, systemDir, roots: [elsewhere], hashes })).toEqual({
      changed: [],
      rebuilt: [],
      pending: [],
      hashes,
      tokens: []
    });
    expect(existsSync(path.join(elsewhere, "components"))).toBe(false);
  });
});

describe("system source hash and token values", () => {
  it("changes with a token edit and not with an untouched copy", () => {
    const root = makeTempDirSync("mokun-system-source-");
    mkdirSync(path.join(root, "design-system"), { recursive: true });
    writeFileSync(path.join(root, "DESIGN.md"), "# Pebble\n");
    writeFileSync(path.join(root, "design-system", "tokens.css"), ":root { --ink: #111; }\n");
    const first = designSystemSourceHash(root);
    expect(designSystemSourceHash(root)).toBe(first);
    const before = systemTokenValues(path.join(root, "design-system"));
    writeFileSync(path.join(root, "design-system", "tokens.css"), ":root { --ink: #222; }\n");
    expect(designSystemSourceHash(root)).not.toBe(first);
    expect(changedTokens(before, systemTokenValues(path.join(root, "design-system")))).toEqual([
      "ink"
    ]);
  });
});
