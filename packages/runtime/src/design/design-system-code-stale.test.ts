import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { ownToolchain } from "./code-components/bundle.js";
import type { RenderInput, RenderedComponent } from "./code-components/render.js";
import { codeComponentFiles } from "./design-system-code-components.js";
import {
  codeComponentHashes,
  codeComponentSources,
  resyncCodeComponents
} from "./design-system-code-resync.js";
import { readComponentIndex } from "./design-system-components.js";
import { writeReactLibrary } from "./fixtures/react-library/build.js";

/** Every requested component renders as one div; no browser runs. */
async function browser(input: RenderInput): Promise<Map<string, RenderedComponent>> {
  return new Map(
    input.requests.map((request) => [
      request.key,
      { variants: [{ label: null, html: `<div>${request.key}</div>` }] }
    ])
  );
}

const real = ownToolchain();

/** A library imported with the real bundler (so each component records what it imports) into a design's system folder. */
async function setup() {
  const root = makeTempDirSync("mokun-stale-source-");
  writeReactLibrary(root);
  const systemDir = path.join(makeTempDirSync("mokun-stale-design-"), "design-system");
  const imported = (await codeComponentFiles({ root, toolchain: real, render: browser }))!;
  for (const [rel, bytes] of imported.files) {
    const file = path.join(systemDir, ...rel.split("/"));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
  return { root, systemDir, hashes: codeComponentHashes(systemDir, [root]) };
}

const run = (
  input: Awaited<ReturnType<typeof setup>>,
  extra: Partial<Parameters<typeof resyncCodeComponents>[0]> = {}
) =>
  resyncCodeComponents({
    systemDir: input.systemDir,
    roots: [input.root],
    hashes: input.hashes,
    pending: [],
    limit: 8,
    toolchain: real,
    render: browser,
    ...extra
  });

describe.skipIf(real === null)("staleness by imported files", () => {
  it("watches the files a component was built from, not only its own module", async () => {
    const { systemDir } = await setup();
    const watched = codeComponentSources(systemDir);
    expect(watched).toEqual(
      expect.arrayContaining([
        "src/lib/cn.ts",
        "src/components/button.css",
        "src/internal/Spinner.tsx"
      ])
    );
    expect(new Set(watched).size).toBe(watched.length);
  });

  it("flags every component that imports a changed file, rebuilds them and records the new inputs", async () => {
    const state = await setup();
    const { root, systemDir } = state;
    expect((await run(state)).changed).toEqual([]);

    writeFileSync(
      path.join(root, "src", "lib", "cn.ts"),
      "export const cn = (...parts: unknown[]) => parts.filter(Boolean).join('_');\n"
    );
    const result = await run(state);
    expect(result.changed.sort()).toEqual(["button", "card", "card-footer"]);
    expect(result.rebuilt.sort()).toEqual(["button", "card", "card-footer"]);

    // The rebuilt entries record the new hash of what they import.
    const entry = readComponentIndex(systemDir).find((item) => item.id === "button")!;
    const cn = entry.inputs!.find((input) => input.file === "src/lib/cn.ts")!;
    expect(cn.hash).not.toBe(
      readComponentIndex(systemDir).find((item) => item.id === "badge")!.inputs?.[0]?.hash
    );
    expect(readFileSync(path.join(systemDir, "components", "button.md"), "utf8")).toContain(
      cn.hash
    );
    // The new build is the baseline.
    expect((await run({ ...state, hashes: result.hashes })).changed).toEqual([]);
  });

  it("compares a design with no baseline to the files its snippets were built from", async () => {
    const state = await setup();
    writeFileSync(path.join(state.root, "src", "lib", "cn.ts"), "export const cn = () => '';\n");
    const result = await run({ ...state, hashes: {} });
    expect(result.changed.sort()).toEqual(["button", "card", "card-footer"]);
  });

  it("a stylesheet a component imports counts", async () => {
    const state = await setup();
    const sheet = path.join(state.root, "src", "components", "button.css");
    writeFileSync(sheet, `${readFileSync(sheet, "utf8")}.btn--ghost { opacity: 0.5; }\n`);
    expect((await run(state)).changed).toEqual(["button"]);
  });

  it("a component whose imported file is gone stays pending when it no longer builds", async () => {
    const state = await setup();
    const snippet = path.join(state.systemDir, "components", "button.html");
    const before = readFileSync(snippet, "utf8");
    writeFileSync(
      path.join(state.root, "src", "lib", "cn.ts"),
      `import { missing } from "./not-there";\nexport const cn = missing;\n`
    );
    const result = await run(state, {
      render: async () => new Map<string, RenderedComponent>()
    });
    expect(result.changed.sort()).toEqual(["button", "card", "card-footer"]);
    expect(result.pending.sort()).toEqual(["button", "card", "card-footer"]);
    expect(readFileSync(snippet, "utf8")).toBe(before);
  });

  it("a catalog from before inputs were recorded keeps comparing the source alone", async () => {
    const state = await setup();
    const file = path.join(state.systemDir, "components.json");
    const raw = JSON.parse(readFileSync(file, "utf8")) as Array<Record<string, unknown>>;
    writeFileSync(file, JSON.stringify(raw.map(({ inputs: _inputs, ...entry }) => entry)));
    const hashes = codeComponentHashes(state.systemDir, [state.root]);
    writeFileSync(path.join(state.root, "src", "lib", "cn.ts"), "export const cn = () => '';\n");
    expect((await run({ ...state, hashes })).changed).toEqual([]);
  });
});
