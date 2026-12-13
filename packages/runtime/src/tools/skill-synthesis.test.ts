import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { mokunConfigDir } from "./document/config-dir.js";
import { handleSynthesizeSkill } from "./skill-synthesis.js";

const ARGS = {
  skillName: "React Router Patterns",
  description: "Nested routes: loaders, errors # and more",
  content: "# Routes\n\nUse loaders."
};

describe("synthesize_skill", () => {
  it("stages a discoverable <name>/SKILL.md package and hands it to the host installer", async () => {
    let seen: { names: string[]; body: string } | undefined;
    let stagedRoot = "";
    const out = await handleSynthesizeSkill(ARGS, async (packageDir) => {
      stagedRoot = packageDir;
      const names = readdirSync(packageDir);
      seen = { names, body: readFileSync(path.join(packageDir, names[0]!, "SKILL.md"), "utf8") };
      return { success: true, skillId: "react-router-patterns" };
    });

    expect(seen?.names).toEqual(["react-router-patterns"]);
    expect(seen?.body).toContain('name: "react-router-patterns"');
    expect(seen?.body).toContain('description: "Nested routes: loaders, errors # and more"');
    expect(seen?.body.endsWith("# Routes\n\nUse loaders.")).toBe(true);
    expect(JSON.parse(out)).toMatchObject({ success: true });
    expect(existsSync(stagedRoot)).toBe(false);
  });

  it("stages under the config dir, out of the sandbox-writable temp dir", async () => {
    let stagedRoot = "";
    await handleSynthesizeSkill(ARGS, async (packageDir) => {
      stagedRoot = packageDir;
      return { success: true };
    });
    expect(stagedRoot.startsWith(path.join(mokunConfigDir(), "staging"))).toBe(true);
  });

  it("fails closed without a host installer or with missing fields", async () => {
    expect(await handleSynthesizeSkill(ARGS, undefined)).toMatch(/not available/);
    const install = async () => ({ success: true });
    expect(await handleSynthesizeSkill({ ...ARGS, content: " " }, install)).toMatch(
      /requires content/
    );
  });

  it("reports an install failure", async () => {
    const out = await handleSynthesizeSkill(ARGS, async () => ({ success: false, error: "boom" }));
    expect(out).toBe("Failed to synthesize skill: boom");
  });
});
