import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { normalizeSkillDirName } from "../skills/skill-identity.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { makeHostStagingDirSync } from "../platform/host-staging.js";

/** Outcome of the host's skill install routine (`installSkillPackage` + `finishSkillInstall`). */
export interface SynthesizedSkillInstallResult {
  success: boolean;
  skillId?: string;
  error?: string;
}

/**
 * Installs a staged skill package through the host's one install owner.
 * The skill is available from the next message like any installed one; the
 * user can review or delete it under Customize › Skills.
 */
export type InstallSynthesizedSkill = (
  packageDir: string
) => Promise<SynthesizedSkillInstallResult>;

interface SynthesizeSkillArgs {
  skillName: string;
  description: string;
  content: string;
}

function parseArgs(args: Record<string, unknown>): SynthesizeSkillArgs | string {
  const skillName = typeof args.skillName === "string" ? args.skillName.trim() : "";
  const description = typeof args.description === "string" ? args.description.trim() : "";
  const content = typeof args.content === "string" ? args.content : "";
  if (!skillName) return "synthesize_skill requires skillName.";
  if (!description) return "synthesize_skill requires description.";
  if (!content.trim()) return "synthesize_skill requires content.";
  return { skillName, description, content };
}

/** Stage `<dir>/<name>/SKILL.md` — the package shape discovery and the installer read. */
function stageSkillPackage(args: SynthesizeSkillArgs): { root: string; name: string } {
  const name = normalizeSkillDirName(args.skillName);
  const root = makeHostStagingDirSync("mokun-synth-skill-");
  const skillDir = path.join(root, name);
  mkdirSync(skillDir, { recursive: true });
  // JSON strings are valid YAML double-quoted scalars, so a description with
  // `:` or `#` cannot break the frontmatter.
  const frontmatter = `---\nname: ${JSON.stringify(name)}\ndescription: ${JSON.stringify(args.description)}\n---\n\n`;
  writeFileSync(path.join(skillDir, "SKILL.md"), frontmatter + args.content, "utf-8");
  return { root, name };
}

export async function handleSynthesizeSkill(
  args: Record<string, unknown>,
  install: InstallSynthesizedSkill | undefined
): Promise<string> {
  if (!install)
    return "Failed to synthesize skill: skill installs are not available in this runtime.";
  const parsed = parseArgs(args);
  if (typeof parsed === "string") return `Failed to synthesize skill: ${parsed}`;
  let staged: { root: string; name: string } | undefined;
  try {
    staged = stageSkillPackage(parsed);
    const result = await install(staged.root);
    if (!result.success) {
      return `Failed to synthesize skill: ${result.error ?? "install failed"}`;
    }
    const skillId = result.skillId ?? staged.name;
    return JSON.stringify({
      success: true,
      skillId,
      message: `Saved skill "${skillId}". It is available from the next message; the user can review or delete it under Customize → Skills.`
    });
  } catch (err) {
    return `Failed to synthesize skill: ${unknownErrorMessage(err)}`;
  } finally {
    if (staged) rmSync(staged.root, { recursive: true, force: true });
  }
}
