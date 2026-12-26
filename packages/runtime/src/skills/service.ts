/**
 * SkillService — central coordinator for the skill system: discovery, loading
 * and rendering of skill bodies for the conversation (`skill-history.ts` owns
 * where they land), slash command resolution and skill listing. Discovery
 * reads frontmatter only; rendering resolves the full SKILL.md body on demand
 * with file-mtime caching.
 */

import path from "node:path";
import type { ActiveSkillSnapshot, OpenedSkill, Skill, SkillSettings } from "./types.js";
import { type DiscoveredSkillMeta, clearSkillCache } from "./lazy-loader.js";
import type { SlashCommandResult } from "./slash-handler.js";
import {
  activeSkillOutputPolicy,
  type ActiveSkillOutputPolicy,
  type SkillOutputPolicyInput
} from "./skill-output-policy.js";
import {
  activeSkillDeclaredMcpServers,
  activeSkillDisallowedTools,
  activeSkillPaths,
  activeSkillPolicyInputs
} from "./active-skill-queries.js";
import type { SkillPathLookup } from "../utils/skill-grant-roots.js";
import {
  createSkillProgressiveDisclosureState,
  noteSkillDeliverableWrite,
  noteSkillReferenceRead,
  type SkillProgressiveDisclosureState
} from "./skill-progressive-disclosure.js";
import type { SkillHookOwner } from "./skill-hooks.js";
import { createSkillCatalog, pruneUnusedRoots, type SkillCatalog } from "./skill-catalog.js";
import type { ComposerCommandHint } from "../contracts/composer-command-hint.js";
import type { SkillSurfaceMode } from "./skill-surface.js";
import type { SkillLoadResult } from "./skill-load-decision.js";
import { SkillProjectView } from "./skill-project-view.js";
import { SkillActivations } from "./skill-activations.js";
import { SkillBodies } from "./skill-bodies.js";
import { SkillInvocations } from "./skill-invocations.js";
import type { SkillBodySpan } from "./skill-history.js";

/**
 * Central skill service. An instance is one conversation's view (active and
 * sticky skills, disclosure, injection cache) over a shared catalog, looking
 * at one project root; the instance the host constructs is the catalog owner
 * and its first view (the process root).
 */
export class SkillService {
  /** The project this conversation looks at: its skills and switches. */
  private readonly project: SkillProjectView;
  /** What this conversation has activated and opened. */
  private readonly activations = new SkillActivations();
  /** Tracks reference/* preload vs skill_output writes for progressive disclosure hints. */
  private progressiveDisclosure: SkillProgressiveDisclosureState =
    createSkillProgressiveDisclosureState();

  private readonly bodies: SkillBodies;
  private readonly invocations: SkillInvocations;

  constructor(settings: SkillSettings, baseDir?: string, sharedCatalog?: SkillCatalog) {
    const catalog = sharedCatalog ?? createSkillCatalog(settings, baseDir ?? process.cwd());
    this.project = new SkillProjectView({ catalog });
    this.bodies = new SkillBodies({ project: this.project });
    this.invocations = new SkillInvocations({
      project: this.project,
      activations: this.activations
    });
    catalog.members.add(this);
  }

  /**
   * A conversation's own view over this catalog: loaded skills, disclosure and
   * the injection cache are per conversation, so concurrent chats never load,
   * clear or bust each other's skills. {@link release} it with the session.
   */
  forSession(): SkillService {
    const { catalog } = this.project;
    return new SkillService(catalog.defaults, catalog.baseDir, catalog);
  }

  /**
   * The skills of project `root`, without a conversation: what listing,
   * installing, deleting and the project's switches act on. Not a member — it
   * holds no session state, so it never keeps a root alive.
   */
  forProject(root: string): SkillService {
    const key = path.resolve(root);
    const { catalog } = this.project;
    let view = catalog.projectViews.get(key);
    if (!view) {
      view = this.forSession();
      catalog.members.delete(view);
      view.project.lookAt(key);
      catalog.projectViews.set(key, view);
    }
    return view;
  }

  /** Stop receiving catalog-wide updates (the conversation is gone); a root nobody looks at any more is dropped. */
  release(): void {
    const { catalog } = this.project;
    catalog.members.delete(this);
    pruneUnusedRoots(
      catalog,
      [...catalog.members].map((member) => member.project.root)
    );
  }

  bindProject(root: string): this {
    this.project.bindProject(root);
    return this;
  }

