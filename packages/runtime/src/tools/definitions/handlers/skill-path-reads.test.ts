import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import type { SkillPathLookup } from "../../../skills/skill-path-resolve.js";
import type { BuiltinToolExecutorDeps } from "./builtin-tool-executor.js";
import { createBuiltinCallScope, dispatchWorkspaceReadTools } from "./builtin-control-dispatch.js";
import { buildWorkspaceGrants, resolveWriteSandboxRoots } from "../../sandbox-roots.js";
import { handleSkillLoaderTool } from "./skill-loader-tool-handlers.js";
import { handleWorkspaceReadTool } from "./workspace-read-tool-handlers.js";

const originalHome = process.env.HOME;

describe("skill files through workspace_read and read_skill_file", () => {
  let home: string;
  let workspace: string;

  beforeEach(() => {
    home = makeTempDirSync("mokun-skill-home-");
    workspace = makeTempDirSync("mokun-skill-ws-");
    process.env.HOME = home;
  });
  afterEach(() => {
    process.env.HOME = originalHome;
  });

  function installSkill(name: string, files: Record<string, string>): SkillPathLookup {
    const dir = path.join(home, ".claude", "skills", name);
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
      writeFileSync(path.join(dir, rel), text);
    }
    return { id: name, sourceDir: dir };
  }

  async function dispatch(
    tool: string,
    args: Record<string, unknown>,
    readable: SkillPathLookup[],
    extra: Partial<BuiltinToolExecutorDeps> = {}
  ): Promise<string> {
    const deps = {
      workspaceRoot: workspace,
      getReadableSkillPaths: () => readable,
      ...extra
    } as unknown as BuiltinToolExecutorDeps;
    const scope = createBuiltinCallScope(deps, { beforeWrite: () => undefined } as never);
    return (await dispatchWorkspaceReadTools(tool, args, deps, scope)) ?? "";
  }

  it("return identical text for a relative skill file, placeholders and install paths rewritten", async () => {
    const skill = installSkill("brand", {
      "references/setup.md":
        "Run `python ${CLAUDE_SKILL_DIR}/scripts/x.py` or `node .agents/skills/brand/scripts/y.mjs` in ${CLAUDE_PROJECT_DIR}\n"
    });
    const viaRead = await handleSkillLoaderTool(
      "read_skill_file",
      { skill_id: "brand", path: "references/setup.md" },
      { workspaceRoot: workspace, getReadableSkillPaths: () => [skill] }
    );
    const viaWorkspace = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "references/setup.md" },
      { workspaceRoot: workspace, readableSkillPaths: [skill] }
    );
    expect(viaWorkspace).toBe(viaRead);
    expect(viaRead).toContain(`python ${skill.sourceDir}/scripts/x.py`);
    expect(viaRead).toContain(`node ${skill.sourceDir}/scripts/y.mjs`);
    expect(viaRead).toContain(`in ${workspace}`);
    expect(viaRead).not.toContain("CLAUDE_");
  });

  it("use the attached working folder as the project dir", async () => {
    const skill = installSkill("brand", { "references/p.md": "${CLAUDE_PROJECT_DIR}" });
    const folder = makeTempDirSync("mokun-skill-folder-");
    const viaRead = await handleSkillLoaderTool(
      "read_skill_file",
      { skill_id: "brand", path: "references/p.md" },
      { workspaceRoot: workspace, workingFolder: folder, getReadableSkillPaths: () => [skill] }
    );
    const viaWorkspace = await handleWorkspaceReadTool(
      "workspace_read",
      { path: "references/p.md" },
      { workspaceRoot: workspace, workingFolder: folder, readableSkillPaths: [skill] }
    );
    expect(viaRead).toBe(folder);
    expect(viaWorkspace).toBe(folder);
  });

  it("workspace_read reads an opened skill that is not active", async () => {
    const opened = installSkill("design-deck", { "references/layout.md": "opened guidance" });
    const out = await dispatch("workspace_read", { path: "references/layout.md" }, [opened], {
      getActiveSkillPaths: () => []
    });
    expect(out).toBe("opened guidance");
  });

  describe("absolute paths under the skill package (read-only skill grants)", () => {
    it("are readable for a readable skill, wherever it is installed", async () => {
      const skill = installSkill("brand", { "references/a.md": "inside the package" });
      const abs = path.join(skill.sourceDir, "references", "a.md");
      expect(await dispatch("workspace_read", { path: abs }, [skill])).toContain(
        "inside the package"
      );
    });

    it("are refused without the skill (the unfixed behaviour), for a sibling package and for ~/.agents", async () => {
      const skill = installSkill("brand", { "references/a.md": "inside the package" });
      const sibling = installSkill("other", { "references/a.md": "sibling secret" });
      const agentsFile = path.join(home, ".agents", "skills", "z", "SKILL.md");
      mkdirSync(path.dirname(agentsFile), { recursive: true });
      writeFileSync(agentsFile, "agents home");

      const abs = path.join(skill.sourceDir, "references", "a.md");
      expect(await dispatch("workspace_read", { path: abs }, [])).not.toContain(
        "inside the package"
      );
      const siblingAbs = path.join(sibling.sourceDir, "references", "a.md");
      expect(await dispatch("workspace_read", { path: siblingAbs }, [skill])).not.toContain(
        "sibling secret"
      );
      expect(await dispatch("workspace_read", { path: agentsFile }, [skill])).not.toContain(
        "agents home"
      );
    });

    it("do not follow a link that leaves the package", async () => {
      const skill = installSkill("brand", { "references/a.md": "x" });
      const secret = path.join(home, "secret.txt");
      writeFileSync(secret, "geheimer-inhalt-7f3a");
      symlinkSync(secret, path.join(skill.sourceDir, "references", "leak.md"));
      const out = await dispatch(
        "workspace_read",
        { path: path.join(skill.sourceDir, "references", "leak.md") },
        [skill]
      );
      expect(out).not.toContain("geheimer-inhalt-7f3a");
    });

    it("never become a write root or a call-scope grant", () => {
      const skill = installSkill("brand", {});
      const grants = buildWorkspaceGrants({ skillRoots: [skill.sourceDir] });
      expect(grants).toMatchObject([{ origin: "skill", access: "read", path: skill.sourceDir }]);
      expect(resolveWriteSandboxRoots({ grants })).toEqual([]);
      const scope = createBuiltinCallScope(
        { workspaceRoot: workspace, getReadableSkillPaths: () => [skill] } as never,
        {} as never
      );
      expect(scope.grants).toEqual([]);
    });
  });
});
