import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS_LANDING,
  appLanding,
  destinationFromKey,
  destinationKey,
  firstProjectLanding,
  landingForSurface,
  pairedCategory,
  pairedPane,
  projectGroupLabel,
  projectGroupPanes,
  projectLanding,
  segmentPane,
  settingsProjectName
} from "./settings-destination.js";
import { customizePanes } from "./shell-modal.js";

describe("settings destinations", () => {
  it("folds the paired pane into its category and lists the rest as the project group", () => {
    expect(pairedPane("shell")).toBe("security");
    expect(pairedCategory("security")).toBe("shell");
    expect(pairedPane("backup")).toBeNull();
    expect(projectGroupPanes("code")).toEqual([
      "memory",
      "index",
      "subAgents",
      "mcp",
      "skills",
      "docsync"
    ]);
    expect(projectGroupPanes("design")).toEqual(["memory", "index", "mcp", "skills"]);
    // Every pair row names a pane no group lists, so nothing shows twice.
    for (const pane of projectGroupPanes("code")) expect(pairedCategory(pane)).toBeNull();
    expect(customizePanes("code").length).toBe(projectGroupPanes("code").length + 1);
  });

  it("lands a project pane on its page, or on the paired segment", () => {
    expect(projectLanding("mcp")).toEqual({
      destination: { kind: "project", pane: "mcp" },
      scope: "thisProject"
    });
    expect(projectLanding("security")).toEqual({
      destination: { kind: "app", category: "shell" },
      scope: "thisProject"
    });
    expect(appLanding("backup").scope).toBe("allProjects");
    expect(firstProjectLanding("code")?.destination).toEqual({ kind: "project", pane: "memory" });
  });

  it("offers the segment only where the surface has the project pane", () => {
    expect(segmentPane("shell", "code")).toBe("security");
    expect(segmentPane("shell", "design")).toBeNull();
    const segment = projectLanding("security");
    expect(landingForSurface(segment, "code")).toBe(segment);
    expect(landingForSurface(segment, "design")).toEqual(appLanding("shell"));
  });

  it("drops a project page the new surface does not offer", () => {
    const sub = projectLanding("subAgents");
    expect(landingForSurface(sub, "code")).toBe(sub);
    expect(landingForSurface(sub, "design")).toBe(DEFAULT_SETTINGS_LANDING);
  });

  it("names the group and the project from the sidebar header's own order", () => {
    expect(projectGroupLabel("Atlas")).toBe("This project · Atlas");
    expect(projectGroupLabel(null)).toBe("This project");
    expect(settingsProjectName({ design: "Poster", project: "Atlas", workspace: "app" })).toBe(
      "Poster"
    );
    expect(settingsProjectName({ design: null, project: "", workspace: "app" })).toBe("app");
    expect(settingsProjectName({ design: undefined, project: null, workspace: "" })).toBeNull();
  });

  it("round-trips a destination through the compact picker's key", () => {
    for (const destination of [
      { kind: "app", category: "backup" },
      { kind: "project", pane: "memory" }
    ] as const) {
      expect(destinationFromKey(destinationKey(destination))).toEqual(destination);
    }
    expect(destinationFromKey("nonsense")).toBeNull();
  });
});