  knownRoots(): string[] {
    return this.project.knownRoots();
  }

  discover(): this {
    this.project.discover();
    return this;
  }

  addSkills(skills: Skill[]): this {
    this.project.addSkills(skills);
    return this;
  }

  listMeta(): DiscoveredSkillMeta[] {
    return this.project.listMeta();
  }

  getById(id: string): Skill | undefined {
    return this.project.getById(id);
  }

  hasSkills(): boolean {
    return this.project.hasSkills();
  }

  setSurfaceMode(mode: SkillSurfaceMode): this {
    this.project.setSurfaceMode(mode);
    return this;
  }

  getSurfaceMode(): SkillSurfaceMode {
    return this.project.getSurfaceMode();
  }

  listDiscoveredIdentities(): Array<{ id: string; sourceDir: string; mode: string | undefined }> {
    return this.project.listDiscoveredIdentities();
  }

  setEnabled(enabled: boolean): this {
    this.project.setEnabled(enabled);
    return this;
  }

  setDisabledSkills(ids: readonly string[]): this {
    this.project.setDisabledSkills(ids);
    return this;
  }

  listCommandHints(): ComposerCommandHint[] {
    return this.project.listCommandHints();
  }

  list(): string {
    return this.project.list();
  }

  listCatalogEntries(): Array<{ id: string; name: string; description: string }> {
    return this.project.listCatalogEntries();
  }

  /**
   * Keep these skills active in THIS conversation (its project's structural
   * fact, see {@link SkillActivations.setStructural}); `admissible` skills the
   * model may load although they are user-invoked only. Takes effect at the next
   * {@link prepareForPrompt}; an unchanged set costs nothing.
   */
  setStructuralSkills(ids: readonly string[], admissible: readonly string[] = []): this {
    this.activations.setStructural(ids, admissible);
    return this;
  }

  /**
   * Per-submit prep: restore the sticky set (explicit `load_skill` / slash
   * activations) and the structural skills, minus skills no longer visible,
   * and record the live window.
   * No lexical auto-activation — the model picks from AVAILABLE SKILLS.
   */
  prepareForPrompt(options: { maxPromptTokens?: number | undefined } = {}): void {
    if (!this.project.settings.enabled) return;
    this.bodies.setPromptWindow(options.maxPromptTokens);
    this.activations.restore((id) => {
      const meta = this.project.metaById(id);
      return meta !== undefined && this.project.isMetaVisible(meta);
    });
  }

  /** Clear sticky + active skills for the session. */
  clearSessionSkills(): void {
    this.activations.clear();
    this.progressiveDisclosure = createSkillProgressiveDisclosureState();
  }

  /**
   * Record a `read_skill_file` of a package path. Returns a progressive-disclosure
   * hint when the model preload-reads too many `reference/*` files before writing.
   */
  noteSkillFileRead(relativePath: string): string | null {
    const result = noteSkillReferenceRead(
      this.progressiveDisclosure,
      relativePath,
      this.project.getSurfaceMode()
    );
    this.progressiveDisclosure = result.state;
    return result.hint;
  }

  /** Record a successful write so the disclosure soft-cap resets once the deliverable exists. */
  noteDeliverableWrite(logicalPath: string): void {
    this.progressiveDisclosure = noteSkillDeliverableWrite(this.progressiveDisclosure, logicalPath);
  }

  /** True when at least one skill is active for the current turn. */
  hasSessionActiveSkills(): boolean {
    return this.activations.hasActive();
  }

  /** UI snapshot of skills active this turn. */
  getActiveSkillSnapshots(): ActiveSkillSnapshot[] {
    return this.activeMeta().map((m) => ({ id: m.id, name: m.name }));
  }

  /** The surface's skills active this turn (every active-skill query reads these). */
  private activeMeta(): DiscoveredSkillMeta[] {
    return this.project.surfaceMeta().filter((m) => this.activations.isActive(m.id));
  }

  /** Active skills' ids and on-disk roots — for skill-relative file reads. */
  getActiveSkillPaths(): SkillPathLookup[] {
    return activeSkillPaths(this.activeMeta());
  }

  /**
   * Active skills plus the ones a tool result opened — what `read_skill_file`
   * may read. Shell wrapping and policy keep reading the active set only.
   */
  getReadableSkillPaths(): SkillPathLookup[] {
    const opened = this.project
      .surfaceMeta()
      .filter(
        (m) =>
          this.activations.isOpened(m.id) &&
          !this.activations.isActive(m.id) &&
          this.project.isMetaVisible(m)
      );
    return activeSkillPaths([...this.activeMeta(), ...opened]);
  }

