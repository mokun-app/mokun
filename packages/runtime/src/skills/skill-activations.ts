/**
 * What one conversation has switched on: the skills active this turn, what
 * keeps them active across turns, and the skills only opened for reading.
 */
export class SkillActivations {
  private readonly active = new Set<string>();
  /** Explicit activations; they stay active across follow-up turns until {@link clear}. */
  private readonly sticky = new Set<string>();
  /**
   * Skills a tool result delivered to the model (the design medium entry):
   * their files are readable with `read_skill_file`, but the skill is never
   * active, so the body is not carried across compaction.
   */
  private readonly opened = new Set<string>();
  /**
   * Skills a structural fact of THIS conversation's project keeps active —
   * today the design skill of a Design tab project. Restored on every submit
   * and kept across `/clear`; never chosen from the catalog. Per conversation:
   * one runtime serves chats of several projects, so a deck project's skill
   * must never reach a website project's chat.
   */
  private structural: string[] = [];
  /**
   * User-invoked-only skills the project's structural fact lets the model
   * load itself — today the output-type skills of a Design tab project of type
   * `auto`, whose skill picks the medium and loads that type's skill. Never
   * active by itself.
   */
  private admissible: string[] = [];

  setStructural(ids: readonly string[], admissible: readonly string[]): void {
    this.structural = [...new Set(ids)].sort();
    this.admissible = [...new Set(admissible)].sort();
  }

  activate(skillId: string): void {
    this.active.add(skillId);
    this.sticky.add(skillId);
  }

  open(skillId: string): void {
    this.opened.add(skillId);
  }

  /** Make the sticky and structural skills that are still `usable` the active set. */
  restore(usable: (skillId: string) => boolean): void {
    this.active.clear();
    for (const id of [...this.sticky, ...this.structural]) {
      if (usable(id)) this.active.add(id);
    }
  }

  /** Forget what the conversation activated and opened; the structural facts stay. */
  clear(): void {
    this.active.clear();
    this.sticky.clear();
    this.opened.clear();
  }

  hasActive(): boolean {
    return this.active.size > 0;
  }

  isActive(skillId: string): boolean {
    return this.active.has(skillId);
  }

  isOpened(skillId: string): boolean {
    return this.opened.has(skillId);
  }

  isAdmissible(skillId: string): boolean {
    return this.admissible.includes(skillId);
  }
}
