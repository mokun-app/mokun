import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS_LANDING,
  appLanding,
  destinationFromKey,
  destinationKey,
  firstProjectLanding,
  landingForSurface,
  projectGroupLabel,
  projectGroupPanes,
  projectLanding,
  settingsProjectName
} from "./settings-destination.js";
import { customizePanes } from "./shell-modal.js";

describe("settings destinations", () => {
  it("lists a project group on the Design tab only", () => {
    expect(projectGroupPanes("design")).toEqual(["memory", "index", "mcp", "skills"]);
    expect(projectGroupPanes("code")).toEqual([]);
    expect(projectGroupPanes("chat")).toEqual([]);
    expect(customizePanes("code").length).toBeGreaterThan(0);
    expect(firstProjectLanding("design")?.destination).toEqual({ kind: "project", pane: "memory" });
    expect(firstProjectLanding("code")).toBeNull();
  });

  it("lands a project pane on its page, and Security on the app's Shell page", () => {
    expect(projectLanding("mcp")).toEqual({ destination: { kind: "project", pane: "mcp" } });
    expect(projectLanding("security")).toEqual(appLanding("shell"));
  });

  it("drops a project page the new surface does not offer", () => {
    const memory = projectLanding("memory");
    expect(landingForSurface(memory, "design")).toBe(memory);
    expect(landingForSurface(memory, "code")).toBe(DEFAULT_SETTINGS_LANDING);
    const app = appLanding("shell");
    expect(landingForSurface(app, "code")).toBe(app);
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
