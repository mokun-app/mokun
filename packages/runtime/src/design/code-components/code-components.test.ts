import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { writeReactLibrary } from "../fixtures/react-library/build.js";
import { codeComponentFiles } from "../design-system-code-components.js";
import { parseComponentIndex } from "../design-system-components.js";
import { findComponents } from "./find.js";

function library() {
  const dir = makeTempDirSync("mokun-react-library-");
  writeReactLibrary(dir);
  return dir;
}

describe("findComponents", () => {
  it("picks the exposed and the shared components, never tests, stories or unshared pages", async () => {
    const found = await findComponents(library());
    const names = found.components.map((component) => component.name);
    expect(names.sort()).toEqual(
      ["Badge", "Broken", "Button", "Card", "CardFooter", "Crashy", "Spinner"].sort()
    );
    const byName = new Map(found.components.map((component) => [component.name, component]));
    // Exposed through the entry's barrel chain (named, `export *`, `default as`).
    expect(byName.get("Button")?.exposed).toBe(true);
    expect(byName.get("Card")?.exposed).toBe(true);
    expect(byName.get("Badge")?.exposed).toBe(true);
    // Not exposed anywhere, but imported by two modules (one through the `@/` alias, one relative).
    expect(byName.get("Spinner")).toMatchObject({ exposed: false, fanIn: 2 });
    expect(names).not.toContain("Home");
    expect(names).not.toContain("Probe");
    expect(names).not.toContain("Story");
    expect(found.components.every((component) => !/\.(test|stories)\./.test(component.file))).toBe(
      true
    );
  });

  it("reads props with literal unions, required flags and destructured defaults", async () => {
    const found = await findComponents(library());
    const button = found.components.find((component) => component.name === "Button")!;
    expect(button.props).toEqual([
      {
        name: "variant",
        type: '"solid" | "outline" | "ghost"',
        required: false,
        values: ["solid", "outline", "ghost"],
        default: '"solid"'
      },
      { name: "size", type: '"sm" | "lg"', required: false, values: ["sm", "lg"] },
      { name: "disabled", type: "boolean", required: false },
      { name: "children", type: "React.ReactNode", required: false }
    ]);
    const badge = found.components.find((component) => component.name === "Badge")!;
    expect(badge.props).toEqual([
      { name: "tone", type: '"info" | "warn"', required: true, values: ["info", "warn"] }
    ]);
  });

  it("returns nothing for a folder with no component", async () => {
    const found = await findComponents(makeTempDirSync("mokun-empty-"));
    expect(found.components).toEqual([]);
  });
});

describe("codeComponentFiles without a bundler (described components)", () => {
  it("writes snippets, components.json the readers accept, and tokens with usage and contrast", async () => {
    const out = await codeComponentFiles({ root: library(), toolchain: null });
    expect(out).not.toBeNull();
    const result = out!;
    expect(result.rendered).toBe(0);
    expect(result.namespace).toBeNull();
    expect(result.files.has("components/bundle.js")).toBe(false);
    // The index is what the existing readers parse.
    const raw = JSON.parse(new TextDecoder().decode(result.files.get("components.json")));
    const entries = parseComponentIndex(raw);
    expect(entries.map((entry) => entry.id).sort()).toEqual(
      ["badge", "broken", "button", "card", "card-footer", "crashy", "spinner"].sort()
    );
    const button = entries.find((entry) => entry.id === "button")!;
    expect(button).toMatchObject({
      title: "Button",
      source: "src/components/Button.tsx",
      html: "components/button.html"
    });
    expect(button.props?.map((prop) => prop.name)).toEqual([
      "variant",
      "size",
      "disabled",
      "children"
    ]);
    const html = new TextDecoder().decode(result.files.get("components/button.html"));
    expect(html).toContain('data-component="button"');
    // Unconditional classes only: the conditional ones are computed at run time.
    expect(html).toContain('class="btn"');
    expect(html).not.toContain("onClick");
    expect(html).toContain("Button");
    const card = new TextDecoder().decode(result.files.get("components/card.html"));
    expect(card).toContain('class="card card--padded"');
    expect(card).toContain("card__title");
    // Described, and said so.
    expect(entries.find((entry) => entry.id === "card")!.notes.join(" ")).toMatch(
      /described from the source/
    );
    expect(result.warnings.map((warning) => warning.code)).toContain("code_components_described");
    // Tokens: usage notes and a contrast flag, in the list-shaped model.
    const tokens = JSON.parse(new TextDecoder().decode(result.files.get("tokens.json")));
    const color = tokens.color.tokens as Array<{ name: string; value: unknown; usage: string }>;
    const muted = color.find((token) => token.name === "--muted")!;
    expect(muted.usage).toMatch(/used for text color ×1/);
    expect(muted.usage).toMatch(/contrast 2\.\d:1 on --paper/);
    expect(color.find((token) => token.name === "--paper")!.value).toEqual({
      light: "#ffffff",
      dark: "#101010"
    });
    expect(color.find((token) => token.name === "--unused")!.usage).toBe(
      "declared, not used by a rule"
    );
    expect(tokens.radius.tokens[0].usage).toMatch(/corner radius/);
    expect(tokens.color.themes.map((theme: { id: string }) => theme.id)).toEqual(["light", "dark"]);
  });

  it("names where the library lives and keeps its files inside the draft", async () => {
    const out = (await codeComponentFiles({ root: library(), toolchain: null }))!;
    expect(out.readme).toContain("described");
    for (const rel of out.files.keys()) {
      expect(path.posix.normalize(rel)).toBe(rel);
      expect(rel.startsWith("..")).toBe(false);
    }
  });
});
