import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { BUILTIN_TOOLS } from "../../../tools/agent-tools.js";
import { HANDOFF_DIR } from "../../../design/design-pack.js";
import {
  loadCodeDesignSystem,
  loadProjectDesignSystem,
  type ProjectDesignSystem
} from "../../../design/project-design-system.js";
import { selectCodeModeBuiltinTools } from "../../prepare-tools.js";
import { AmbientInputStore } from "../ambient-inputs.js";
import { createDefaultContextSourceRegistry } from "../default-registry.js";
import { initializeContextEpoch, reconcileContextEpoch } from "../reconcile.js";
import { createDesignSystemContextSource } from "./design-system.js";

const TOKENS = ':root{--bg:#fff;--fg:#111;--accent:#2457d6;--font-body:"Inter", sans-serif}';

function workspace(): string {
  return makeTempDirSync("code-design-system-");
}

function writeSystem(folder: string, title = "# Fjord Bank"): string {
  mkdirSync(path.join(folder, "design-system", "fonts"), { recursive: true });
  writeFileSync(path.join(folder, "DESIGN.md"), `${title}\n- Primary: #2457d6\n`);
  writeFileSync(path.join(folder, "design-system", "tokens.css"), TOKENS);
  return folder;
}

const handoff = (root: string, name: string): string => path.join(root, HANDOFF_DIR, name);

const render = (value: ProjectDesignSystem): string =>
  createDesignSystemContextSource(new AmbientInputStore()).renderBaseline({
    present: true,
    ...value
  });