  /**
   * Hand a skill's body to a tool result and make its files readable, without
   * activating it: no later submit writes it into history again and compaction
   * does not carry it. Null when the skill is unknown, disabled or off this
   * surface.
   */
  openSkill(skillId: string): OpenedSkill | null {
    return this.invocations.open(skillId);
  }

  /** Policy inputs for active skills (output ownership, directives). */
  getActiveSkillPolicyInputs(): SkillOutputPolicyInput[] {
    return activeSkillPolicyInputs(this.activeMeta());
  }

  /** MCP servers the active skills declared they need (raw names, see the helper). */
  getActiveSkillDeclaredMcpServers(): string[] {
    return activeSkillDeclaredMcpServers(this.activeMeta());
  }

  /** Tools the active skills declared must NOT be available (`disallowed-tools`). */
  getActiveSkillDisallowedTools(): string[] {
    return activeSkillDisallowedTools(this.activeMeta());
  }

  /** Whether active skills own visual output and generic artifact tools should stay off. */
  getActiveSkillOutputPolicy(): ActiveSkillOutputPolicy {
    return activeSkillOutputPolicy(this.getActiveSkillPolicyInputs());
  }

  /**
   * Explicitly load a skill by id/name (Claude-style progressive disclosure).
   * Adds the skill to the sticky session set and returns a short ack for the tool.
   */
  loadSkill(skillIdOrName: string): SkillLoadResult {
    return this.invocations.load(skillIdOrName);
  }

  /**
   * The delimited body of one skill (`skill-history.ts`), as the conversation
   * carries it: the `load_skill` result, or an appended context message. Null
   * when the skill is off, unknown, or its scaffold does not fit the budget.
   * AVAILABLE SKILLS metadata is owned by Context Epoch `mokun/skill-catalog`.
   */
  renderBody(skillId: string): SkillBodySpan | null {
    return this.bodies.render(skillId);
  }

  /** The bodies of every active skill — a submit writes the ones its history lacks. */
  renderActiveBodies(): SkillBodySpan[] {
    if (!this.project.settings.enabled) return [];
    return this.activeMeta().flatMap((meta) => this.renderBody(meta.id) ?? []);
  }

  /** The ids of the skills active now; reducers carry only these bodies across a compaction. */
  activeSkillIds(): ReadonlySet<string> {
    return new Set(this.activeMeta().map((meta) => meta.id));
  }

  /**
   * Active skills that declare `hooks:` — read by the runner's skill-hook
   * source on every run, so hooks live exactly as long as the skill is active.
   * Eligibility + user consent: `skill-hooks.ts` / `skill-hook-consent.ts`.
   */
  getActiveSkillHookOwners(): SkillHookOwner[] {
    return this.project.settings.enabled ? this.activeMeta().filter((m) => m.hooks) : [];
  }

  /** Resolve a slash command against enabled skills. Optionally marks the skill active. */
  resolveSlash(input: string, options: { activate?: boolean } = {}): SlashCommandResult {
    return this.invocations.resolveSlash(input, options);
  }

  /**
   * Activate a skill by id for this turn (works even when the skill is toggled
   * off in UI). `args` is the text after the `/command` — the `$ARGUMENTS`.
   * Returns the invocation's argument binding for the append-only command
   * context (undefined when the body has no placeholders).
   */
  activateForCommand(skillId: string, args = ""): string | undefined {
    return this.invocations.activateForCommand(skillId, args);
  }

  /** Resolve and activate a skill slash command; carries the argument binding like `activateForCommand`. */
  activateSlash(input: string): SlashCommandResult & { argumentBinding?: string } {
    return this.invocations.activateSlash(input);
  }

  /**
   * Return just the formatted skill sections text that would be appended to a
   * system prompt — without any base prompt prefix.
   *
   * Uses lazy content resolution: only resolves body text (no assets) for
   * better performance when propagating to sub-agents.
   */
  getInjectionText(): string {
    if (!this.project.settings.enabled) return "";
    return this.bodies.block(this.activeMeta());
  }

  /** Clear all skill content caches. */
  clearCache(): void {
    clearSkillCache();
    for (const member of this.project.catalog.members) member.bodies.clear();
  }
}
