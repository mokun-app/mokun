// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { UI_CATALOGS, type UiCatalog } from "../../i18n/catalogs/index.js";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";
import { UI_ACTIONS, UI_GLYPHS, uiAction, type UiActionId } from "./ui-actions.js";
import { UI_BARS, barOverflow, resolveBar, type BarEntryId, type UiBarId } from "./ui-bars.js";
import { PAGE_TOOLS, UI_PAGE_KINDS, pageHas, pageRoutes, type PageKind } from "./ui-page-kinds.js";

interface ContractFace {
  label: string;
  glyph: string;
}
interface ContractAction extends ContractFace {
  id: UiActionId;
  on?: ContractFace;
}

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
interface ContractGlyph {
  id: keyof typeof UI_GLYPHS;
  glyph: string;
  avoid: { glyph: string[]; symbol: string[] };
}
interface ContractBar {
  start?: string[];
  leading: string[];
  field?: string;
  modes?: string[];
  buttons: string[];
  primary: string;
  overflow: string[];
  trailing: string[];
  menus: Record<string, string[]>;
  optional: string[];
  maxVisible: number;
  iconsBelow: number;
  modesIconsBelow?: number;
  compactBelow: number;
  fold: Array<{ id: string; below?: number }>;
  cases: Array<{
    name: string;
    width: number | null;
    present: BarEntryId[];
    expected: {
      visible: string[];
      folded: string[];
      iconsOnly: boolean;
      modesIconsOnly: boolean;
      compactPrimary: boolean;
    };
  }>;
}
const file = JSON.parse(readFileSync(path.join(repo, "contracts/ui-actions.json"), "utf8")) as {
  actions: ContractAction[];
  glyphs: ContractGlyph[];
  bars: { slots: string[] } & Record<string, ContractBar>;
};
const contract = file.actions;

function flatten(catalog: UiCatalog, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(catalog)) {
    const at = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(at, value);
    else for (const [inner, text] of flatten(value, at)) out.set(inner, text);
  }
  return out;
}

function renderedGlyph(id: string): string | null {
  const { container } = render(createElement(PhosphorGlyph, { id }));
  return container.querySelector("[data-phosphor]")?.getAttribute("data-phosphor") ?? null;
}

describe("ui action table", () => {
  it("has the contract's ids", () => {
    expect(Object.keys(UI_ACTIONS).sort()).toEqual(contract.map((a) => a.id).sort());
  });

  it.each(contract)("$id reads the contract's label and glyph", (action) => {
    expect(uiAction(action.id)).toEqual({ label: action.label, glyph: action.glyph });
    if (action.on) {
      expect(uiAction(action.id, true)).toEqual({ label: action.on.label, glyph: action.on.glyph });
    } else {
      expect(uiAction(action.id, true)).toEqual(uiAction(action.id));
    }
  });

  it("draws every glyph as itself, not the folder fallback", () => {
    const glyphs = contract.flatMap((a) => [a.glyph, ...(a.on ? [a.on.glyph] : [])]);
    for (const glyph of new Set(glyphs)) expect(renderedGlyph(glyph)).toBe(glyph);
  });

  it("keeps each label out of every other catalog key", () => {
    const labels = new Set(contract.flatMap((a) => [a.label, ...(a.on ? [a.on.label] : [])]));
    const twins = [...flatten(UI_CATALOGS.en)]
      .filter(([key, text]) => !key.startsWith("actions.") && labels.has(text))
      .map(([key]) => key);
    expect(twins).toEqual([]);
  });

  it("keeps the design mode and panel wording to the action table", () => {
    const wording = new Set([
      "Edit page",
      "Comment",
      "Comments",
      "Back to all designs",
      "Operate",
      "Show page panel",
      "Hide page panel"
    ]);
    const labels = new Set(contract.flatMap((a) => [a.label, ...(a.on ? [a.on.label] : [])]));
    for (const text of wording) expect(labels.has(text)).toBe(true);
    const twins = [...flatten(UI_CATALOGS.en)]
      .filter(([key, text]) => !key.startsWith("actions.") && wording.has(text))
      .map(([key]) => key);
    expect(twins).toEqual([]);
  });

  it("has the contract's icon-only concepts", () => {
    expect(UI_GLYPHS).toEqual(Object.fromEntries(file.glyphs.map((g) => [g.id, g.glyph])));
  });

  it("draws every icon-only glyph as itself", () => {
    for (const { glyph } of file.glyphs) expect(renderedGlyph(glyph)).toBe(glyph);
  });

  it("never spells an avoided glyph of an icon-only concept", () => {
    const avoided = new Map(file.glyphs.flatMap((g) => g.avoid.glyph.map((a) => [a, g.id])));
    const hits: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const abs = path.join(dir, name);
        if (statSync(abs).isDirectory()) walk(abs);
        else if (
          /\.tsx?$/.test(name) &&
          !/\.test\.tsx?$/.test(name) &&
          name !== "PhosphorGlyph.tsx"
        ) {
          const text = readFileSync(abs, "utf8");
          for (const [glyph, id] of avoided) {
            if (new RegExp(`["'\`]${glyph}["'\`]`).test(text)) {
              hits.push(`${path.relative(srcRoot, abs)} "${glyph}" (${id})`);
            }
          }
        }
      }
    };
    walk(srcRoot);
    expect(hits).toEqual([]);
  });
});

