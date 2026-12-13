/**
 * What each kind of page the Canvas shows can do (`pageKinds` in
 * `contracts/ui-actions.json`; `ui-actions.test.ts` pins this table to it).
 * The runtime names the kind once (`canvasPageKind`); a surface asks
 * `pageHas` for a tool and `pageRoutes` for the actions that lead to the
 * tools its kind lacks, and never derives either from a path.
 */

import type { UiActionId } from "./ui-actions.js";

export type PageKind = "chat.page" | "design.page" | "code.mockup" | "repo.page" | "office.file";

export type PageTool =
  | "select"
  | "comment"
  | "edit"
  | "versions"
  | "improve"
  | "export"
  | "present"
  | "device"
  | "changes"
  | "openInDesign"
  | "compare";

/** Every tool a page can have, in the contract's order. */
export const PAGE_TOOLS: readonly PageTool[] = [
  "select",
  "comment",
  "edit",
  "versions",
  "improve",
  "export",
  "present",
  "device",
  "changes",
  "openInDesign",
  "compare"
];

interface PageKindDefinition {
  readonly tools: readonly PageTool[];
  /** The action that leads to where a tool the kind lacks exists. */
  readonly routes: Readonly<Partial<Record<PageTool, UiActionId>>>;
}

/** Compare with the running app exists for a code mockup alone. */
const WITHOUT_COMPARE = PAGE_TOOLS.filter((tool) => tool !== "compare");
const WITHOUT_OPEN = WITHOUT_COMPARE.filter((tool) => tool !== "openInDesign");

/** A PowerPoint file has only its way into Design; every other tool is where its deck opens. */
const OFFICE_ROUTES = {
  select: "design.open",
  comment: "design.open",
  edit: "design.open",
  versions: "design.open",
  improve: "design.open",
  export: "design.open",
  present: "design.open",
  device: "design.open",
  changes: "design.open"
} as const;

export const UI_PAGE_KINDS = {
  "chat.page": { tools: WITHOUT_COMPARE, routes: {} },
  "design.page": { tools: WITHOUT_OPEN, routes: {} },
  "code.mockup": {
    tools: PAGE_TOOLS.filter((tool) => tool !== "improve"),
    routes: { improve: "design.improveInDesign" }
  },
  "repo.page": {
    tools: ["select", "export", "present", "device", "changes", "openInDesign"],
    routes: {
      comment: "design.open",
      edit: "design.open",
      versions: "design.open",
      improve: "design.improveInDesign"
    }
  },
  "office.file": { tools: ["openInDesign"], routes: OFFICE_ROUTES }
} as const satisfies Record<PageKind, PageKindDefinition>;

/** Whether pages of `kind` have `tool`; an unknown kind (not named yet) has none. */
export function pageHas(kind: PageKind | null, tool: PageTool): boolean {
  if (kind === null) return false;
  const definition: PageKindDefinition = UI_PAGE_KINDS[kind];
  return definition.tools.includes(tool);
}

/**
 * The actions that lead to the tools `kind` lacks, each once, in tool order;
 * `except` (the bar's primary) is never repeated.
 */
export function pageRoutes(
  kind: PageKind | null,
  except: readonly UiActionId[] = []
): UiActionId[] {
  if (kind === null) return [];
  const definition: PageKindDefinition = UI_PAGE_KINDS[kind];
  const routed = PAGE_TOOLS.flatMap((tool) => {
    const route = definition.routes[tool];
    return route && !except.includes(route) ? [route] : [];
  });
  return [...new Set(routed)];
}

export function isPageKind(value: unknown): value is PageKind {
  return typeof value === "string" && value in UI_PAGE_KINDS;
}
