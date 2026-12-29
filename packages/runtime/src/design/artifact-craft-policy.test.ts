import { describe, expect, it } from "vitest";
import { PAGE_DRAFTING_RULE } from "./page-drafting-rule.js";
import { DESIGN_OUTPUT_TYPES } from "../contracts/design-output-type.js";
import {
  ARTIFACT_CRAFT_FAMILIES,
  buildArtifactCraftToolResult,
  getArtifactCraftDoctrine,
  isSpecRendererCraftFamily,
  normalizeArtifactCraftFamily,
  restrictDoctrineToOfferedTools
} from "./artifact-craft-policy.js";
import {
  DASHBOARD_CRAFT_DOCTRINE,
  PLANNER_CRAFT_DOCTRINE,
  TRACKER_CRAFT_DOCTRINE
} from "./artifact-craft-page-doctrine.js";
import { PAGE_REFERENCE_SHELL } from "./artifact-craft-page-shell.js";
import { APP_PALETTE } from "../utils/app-palette.generated.js";
import { appPaletteTokens } from "../utils/app-palette-css.js";
import { WHITEBOARD_CRAFT_DOCTRINE } from "../whiteboard/whiteboard-craft.js";

describe("artifact craft policy", () => {
  it("normalizes family aliases", () => {
    expect(normalizeArtifactCraftFamily("dashboard")).toBe("dashboard");
    expect(normalizeArtifactCraftFamily("dashboard-html")).toBe("dashboard");
    expect(normalizeArtifactCraftFamily("presentation")).toBe("html_presentation");
    expect(normalizeArtifactCraftFamily("itinerary")).toBe("planner");
    expect(normalizeArtifactCraftFamily("workbench")).toBe("tracker");
    expect(normalizeArtifactCraftFamily("word")).toBe("document");
    expect(normalizeArtifactCraftFamily("docx")).toBe("document");
    expect(normalizeArtifactCraftFamily("nope")).toBeNull();
  });

  it("resolves every Design tab output type to an existing family", () => {
    for (const type of DESIGN_OUTPUT_TYPES)
      expect(normalizeArtifactCraftFamily(type)).not.toBeNull();
    expect(normalizeArtifactCraftFamily("website")).toBe("interactive_page");
    expect(normalizeArtifactCraftFamily("wireframe")).toBe("whiteboard");
    expect(normalizeArtifactCraftFamily("resume")).toBe("print_page");
    expect(normalizeArtifactCraftFamily("research")).toBe("print_page");
  });

  it("asks a cited page to resolve every citation to a linked source", () => {
    const result = buildArtifactCraftToolResult("research");
    expect(result.family).toBe("print_page");
    expect(result.craft).toMatch(/citation marker[^\n]*title and link/);
  });

  it("gives a surface without the Word renderer the printed-page doctrine for documents", () => {
    // Plain chat keeps Word.
    expect(buildArtifactCraftToolResult("document").family).toBe("document");
    expect(buildArtifactCraftToolResult("document").craft).toContain("create_document");
    // A Design tab project offers no create_document.
    const design = { unofferedTools: new Set(["create_document"]) };
    for (const family of ["document", "word", "docx", "print"]) {
      const result = buildArtifactCraftToolResult(family, design);
      expect(result.family, family).toBe("print_page");
      expect(result.craft, family).not.toContain("create_document");
    }
    const listed = buildArtifactCraftToolResult("list", design);
    expect(listed.families?.map((entry) => entry.id)).not.toContain("document");
    expect(buildArtifactCraftToolResult("nope", design).message).not.toContain("docx");
  });

  it("drops doctrine lines that name a tool the session does not offer", () => {
    const full = buildArtifactCraftToolResult("dashboard").craft ?? "";
    expect(full).toContain("run_analysis");
    const trimmed = buildArtifactCraftToolResult("dashboard", {
      unofferedTools: new Set(["run_analysis"])
    }).craft;
    expect(trimmed).not.toContain("run_analysis");
    expect(trimmed).toContain("Answer strip");
    expect(trimmed?.split("\n").length).toBeLessThan(full.split("\n").length);
    // A plain-word tool name only counts when backticked.
    expect(
      restrictDoctrineToOfferedTools("use the browser\nrun `browser` now", new Set(["browser"]))
    ).toBe("use the browser");
  });

  it("exposes full doctrine without HTML templates", () => {
    const pageFamilies = ["dashboard", "planner", "tracker"];
    for (const family of ARTIFACT_CRAFT_FAMILIES) {
      const doctrine = getArtifactCraftDoctrine(family);
      expect(doctrine).toMatch(/## Job/);
      expect(doctrine).toMatch(/## Anti-patterns/);
      // Only the hand-written page families carry a reference shell.
      expect(doctrine.includes("<!doctype"), family).toBe(pageFamilies.includes(family));
    }
  });

  it("lists families and returns doctrine via the tool result helper", () => {
    const listed = buildArtifactCraftToolResult("list");
    expect(listed.success).toBe(true);
    expect(listed.families?.map((entry) => entry.id)).toEqual([...ARTIFACT_CRAFT_FAMILIES]);

    const dashboard = buildArtifactCraftToolResult("dashboard");
    expect(dashboard.success).toBe(true);
    expect(dashboard.craft).toContain("Answer strip");
    expect(dashboard.message).toContain("do not paste this as page copy");

    const unknown = buildArtifactCraftToolResult("spreadsheet");
    expect(unknown.success).toBe(false);
    expect(unknown.error).toContain("Unknown craft family");
  });

  it("tells how to draft with every hand-written page, once per session", () => {
    const told = ARTIFACT_CRAFT_FAMILIES.filter(
      (family) => buildArtifactCraftToolResult(family).drafting === PAGE_DRAFTING_RULE
    );
    expect(told).toEqual([
      "dashboard",
      "planner",
      "tracker",
      "html_presentation",
      "interactive_page",
      "print_page"
    ]);
    // A design project was told with its workspace summary.
    expect(
      buildArtifactCraftToolResult("dashboard", { draftingRuleTold: true }).drafting
    ).toBeUndefined();
  });

  it("serves each doctrine from its owner module", () => {
    const owners = {
      dashboard: DASHBOARD_CRAFT_DOCTRINE,
      planner: PLANNER_CRAFT_DOCTRINE,
      tracker: TRACKER_CRAFT_DOCTRINE,
      whiteboard: WHITEBOARD_CRAFT_DOCTRINE
    } as const;
    const aliases = {
      dashboard: ["dashboard", "dashboard-html", "analytics", "kpi"],
      planner: ["planner", "planner-html", "itinerary"],
      tracker: ["tracker", "tracker-html", "workbench"],
      whiteboard: ["whiteboard", "white_board", "wireframe"]
    } as const;
    for (const [family, doctrine] of Object.entries(owners)) {
      expect(getArtifactCraftDoctrine(family as keyof typeof owners)).toBe(doctrine);
      for (const alias of aliases[family as keyof typeof aliases]) {
        const result = buildArtifactCraftToolResult(alias);
        expect(result.family, alias).toBe(family);
        expect(result.craft, alias).toBe(doctrine);
      }
    }
  });

  it("teaches the page families a hand-written page, not a renderer spec", () => {
    for (const family of ["dashboard", "planner", "tracker"] as const) {
      const doctrine = getArtifactCraftDoctrine(family);
      expect(doctrine, family).not.toMatch(/create_(dashboard|planner|tracker)_artifact|JSON spec/);
      expect(isSpecRendererCraftFamily(family), family).toBe(false);
    }
    expect(isSpecRendererCraftFamily("whiteboard")).toBe(true);
  });

  it("filters unoffered tools out of owner-held doctrine like any other family", () => {
    const trimmed = getArtifactCraftDoctrine("dashboard", {
      unofferedTools: new Set(["run_analysis"])
    });
    expect(trimmed).not.toContain("run_analysis");
    expect(trimmed.length).toBeLessThan(DASHBOARD_CRAFT_DOCTRINE.length);
  });

  it("gives each hand-written page family its own block plus the shared rules once", () => {
    const sharedHeading = "## Shared rules (all hand-written pages)";
    const own = {
      dashboard: "# Dashboard craft",
      planner: "# Planner craft",
      tracker: "# Tracker"
    };
    for (const [family, heading] of Object.entries(own)) {
      const doctrine = getArtifactCraftDoctrine(family as keyof typeof own);
      expect(doctrine.startsWith(heading), family).toBe(true);
      expect(doctrine.split(sharedHeading).length - 1, family).toBe(1);
      expect(doctrine.split("<!doctype").length - 1, family).toBe(1);
      expect(doctrine, family).toContain("the key the artifact tool result names");
      expect(doctrine, family).toContain("connect-src");
      expect(doctrine, family).toContain("env(safe-area-inset-bottom)");
      expect(doctrine, family).toContain("Intl.NumberFormat");
      expect(doctrine, family).toContain("workspace_browser_verify");
    }
    expect(getArtifactCraftDoctrine("dashboard")).toContain("Chart choice per question");
    expect(getArtifactCraftDoctrine("planner")).toContain("@media print");
    expect(getArtifactCraftDoctrine("tracker")).toContain("Use it twice");
  });

  it("renders the reference shell from the app palette", () => {
    const shell = PAGE_REFERENCE_SHELL;
    expect(shell).toContain("prefers-color-scheme:dark");
    expect(shell).toContain("localStorage");
    expect(shell).toContain("viewport-fit=cover");
    expect(shell).toContain(appPaletteTokens("light"));
    expect(shell.split(appPaletteTokens("dark")).length - 1).toBe(2);
    expect(shell).toContain(APP_PALETTE.light.windowBackground);
    expect(shell).toContain(APP_PALETTE.dark.panelBackground);
    for (const family of ["dashboard", "planner", "tracker"] as const)
      expect(getArtifactCraftDoctrine(family)).toContain(shell);
  });

  it("keeps the doctrine readable when chat does not offer the verify tool", () => {
    const trimmed = getArtifactCraftDoctrine("tracker", {
      unofferedTools: new Set(["workspace_browser_verify"])
    });
    expect(trimmed).not.toContain("workspace_browser_verify");
    expect(trimmed).toContain("## Shared rules");
    expect(trimmed).toContain("<!doctype");
  });
});