describe("bars", () => {
  const { slots, ...contractBars } = file.bars;
  const barIds = Object.keys(contractBars) as UiBarId[];

  it("has the contract's bars", () => {
    expect(Object.keys(UI_BARS).sort()).toEqual(barIds.sort());
  });

  it.each(barIds)("%s reads the contract's order, primary, overflow and fold", (id) => {
    const bar = contractBars[id]!;
    const table = UI_BARS[id];
    const { cases: _cases, ...pinned } = bar;
    expect(JSON.parse(JSON.stringify(table))).toEqual(pinned);
  });

  it.each(barIds)("%s names only actions and slots, once, and folds the primary never", (id) => {
    const bar = contractBars[id]!;
    const known = new Set([...contract.map((action) => action.id as string), ...slots]);
    const all = [
      ...(bar.start ?? []),
      ...bar.leading,
      ...(bar.modes ?? []),
      ...bar.buttons,
      bar.primary,
      ...bar.overflow,
      ...bar.trailing
    ];
    expect(all.filter((entry) => !known.has(entry))).toEqual([]);
    expect(new Set(all).size).toBe(all.length);
    expect(bar.optional.filter((entry) => !all.includes(entry))).toEqual([]);
    expect(bar.field === undefined || bar.leading.includes(bar.field)).toBe(true);
    expect((bar.modesIconsBelow === undefined) === (bar.modes === undefined)).toBe(true);
    expect(bar.fold[0]).toEqual({ id: bar.primary });
    const folding = bar.fold.slice(1);
    expect(folding.map((step) => step.id).sort()).toEqual([...bar.buttons].sort());
    const limits = folding.map((step) => step.below ?? 0);
    expect(limits).toEqual([...limits].sort((a, b) => a - b));
    expect(new Set(limits).size).toBe(limits.length);
    expect(bar.maxVisible).toBeLessThanOrEqual(6);
  });

  it.each(barIds.flatMap((id) => contractBars[id]!.cases.map((entry) => [id, entry] as const)))(
    "%s resolves the width case: $1.name",
    (id, entry) => {
      expect(resolveBar(id, entry.width, entry.present)).toEqual(entry.expected);
    }
  );

  it("drops the words of the modes below modesIconsBelow only, never for a bar without modes", () => {
    const edge = contractBars["design.preview"]!.modesIconsBelow!;
    expect(resolveBar("design.preview", edge, []).modesIconsOnly).toBe(false);
    expect(resolveBar("design.preview", edge - 1, []).modesIconsOnly).toBe(true);
    expect(resolveBar("design.preview", null, []).modesIconsOnly).toBe(false);
    expect(resolveBar("canvas.page", 100, []).modesIconsOnly).toBe(false);
  });

  it("lists the overflow rows the page has, in the contract's order", () => {
    const bar = contractBars["design.preview"]!;
    expect(barOverflow("design.preview", [])).toEqual(
      bar.overflow.filter((entry) => !bar.optional.includes(entry))
    );
    expect(barOverflow("design.preview", ["notes", "addToLibrary"])).toEqual(bar.overflow);
    expect(barOverflow("design.preview", ["notes"])).toEqual(
      bar.overflow.filter((entry) => entry === "notes" || !bar.optional.includes(entry))
    );
  });

  it("folds the Canvas header's Export into the formats as plain rows", () => {
    expect(UI_BARS["canvas.page"].foldForm["design.share"]).toBe("rows");
  });

  it("makes Open in Design the Canvas header's primary and lists its overflow in the contract's order", () => {
    const bar = contractBars["canvas.page"]!;
    expect(bar.primary).toBe("design.open");
    expect(barOverflow("canvas.page", [])).toEqual(["page.reload"]);
    expect(
      barOverflow("canvas.page", ["changes", "design.present", "design.compareWithApp", "review"])
    ).toEqual(bar.overflow);
  });
});