describe("design system of a code workspace", () => {
  it("is not found in a repository whose DESIGN.md is architecture notes", () => {
    const root = workspace();
    writeFileSync(path.join(root, "DESIGN.md"), "# Architecture\n\nThe worker pulls jobs.\n");
    expect(loadCodeDesignSystem(root)).toBeNull();
  });

  it("is not found in a hand-off folder that holds no design-system folder", () => {
    const root = workspace();
    mkdirSync(handoff(root, "notes"), { recursive: true });
    writeFileSync(path.join(handoff(root, "notes"), "DESIGN.md"), "# Notes");
    expect(loadCodeDesignSystem(root)).toBeNull();
  });

  it("is not found in a workspace without any DESIGN.md", () => {
    expect(loadCodeDesignSystem(workspace())).toBeNull();
  });

  it("is the root DESIGN.md with a design-system folder beside it", () => {
    const root = writeSystem(workspace());
    const loaded = loadCodeDesignSystem(root)!;
    expect(loaded.codeDir).toBe("");
    expect(loaded.handoff).toBeUndefined();
    expect(loaded.filesDir).toBe(path.join(root, "design-system"));
    expect(loaded.stylesheets).toEqual(["tokens.css"]);
    expect(loaded.tokens?.source).toBe("design-system/tokens.css");
    const text = render(loaded);
    expect(text).toContain("This workspace's design system (DESIGN.md) follows.");
    expect(text).toContain("- Stylesheet: design-system/tokens.css — it declares the tokens");
    expect(text).toContain("custom properties of design-system/tokens.css");
    expect(text).toContain("- colors: page --bg · text --fg · accent --accent");
    expect(text).toContain("Link a stylesheet, font or logo from a page by a path relative");
    expect(text).not.toContain("replaces it");
    expect(text).toContain("# Fjord Bank");
  });

  it("prefers the root system over a hand-off", () => {
    const root = writeSystem(workspace(), "# Root system");
    writeSystem(handoff(root, "app"), "# Handed off");
    expect(loadCodeDesignSystem(root)?.content).toContain("Root system");
  });

  it("takes the newest hand-off and names its files by their workspace path", () => {
    const root = workspace();
    const older = writeSystem(handoff(root, "alpha"), "# Alpha");
    const newer = writeSystem(handoff(root, "beta"), "# Beta");
    utimesSync(path.join(older, "DESIGN.md"), new Date("2026-01-01"), new Date("2026-01-01"));
    utimesSync(path.join(newer, "DESIGN.md"), new Date("2026-03-01"), new Date("2026-03-01"));
    const loaded = loadCodeDesignSystem(root)!;
    expect(loaded.content).toContain("Beta");
    expect(loaded.handoff).toBe(true);
    expect(loaded.codeDir).toBe(".mokun/design-handoff/beta");
    const text = render(loaded);
    expect(text).toContain(
      "This workspace's design system (.mokun/design-handoff/beta/DESIGN.md) follows."
    );
    expect(text).toContain(
      "- Stylesheet: .mokun/design-handoff/beta/design-system/tokens.css — it declares"
    );
    expect(text).toContain(
      "custom properties of .mokun/design-handoff/beta/design-system/tokens.css"
    );
    expect(text).toContain("the next hand-off replaces it");
    expect(text).not.toContain("Alpha");

    utimesSync(path.join(older, "DESIGN.md"), new Date("2026-06-01"), new Date("2026-06-01"));
    expect(loadCodeDesignSystem(root)?.content).toContain("Alpha");
  });

  it("changes version when another hand-off folder takes over with the same file", () => {
    const root = workspace();
    const first = writeSystem(handoff(root, "alpha"));
    const stamp = new Date("2026-02-01");
    utimesSync(path.join(first, "DESIGN.md"), stamp, stamp);
    const before = loadCodeDesignSystem(root)!;
    const second = writeSystem(handoff(root, "beta"));
    const later = new Date("2026-04-01");
    utimesSync(path.join(second, "DESIGN.md"), later, later);
    utimesSync(path.join(first, "DESIGN.md"), stamp, stamp);
    expect(loadCodeDesignSystem(root)!.version).not.toBe(before.version);
    expect(loadCodeDesignSystem(root)!.version).toBe(loadCodeDesignSystem(root)!.version);
  });

  it("tells no chat-only tool, Office creator or artifact folder", () => {
    const root = writeSystem(workspace());
    const files = path.join(root, "design-system");
    mkdirSync(path.join(files, "assets"), { recursive: true });
    mkdirSync(path.join(files, "components"), { recursive: true });
    mkdirSync(path.join(files, "layouts"), { recursive: true });
    writeFileSync(path.join(files, "assets", "logo.svg"), "<svg/>");
    writeFileSync(path.join(files, "README.md"), "# Guide");
    writeFileSync(path.join(files, "layouts", "01.png"), "png");
    writeFileSync(
      path.join(files, "office-template.json"),
      JSON.stringify({
        source: "template/Fjord.potx",
        slideSize: { widthEmu: 12192000, heightEmu: 6858000 },
        layouts: [{ name: "Title", picture: "layouts/01.png" }]
      })
    );
    writeFileSync(path.join(files, "components.css"), ".card{}");
    const entry = {
      id: "01-cover",
      title: "Cover",
      layout: "Title",
      picture: "components/01-cover.png",
      html: "components/01-cover.html",
      contains: { text: 1, shapes: 0, pictures: 0, icons: [], tables: 0, charts: 0, groups: 0 },
      notes: []
    };
    writeFileSync(path.join(files, entry.html), "<section data-slide></section>");
    writeFileSync(path.join(files, entry.picture), "png");
    writeFileSync(path.join(files, "components.json"), JSON.stringify([entry]));
    writeFileSync(
      path.join(root, "DESIGN.md"),
      `# Fjord\n\n${"## Section\n- a token line with words\n".repeat(900)}`
    );

    const loaded = loadCodeDesignSystem(root)!;
    expect(loaded.truncated).toBe(true);
    expect(loaded.officeTemplate).toBeDefined();
    expect(loaded.components).toBeDefined();
    const text = render(loaded);
    expect(text).toContain("slide layouts belong to slide decks");

    const offered = new Set(
      selectCodeModeBuiltinTools(BUILTIN_TOOLS).map((tool) => tool.function.name)
    );
    const named = [...new Set(text.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? [])];
    const builtinNames = new Set(BUILTIN_TOOLS.map((tool) => tool.function.name));
    expect(named.filter((name) => builtinNames.has(name) && !offered.has(name))).toEqual([]);
    expect(text).not.toMatch(/PowerPoint|artifacts\/|Mokun copies|The chat folder/);
  });

  it("is appended once, again only when the files change, and a removal ends it", async () => {
    const root = writeSystem(workspace());
    const store = new AmbientInputStore();
    const registry = createDefaultContextSourceRegistry(store);
    store.set({
      env: { workspaceSummary: "repo", cwd: root, surface: "code" },
      designSystem: null
    });
    const init = await initializeContextEpoch(registry);
    if (init.tag !== "Ready") throw new Error(init.tag);
    expect(init.baseline).not.toContain("[DESIGN SYSTEM]");

    store.set({ designSystem: loadCodeDesignSystem(root) });
    const first = await reconcileContextEpoch(registry, init.snapshot, { baseline: init.baseline });
    expect(first.tag === "Updated" && first.notices.join("\n")).toContain(
      "This workspace's design system (DESIGN.md) follows."
    );

    store.set({ designSystem: loadCodeDesignSystem(root) });
    const same = await reconcileContextEpoch(registry, first.snapshot, { baseline: init.baseline });
    expect(same.tag).toBe("Unchanged");

    writeFileSync(path.join(root, "DESIGN.md"), "# Fjord Bank, second edition\n");
    store.set({ designSystem: loadCodeDesignSystem(root) });
    const changed = await reconcileContextEpoch(registry, same.snapshot, {
      baseline: init.baseline
    });
    expect(changed.tag === "Updated" && changed.notices.join("\n")).toContain("second edition");
    expect(changed.tag === "Updated" && changed.notices.join("\n")).toContain(
      "replaces the earlier one"
    );

    store.set({ designSystem: null });
    const removed = await reconcileContextEpoch(registry, changed.snapshot, {
      baseline: init.baseline
    });
    expect(removed.tag === "Updated" && removed.notices.join("\n")).toContain(
      "This workspace no longer has a design system (DESIGN.md)"
    );
  });
});

describe("design system of a chat project", () => {
  it("keeps counting a lone DESIGN.md and the chat wording", () => {
    const project = makeTempDirSync("design-project-");
    writeFileSync(path.join(project, ".mokun-chat-project.json"), "{}");
    const session = path.join(project, "chats", "sess-1");
    mkdirSync(session, { recursive: true });
    writeFileSync(path.join(project, "DESIGN.md"), "# Minimal\n");
    const loaded = loadProjectDesignSystem(session)!;
    expect(loaded.codeDir).toBeUndefined();
    const text = render(loaded);
    expect(text).toContain("This project's DESIGN.md follows.");
    expect(text).toContain("the Mokun light/dark palettes");

    mkdirSync(path.join(project, "design-system"));
    writeFileSync(path.join(project, "design-system", "tokens.css"), TOKENS);
    expect(render(loadProjectDesignSystem(session)!)).toContain("Mokun copies each linked file");
  });
});
