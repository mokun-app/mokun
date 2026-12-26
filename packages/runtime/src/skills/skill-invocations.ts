/**
 * The ways a conversation brings a skill in: `load_skill`, a tool result that
 * opens one, a typed slash command and a command activation.
 */
import { resolveSkillContent } from "./lazy-loader.js";
import { resolveSlashCommand, type SlashCommandResult } from "./slash-handler.js";
import { metadataToSkill } from "./skill-metadata.js";
import { describeUnresolvedSkillKey } from "./skill-lookup.js";
import { decideSkillLoad, type SkillLoadResult } from "./skill-load-decision.js";
import { invocationArgumentBinding, lightSkillWithBody } from "./skill-body.js";
import type { SkillActivations } from "./skill-activations.js";
import type { SkillProjectView } from "./skill-project-view.js";
import type { OpenedSkill } from "./types.js";

/** The project's skills to choose from, and the conversation state an invocation changes. */
export interface SkillInvocationsDeps {
  project: Pick<
    SkillProjectView,
    | "settings"
    | "root"
    | "getSurfaceMode"
    | "metaById"
    | "findMeta"
    | "visibleMeta"
    | "isMetaVisible"
  >;
  activations: SkillActivations;
}

export class SkillInvocations {
  constructor(private readonly deps: SkillInvocationsDeps) {}

  load(skillIdOrName: string): SkillLoadResult {
    const { project, activations } = this.deps;
    const { match: meta, candidates } = project.findMeta(skillIdOrName);
    if (!meta) {
      return {
        success: false,
        message: describeUnresolvedSkillKey(skillIdOrName, candidates, "load_skill")
      };
    }
    const result = decideSkillLoad(meta, {
      surfaceMode: project.getSurfaceMode(),
      active: activations.isActive(meta.id),
      admissible: activations.isAdmissible(meta.id)
    });
    if (result.success) activations.activate(meta.id);
    return result;
  }

  open(skillId: string): OpenedSkill | null {
    const { project, activations } = this.deps;
    const meta = project.metaById(skillId);
    if (!project.settings.enabled || !meta || !project.isMetaVisible(meta)) return null;
    activations.open(meta.id);
    return {
      id: meta.id,
      name: meta.name,
      sourceDir: meta.sourceDir,
      body: lightSkillWithBody(meta, project.root).content
    };
  }

  resolveSlash(input: string, options: { activate?: boolean } = {}): SlashCommandResult {
    const visible = this.deps.project.visibleMeta();
    const matched = resolveSlashCommand(input, visible.map(metadataToSkill));
    const meta = matched.skill ? visible.find((m) => m.id === matched.skill?.id) : undefined;
    const result = meta ? { ...matched, skill: resolveSkillContent(meta) } : matched;
    if (options.activate && result.matched && result.skill) {
      this.deps.activations.activate(result.skill.id);
    }
    return result;
  }

  activateForCommand(skillId: string, args: string): string | undefined {
    const meta = this.deps.project.metaById(skillId);
    if (!meta) return undefined;
    this.deps.activations.activate(skillId);
    return invocationArgumentBinding(meta, args);
  }

  activateSlash(input: string): SlashCommandResult & { argumentBinding?: string } {
    const result = this.resolveSlash(input, { activate: true });
    if (!result.matched || !result.skill) return result;
    const meta = this.deps.project.metaById(result.skill.id);
    const argumentBinding = meta
      ? invocationArgumentBinding(meta, result.arguments ?? "")
      : undefined;
    return argumentBinding ? { ...result, argumentBinding } : result;
  }
}