describe("page kinds", () => {
  const kinds = (
    JSON.parse(readFileSync(path.join(repo, "contracts/ui-actions.json"), "utf8")) as {
      pageKinds: {
        tools: string[];
        kinds: Record<string, { tools: string[]; routes: Record<string, string> }>;
      };
    }
  ).pageKinds;

  it("has the contract's tools and kinds, in order", () => {
    expect([...PAGE_TOOLS]).toEqual(kinds.tools);
    expect(Object.keys(UI_PAGE_KINDS).sort()).toEqual(Object.keys(kinds.kinds).sort());
  });

  it.each(Object.keys(kinds.kinds))("%s reads the contract's tools and routes", (id) => {
    const table = UI_PAGE_KINDS[id as PageKind];
    expect(JSON.parse(JSON.stringify(table))).toEqual(kinds.kinds[id]);
  });

  it.each(Object.keys(kinds.kinds))(
    "%s routes every tool it lacks (but opening Design and comparing) to an action, and none it has",
    (id) => {
      const kind = kinds.kinds[id]!;
      const known = new Set(contract.map((action) => action.id as string));
      const lacking = kinds.tools.filter((tool) => !kind.tools.includes(tool));
      const routable = lacking.filter((tool) => tool !== "openInDesign" && tool !== "compare");
      expect(kind.tools.filter((tool) => !kinds.tools.includes(tool))).toEqual([]);
      for (const tool of routable) expect(known.has(kind.routes[tool] ?? "")).toBe(true);
      expect(Object.keys(kind.routes).sort()).toEqual([...routable].sort());
    }
  );

  it("answers a tool by the kind, and nothing before the kind is named", () => {
    expect(pageHas("code.mockup", "edit")).toBe(true);
    expect(pageHas("code.mockup", "improve")).toBe(false);
    expect(pageHas("repo.page", "comment")).toBe(false);
    expect(pageHas("design.page", "openInDesign")).toBe(false);
    expect(PAGE_TOOLS.filter((tool) => pageHas("code.mockup", tool))).toContain("compare");
    for (const kind of ["chat.page", "design.page", "repo.page", "office.file"] as const) {
      expect(pageHas(kind, "compare")).toBe(false);
    }
    for (const tool of PAGE_TOOLS) expect(pageHas(null, tool)).toBe(false);
  });

  it("gives a PowerPoint file its way into Design and nothing else", () => {
    expect(PAGE_TOOLS.filter((tool) => pageHas("office.file", tool))).toEqual(["openInDesign"]);
    expect(pageRoutes("office.file")).toEqual(["design.open"]);
    expect(pageRoutes("office.file", ["design.open"])).toEqual([]);
  });

  it("lists each routed action once, never the primary again", () => {
    expect(pageRoutes("repo.page")).toEqual(["design.open", "design.improveInDesign"]);
    expect(pageRoutes("repo.page", ["design.open"])).toEqual(["design.improveInDesign"]);
    expect(pageRoutes("code.mockup", ["design.open"])).toEqual(["design.improveInDesign"]);
    expect(pageRoutes("chat.page")).toEqual([]);
    expect(pageRoutes(null)).toEqual([]);
  });
});
