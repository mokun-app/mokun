import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { readChatProjectIndex } from "./chat-project-index.js";
import { createDesignSystemSetupProject } from "./design-system-setup.js";

describe("design system setup project (host-side attach)", () => {
  it("creates the design_system project with its brief, brief files and read-only paths", async () => {
    const configDir = makeTempDirSync("mokun-setup-");
    const repo = path.join(configDir, "design-sources", "acme");
    mkdirSync(repo, { recursive: true });
    const logo = path.join(configDir, "logo.svg");
    writeFileSync(logo, "<svg/>");
    const prepare = vi.fn(async () => ({
      success: true,
      brief: "Build the Acme design system.",
      readOnlyPaths: [repo, path.join(configDir, "gone")],
      files: [logo],
      warnings: ["https://github.com/x/y: not found"]
    }));

    const result = await createDesignSystemSetupProject(
      configDir,
      {
        name: "Acme",
        githubUrls: ["https://github.com/acme/ui"],
        urls: ["https://acme.example/"],
        icon: "palette"
      },
      prepare
    );

    expect(prepare).toHaveBeenCalledWith(
      { name: "Acme", githubUrls: ["https://github.com/acme/ui"], urls: ["https://acme.example/"] },
      { configDir }
    );
    expect(result.success).toBe(true);
    expect(result.project).toMatchObject({
      name: "Acme",
      design: { outputType: "design_system" },
      pendingBrief: "Build the Acme design system."
    });
    // Unreachable inputs are named, never silently dropped.
    expect(result.warnings).toHaveLength(2);
    const record = readChatProjectIndex(configDir).projects.find((p) => p.name === "Acme")!;
    expect(record.pendingBrief).toBe("Build the Acme design system.");
    expect(record.pendingBriefFiles).toHaveLength(1);
    expect(
      (record.readOnlyPaths as Array<{ path: string }>).map((entry) => path.resolve(entry.path))
    ).toEqual([path.resolve(repo)]);
  });

  it("creates nothing when the sources could not be prepared", async () => {
    const configDir = makeTempDirSync("mokun-setup-");
    const result = await createDesignSystemSetupProject(configDir, { name: "" }, async () => ({
      success: false,
      brief: "",
      readOnlyPaths: [],
      files: [],
      warnings: [],
      error: "name is required"
    }));
    expect(result).toEqual({ success: false, warnings: [], error: "name is required" });
    expect(readChatProjectIndex(configDir).projects.filter((p) => p.name !== "Mokun Chat")).toEqual(
      []
    );
  });
});
