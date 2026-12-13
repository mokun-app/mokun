import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { clearSkillCache } from "./lazy-loader.js";
import { SkillService } from "./service.js";
import { SkillHookConsent } from "./skill-hook-consent.js";
import { computeSkillHookTrustHash } from "./skill-hooks.js";
import { defaultSkillHookTrustDir, grantSkillHookTrust } from "./skill-hook-trust-store.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const SETTINGS = {
  enabled: true,
  tokenBudget: 10_000,
  maxSkillsPerTurn: 5,
  discoveryDirs: [".mokun/skills"]
};

function writeSkill(root: string, id: string, frontmatter: string[], body: string): string {
  const dir = path.join(root, ".mokun", "skills", id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, "SKILL.md"),
    ["---", `name: ${id}`, "description: d", ...frontmatter, "---", body].join("\n")
  );
  return dir;
}

describe("SkillService invocation semantics (disk skills)", () => {
  const originalHome = process.env.HOME;
  let project: string;

  beforeEach(() => {
    process.env.HOME = makeTempDirSync("mokun-svc-home-");
    project = makeTempDirSync("mokun-svc-proj-");
    clearSkillCache();
  });

  afterEach(() => {
    process.env.HOME = originalHome;
    clearSkillCache();
  });

  it("keeps the body byte-stable and returns the argument binding per invocation", () => {
    writeSkill(
      project,
      "deploy",
      ["argument-hint: [service] [env]"],
      "Deploy $0 to $1 ($ARGUMENTS) from ${CLAUDE_SKILL_DIR}."
    );
    const service = new SkillService({ ...SETTINGS }, project).discover();

    const slash = service.activateSlash('/deploy api "eu west"');
    expect(slash.argumentBinding).toBe(
      '[SKILL ARGUMENTS]\nSkill deploy invoked with arguments: $ARGUMENTS = «api "eu west"»; $0 = «api»; $1 = «eu west» — ' +
        "read the skill's placeholders with these values ($N = $ARGUMENTS[N], 0-based; any other position is empty)."
    );
    const first = service.renderBody("deploy")!.text;
    expect(first).toContain("Deploy $0 to $1 ($ARGUMENTS) from ");
    expect(first).not.toContain("${CLAUDE_SKILL_DIR}"); // path placeholders stay substituted

    const binding = service.activateForCommand("deploy", "web prod");
    expect(binding).toContain("$ARGUMENTS = «web prod»; $0 = «web»; $1 = «prod»");
    service.prepareForPrompt();
    expect(service.renderBody("deploy")!.text).toBe(first);
    expect(service.getInjectionText()).toContain("Deploy $0 to $1 ($ARGUMENTS)");
  });

  it("emits no binding for a body without placeholders", () => {
    writeSkill(project, "plain", [], "Run `awk '{print $1}'` on the log.");
    const service = new SkillService({ ...SETTINGS }, project).discover();
    expect(service.activateForCommand("plain", "some args")).toBeUndefined();
    expect(service.activateSlash("/plain more args").argumentBinding).toBeUndefined();
  });

  it("model load_skill leaves placeholders literal and adds nothing", () => {
    writeSkill(project, "fix", [], "Fix issue #$ARGUMENTS carefully.");
    const service = new SkillService({ ...SETTINGS }, project).discover();
    expect(service.loadSkill("fix").message).not.toContain("$ARGUMENTS");
    expect(service.renderBody("fix")!.text).toContain("Fix issue #$ARGUMENTS carefully.");
  });

  it("parses context/agent and contributes hooks only for project skills", async () => {
    const dir = writeSkill(
      project,
      "guard",
      [
        "context: fork",
        "agent: Explore",
        "hooks:",
        "  PreToolUse:",
        '    - matcher: "Bash"',
        "      hooks:",
        "        - type: command",
        '          command: "${CLAUDE_SKILL_DIR}/check.sh"'
      ],
      "Guard body."
    );
    const service = new SkillService({ ...SETTINGS }, project).discover();
    const meta = service.getById("guard");
    expect(meta?.executionContext).toBe("fork");
    expect(meta?.agent).toBe("Explore");

    expect(service.getActiveSkillHookOwners()).toEqual([]);
    service.loadSkill("guard");
    expect(service.getActiveSkillHookOwners().map((o) => o.id)).toEqual(["guard"]);
    // Checked into the project is not consent: nothing runs until the user approves.
    const consent = (svc: SkillService) =>
      new SkillHookConsent({ activeSkills: () => svc.getActiveSkillHookOwners() }).groups({
        workspaceRoot: project,
        configDir: defaultSkillHookTrustDir()
      });
    expect(await consent(service)).toEqual({});
    const untrustedPrompt = service.renderBody("guard")!.text;
    expect(untrustedPrompt).toContain("Execution context: fork");
    expect(untrustedPrompt).toContain("has not approved them");
    expect(untrustedPrompt).not.toContain("sha256:");

    // Consent lives in the user's config dir (HOME is stubbed per test).
    grantSkillHookTrust(project, "guard", computeSkillHookTrustHash(meta!)!);
    const trusted = new SkillService({ ...SETTINGS }, project).discover();
    trusted.loadSkill("guard");
    const groups = await consent(trusted);
    expect(groups.PreToolUse?.[0]?.matcher).toBe("shell_exec|shell_start");
    // Runs from Mokun's snapshot of the package, never from the workspace copy.
    const command = groups.PreToolUse?.[0]?.hooks[0]?.command ?? "";
    // …inserted quoted, so a path with spaces stays one word.
    expect(command).toMatch(/^"[^"]*\/\.mokun\/skill-hook-snapshots\/.*\/package"\/check\.sh$/);
    expect(command.startsWith(dir)).toBe(false);
    expect(trusted.renderBody("guard")!.text).toContain(
      "the user approved this skill package's hooks"
    );

    trusted.clearSessionSkills();
    expect(trusted.getActiveSkillHookOwners()).toEqual([]);
  });
});
