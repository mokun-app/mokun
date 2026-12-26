import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterAll, describe, expect, it } from "vitest";

import { disposeAllWarmBrowsers } from "../tools/browser-verify/warm-session.js";
import { prepareDesignSystemSetup } from "./design-sources-setup.js";
import { readDesignSystemComponents } from "./design-system-component-summary.js";
import { writeReactLibrary } from "./fixtures/react-library/build.js";
import { writeSvelteLibrary } from "./fixtures/svelte-library/build.js";
import { writeVueLibrary } from "./fixtures/vue-library/build.js";

describe("design-system setup from a code source", () => {
  afterAll(() => disposeAllWarmBrowsers());

  it("reads a React component library into a components draft beside the source", async () => {
    const library = makeTempDirSync("mokun-setup-react-");
    writeReactLibrary(library);
    const configDir = makeTempDirSync("mokun-setup-config-");
    const result = await prepareDesignSystemSetup(
      { name: "Pebble", folders: [library] },
      { configDir }
    );
    expect(result.success).toBe(true);
    const draft = result.readOnlyPaths.find((entry) =>
      entry.includes(`${path.sep}components${path.sep}`)
    );
    expect(draft).toBeDefined();
    // The source stays the first read-only path; the draft is a separate folder in the config dir.
    expect(result.readOnlyPaths[0]).toBe(path.resolve(library));
    expect(draft!.startsWith(configDir)).toBe(true);
    // The draft is a design-system folder the notice reader lists.
    const components = readDesignSystemComponents(draft!)!;
    expect(components.count).toBeGreaterThanOrEqual(6);
    expect(components.items.map((item) => item.id)).toContain("button");
    expect(existsSync(path.join(draft!, "tokens.json"))).toBe(true);
    expect(readFileSync(path.join(draft!, "README.md"), "utf8")).toContain("React components");
    // The brief names the draft and what the result keeps unchanged.
    expect(result.brief).toContain(draft!);
    expect(result.brief).toMatch(/never rewrite a component as a look-alike/);
    // Nothing was written into the source.
    expect(existsSync(path.join(library, "components.json"))).toBe(false);
  });

  it("reads a Svelte component library with no React in it into a components draft", async () => {
    const library = makeTempDirSync("mokun-setup-svelte-");
    writeSvelteLibrary(library);
    const configDir = makeTempDirSync("mokun-setup-config-");
    const result = await prepareDesignSystemSetup(
      { name: "Moss", folders: [library] },
      { configDir }
    );
    expect(result.success).toBe(true);
    const draft = result.readOnlyPaths.find((entry) =>
      entry.includes(`${path.sep}components${path.sep}`)
    );
    expect(draft).toBeDefined();
    const components = readDesignSystemComponents(draft!)!;
    expect(components.items.map((item) => item.id).sort()).toEqual([
      "badge",
      "button",
      "card",
      "fancy"
    ]);
    expect(readFileSync(path.join(draft!, "README.md"), "utf8")).toContain("Svelte components");
    expect(result.brief).toContain("Svelte components found in");
    expect(result.brief).not.toContain("React components found in");
    expect(existsSync(path.join(draft!, "tokens.json"))).toBe(true);
    // The codebase's own svelte.config.js throws if it is ever run.
    expect(existsSync(path.join(library, "components.json"))).toBe(false);
  });

  it("reads a Vue component library with no React in it into a components draft", async () => {
    const library = makeTempDirSync("mokun-setup-vue-");
    writeVueLibrary(library);
    const configDir = makeTempDirSync("mokun-setup-config-");
    const result = await prepareDesignSystemSetup(
      { name: "Fern", folders: [library] },
      { configDir }
    );
    expect(result.success).toBe(true);
    const draft = result.readOnlyPaths.find((entry) =>
      entry.includes(`${path.sep}components${path.sep}`)
    );
    expect(draft).toBeDefined();
    const components = readDesignSystemComponents(draft!)!;
    expect(components.items.map((item) => item.id).sort()).toEqual([
      "badge",
      "button",
      "card",
      "chip",
      "fancy",
      "typed"
    ]);
    expect(readFileSync(path.join(draft!, "README.md"), "utf8")).toContain("Vue components");
    expect(result.brief).toContain("Vue components found in");
    expect(result.brief).not.toContain("React components found in");
    expect(existsSync(path.join(draft!, "tokens.json"))).toBe(true);
    // The codebase's own vite.config.js / vue.config.js throw if they are ever run.
    expect(existsSync(path.join(library, "components.json"))).toBe(false);
  });

  it("adds no draft for a folder without components", async () => {
    const folder = makeTempDirSync("mokun-setup-plain-");
    const configDir = makeTempDirSync("mokun-setup-config-");
    const result = await prepareDesignSystemSetup(
      { name: "Plain", folders: [folder] },
      { configDir }
    );
    expect(result.readOnlyPaths).toEqual([path.resolve(folder)]);
  });
});
