/**
 * The React, Svelte and Vue importers on the real Chromium and the real bundler:
 * the invented library is bundled, each component mounted with sample props, the browser's
 * markup becomes the snippet and its photograph the picture; a component that
 * does not bundle or does not render stays described.
 */

import { createRequire } from "node:module";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterAll, describe, expect, it } from "vitest";

import { disposeAllWarmBrowsers } from "../tools/browser-verify/warm-session.js";
import { ownToolchain } from "./code-components/bundle.js";
import { codeComponentFiles } from "./design-system-code-components.js";
import { readDesignSystemComponents } from "./design-system-component-summary.js";
import { writeReactLibrary } from "./fixtures/react-library/build.js";
import { writeSvelteLibrary } from "./fixtures/svelte-library/build.js";
import { writeTailwindLibrary } from "./fixtures/tailwind-library/build.js";
import { writeVueLibrary } from "./fixtures/vue-library/build.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

const text = (bytes: Uint8Array | undefined): string => new TextDecoder().decode(bytes);

describe.skipIf(!chromiumAvailable() || ownToolchain() === null)(
  "code components (Chromium)",
  () => {
    afterAll(() => disposeAllWarmBrowsers());

    it("renders the real components, keeps the others described and writes a usable bundle", async () => {
      const root = makeTempDirSync("mokun-react-render-");
      writeReactLibrary(root);
      const out = (await codeComponentFiles({ root }))!;
      const byId = new Map(out.index.map((entry) => [entry.id, entry]));

      // The real component's output, one element per variant of its first literal-union prop.
      const button = text(out.files.get("components/button.html"));
      expect(button).toContain('data-component="button"');
      expect(button).toContain('data-variant="variant=outline"');
      expect(button).toMatch(/class="btn btn--outline"/);
      expect(button).toContain('<i class="spinner" aria-hidden="true"></i>');
      expect(button).not.toContain("onclick");
      expect(byId.get("button")!.notes[0]).toMatch(/rendered from the source/);
      const card = text(out.files.get("components/card.html"));
      expect(card).toContain("<h3");
      expect(card).toContain(">title</h3>");

      // A picture for what rendered; PNG.
      const picture = out.files.get("components/button.png");
      expect([...picture!.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
      expect(byId.get("button")!.picture).toBe("components/button.png");

      // Needs data it cannot be given: described, with the reason; does not bundle: described, with the reason.
      expect(byId.get("crashy")!.notes.join(" ")).toMatch(
        /described from the source[\s\S]*not rendered/
      );
      expect(byId.get("broken")!.notes.join(" ")).toMatch(/not bundled/);
      expect(out.files.has("components/crashy.png")).toBe(false);
      expect(out.warnings.map((warning) => warning.code)).toContain("code_components_described");

      // The bundle every rendered component came from, with the stylesheet they import.
      expect(out.namespace).toBe("PebbleUi");
      expect(text(out.files.get("components/bundle.js"))).toContain("PebbleUi");
      expect(text(out.files.get("components/bundle.css"))).toContain(".btn");
    });

    it("is a design system the existing readers list, component by component", async () => {
      const root = makeTempDirSync("mokun-react-listing-");
      writeReactLibrary(root);
      const out = (await codeComponentFiles({ root }))!;
      const system = makeTempDirSync("mokun-react-system-");
      for (const [rel, bytes] of out.files) {
        const target = path.join(system, ...rel.split("/"));
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, bytes);
      }
      const read = readDesignSystemComponents(system)!;
      expect(read.count).toBe(out.index.length);
      expect(read.htmlPattern).toBe("components/<id>.html");
      expect(read.items.find((item) => item.id === "button")!.holds[0]).toBe(
        "props variant, size, disabled, children"
      );
      expect(read.files).toContain("components/button.png");
    });

    it("renders a Svelte library that has no React: markup, a picture, one element per union value", async () => {
      const root = makeTempDirSync("mokun-svelte-render-");
      writeSvelteLibrary(root);
      const out = (await codeComponentFiles({ root }))!;
      const byId = new Map(out.index.map((entry) => [entry.id, entry]));

      // The compiled component mounted in the browser, its snippet becoming the button's content.
      const button = text(out.files.get("components/button.html"));
      expect(byId.get("button")!.notes[0]).toMatch(/rendered from the source/);
      expect(button).toContain('data-component="button"');
      expect(button).toMatch(/<button[^>]*class="btn btn-solid[^"]*"[^>]*data-size="sm"/);
      expect(button).toContain(">Button</span>");
      // One element per other value of the first union prop.
      expect(button).toContain('data-variant="variant=outline"');
      expect(button).toContain('data-variant="variant=ghost"');
      expect(button).toMatch(/btn-outline/);
      expect([...out.files.get("components/button.png")!.slice(0, 4)]).toEqual([
        0x89, 0x50, 0x4e, 0x47
      ]);

      // A Svelte 4 component with `export let`, and a card holding a child component.
      expect(text(out.files.get("components/badge.html"))).toMatch(/badge badge-info[^>]*>1</);
      expect(text(out.files.get("components/card.html"))).toMatch(/<h3[^>]*>title<\/h3>/);
      expect(text(out.files.get("components/card.html"))).toMatch(/badge[^>]*>2</);

      // The component that needs SCSS stays described.
      expect(byId.get("fancy")!.notes.join(" ")).toMatch(/preprocessor/);
      expect(text(out.files.get("components/bundle.css"))).toMatch(/\.btn\b/);
      expect(text(out.files.get("components/bundle.js"))).not.toContain("createRoot");
    });

    it("fills a Svelte 4 default slot with the sample text", async () => {
      const root = makeTempDirSync("mokun-svelte-slot-render-");
      writeSvelteLibrary(root, {
        "src/lib/index.ts": `export { default as Chip } from "./Chip.svelte";\n`,
        "src/lib/Chip.svelte": `<script>export let tone = "calm";</script>\n<em class="chip chip-{tone}"><slot /></em>\n`
      });
      const out = (await codeComponentFiles({ root }))!;
      expect(out.index.find((entry) => entry.id === "chip")!.notes[0]).toMatch(
        /rendered from the source/
      );
      expect(text(out.files.get("components/chip.html"))).toMatch(/chip-calm[^>]*>\s*<span>Chip</);
    });

    it("mounts React and Svelte components of one codebase from one bundle", async () => {
      const root = makeTempDirSync("mokun-mixed-render-");
      writeSvelteLibrary(root, {
        "src/lib/index.ts": `export { default as Badge } from "./Badge.svelte";\nexport { Plain } from "./Plain";\n`,
        "src/lib/Plain.tsx": `export function Plain({ children }: { children?: string }) { return <i className="plain">{children}</i>; }\n`
      });
      const out = (await codeComponentFiles({ root }))!;
      const byId = new Map(out.index.map((entry) => [entry.id, entry]));
      expect(byId.get("plain")!.notes[0]).toMatch(/rendered from the source/);
      expect(byId.get("badge")!.notes[0]).toMatch(/rendered from the source/);
      expect(text(out.files.get("components/plain.html"))).toContain(">Plain</i>");
      expect(text(out.files.get("components/badge.html"))).toMatch(/badge badge-info/);
      expect(out.readme).toContain("React and Svelte components of");
    });

    it("renders a Vue library that has no React: markup, scoped styles, a picture, one element per union value, slot text", async () => {
      const root = makeTempDirSync("mokun-vue-render-");
      writeVueLibrary(root);
      const out = (await codeComponentFiles({ root }))!;
      const byId = new Map(out.index.map((entry) => [entry.id, entry]));

      // The compiled component mounted in the browser, the sample text filling its default slot.
      const button = text(out.files.get("components/button.html"));
      expect(byId.get("button")!.notes[0]).toMatch(/rendered from the source/);
      expect(button).toContain('data-component="button"');
      expect(button).toMatch(/<button[^>]*class="btn btn-solid"[^>]*data-size="sm"/);
      expect(button).toMatch(/data-v-[0-9a-f]+/);
      expect(button).toContain(">Button</button>");
      // One element per other value of the first union prop.
      expect(button).toContain('data-variant="variant=outline"');
      expect(button).toContain('data-variant="variant=ghost"');
      expect(button).toMatch(/btn-outline/);
      expect([...out.files.get("components/button.png")!.slice(0, 4)]).toEqual([
        0x89, 0x50, 0x4e, 0x47
      ]);
      // The markup carries the attribute the stylesheet's scoped rules select.
      const scope = /\.btn\[(data-v-[0-9a-f]+)\]/.exec(
        text(out.files.get("components/bundle.css"))
      );
      expect(scope).not.toBeNull();
      expect(button).toContain(scope![1]!);

      // The runtime-object form, a card holding a child component and a helper, an Options API chip.
      expect(text(out.files.get("components/badge.html"))).toMatch(/badge badge-info[^>]*>1</);
      expect(text(out.files.get("components/card.html"))).toMatch(/<h3[^>]*>UNTITLED!<\/h3>/);
      expect(text(out.files.get("components/card.html"))).toMatch(/badge[^>]*>2</);
      expect(text(out.files.get("components/chip.html"))).toMatch(/chip chip-calm[^>]*>Chip</);
      expect(byId.get("chip")!.notes[0]).toMatch(/rendered from the source/);

      // The component that needs SCSS stays described.
      expect(byId.get("fancy")!.notes.join(" ")).toMatch(/preprocessor/);
      expect(text(out.files.get("components/bundle.js"))).not.toContain("createRoot");
    });

    it("mounts React, Svelte and Vue components of one codebase from one bundle", async () => {
      const root = makeTempDirSync("mokun-three-render-");
      writeSvelteLibrary(path.join(root, "svelte-kit"), {
        "src/lib/index.ts": `export { default as Badge } from "./Badge.svelte";\n`
      });
      writeVueLibrary(path.join(root, "vue-kit"), {
        "src/lib/index.ts": `export { default as Chip } from "./Chip.vue";\n`
      });
      writeFileSync(
        path.join(root, "package.json"),
        JSON.stringify({ name: "trio", module: "./src/index.ts" })
      );
      mkdirSync(path.join(root, "src"), { recursive: true });
      writeFileSync(path.join(root, "src/index.ts"), `export { Plain } from "./Plain";\n`);
      writeFileSync(
        path.join(root, "src/Plain.tsx"),
        `export function Plain({ children }: { children?: string }) { return <i className="plain">{children}</i>; }\n`
      );
      const out = (await codeComponentFiles({ root }))!;
      const byId = new Map(out.index.map((entry) => [entry.id, entry]));
      for (const id of ["plain", "badge", "chip"]) {
        expect(byId.get(id)!.notes[0]).toMatch(/rendered from the source/);
      }
      expect(text(out.files.get("components/plain.html"))).toContain(">Plain</i>");
      expect(text(out.files.get("components/badge.html"))).toMatch(/badge badge-info/);
      expect(text(out.files.get("components/chip.html"))).toMatch(/chip chip-calm[^>]*>Chip</);
      expect(out.readme).toContain("React, Svelte and Vue components of");
    });

    it("keeps a Vue component that throws while rendering described, with the error", async () => {
      const root = makeTempDirSync("mokun-vue-throws-");
      writeVueLibrary(root, {
        "src/lib/index.ts": `export { default as Boom } from "./Boom.vue";\n`,
        "src/lib/Boom.vue": `<script setup>\nconst data = null;\n</script>\n<template><p class="boom">{{ data.missing }}</p></template>\n`
      });
      const out = (await codeComponentFiles({ root }))!;
      const boom = out.index.find((entry) => entry.id === "boom")!;
      expect(boom.notes.join(" ")).toMatch(/described from the source[\s\S]*not rendered: /);
      expect(out.files.has("components/boom.png")).toBe(false);
    });

    it("styles a Tailwind codebase's components with the theme of its entry sheet, in React and Svelte", async () => {
      const root = makeTempDirSync("mokun-tailwind-render-");
      writeTailwindLibrary(root);
      const out = (await codeComponentFiles({ root }))!;
      expect(out.index.every((entry) => entry.notes[0]?.match(/rendered from the source/))).toBe(
        true
      );
      const css = text(out.files.get("components/bundle.css"));
      const require = createRequire(import.meta.url);
      const { chromium } = require("playwright") as typeof import("playwright");
      const browser = await chromium.launch();
      try {
        for (const id of ["button", "tag"]) {
          const page = await browser.newPage();
          await page.setContent(
            `<style>${css}</style><body>${text(out.files.get(`components/${id}.html`))}</body>`
          );
          const color = await page.evaluate(
            `getComputedStyle(document.querySelector("[data-component]")).backgroundColor`
          );
          expect(color, id).toBe("rgb(29, 78, 216)");
          await page.close();
        }
      } finally {
        await browser.close();
      }
    });
  }
);
