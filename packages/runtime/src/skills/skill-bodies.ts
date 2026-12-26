/**
 * The skill bodies of one conversation as it carries them: rendered under the
 * body budget of its live prompt window, and cached until the files change.
 */
import type { DiscoveredSkillMeta } from "./lazy-loader.js";
import type { SkillSettings } from "./types.js";
import { resolveSkillInjectionTokenBudget } from "./skill-injection-budget.js";
import type { SkillProjectView } from "./skill-project-view.js";
import {
  lightSkillWithBody,
  renderDelimitedSkillBody,
  renderSkillBodies,
  skillBodyCacheKey
} from "./skill-body.js";
import type { SkillBodySpan } from "./skill-history.js";

/** What rendering reads of the conversation's project. */
export interface SkillBodiesDeps {
  project: Pick<
    SkillProjectView,
    "settings" | "root" | "getSurfaceMode" | "metaById" | "isDisabled"
  >;
}

export class SkillBodies {
  /** Rendered bodies by skill, so a submit does not re-resolve SKILL.md files while they are unchanged. */
  private readonly rendered = new Map<string, string>();
  /** Live prompt window (tokens) from the last submit; scales the body budget. */
  private maxPromptTokens: number | undefined;

  constructor(private readonly deps: SkillBodiesDeps) {}

  setPromptWindow(maxPromptTokens: number | undefined): void {
    this.maxPromptTokens = maxPromptTokens;
  }

  /** Forget the rendered bodies (skill files may have changed). */
  clear(): void {
    this.rendered.clear();
  }

  private injectionSettings(): SkillSettings {
    const { settings } = this.deps.project;
    return {
      ...settings,
      tokenBudget: resolveSkillInjectionTokenBudget(this.maxPromptTokens, settings.tokenBudget)
    };
  }

  /** One delimited body; null when the skill is off, unknown, or its scaffold does not fit the budget. */
  render(skillId: string): SkillBodySpan | null {
    const { project } = this.deps;
    const meta = project.metaById(skillId);
    if (!meta || !project.settings.enabled || project.isDisabled(meta.id)) return null;
    const settings = this.injectionSettings();
    const mode = project.getSurfaceMode();
    const key = skillBodyCacheKey(meta, mode, settings.tokenBudget, project.root);
    let text = this.rendered.get(key);
    if (text === undefined) {
      text = renderDelimitedSkillBody(meta, settings, mode, project.root);
      this.rendered.set(key, text);
    }
    return text ? { id: meta.id, text } : null;
  }

  /** The sections of `active` as one block, without any base prompt prefix. */
  block(active: readonly DiscoveredSkillMeta[]): string {
    const { project } = this.deps;
    if (active.length === 0) return "";
    const lightSkills = active.map((m) => lightSkillWithBody(m, project.root));
    return renderSkillBodies(
      lightSkills,
      this.injectionSettings(),
      project.getSurfaceMode(),
      project.root
    ).block;
  }
}
