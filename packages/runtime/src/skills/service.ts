/**
 * SkillService — central coordinator for the skill system: discovery, loading
 * and rendering of skill bodies for the conversation (`skill-history.ts` owns
 * where they land), slash command resolution and skill listing. Discovery
 * reads frontmatter only; rendering resolves the full SKILL.md body on demand
 * with file-mtime caching.
 */

import path from "node:path";
import type { ActiveSkillSnapshot, OpenedSkill, Skill, SkillSettings } from "./types.js";
import {
  discoverSkillsMetadata,
  resolveSkillContent,
  type DiscoveredSkillMeta,
  clearSkillCache
} from "./lazy-loader.js";
import {
  resolveSlashCommand,
  listSkills as formatList,
  type SlashCommandResult
} from "./slash-handler.js";
import { resolveSkillInjectionTokenBudget } from "./skill-injection-budget.js";
import type { ComposerCommandHint } from "../contracts/composer-command-hint.js";
import {
  projectSkillsOntoSurface,
  skillMatchesSurface,
  type SkillSurfaceMode
} from "./skill-surface.js";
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
import { metadataToSkill, skillToMetadata } from "./skill-metadata.js";
import {
  describeUnresolvedSkillKey,
  resolveSkillKey,
  type SkillKeyResolution
} from "./skill-lookup.js";
import {
  createSkillProgressiveDisclosureState,
  noteSkillDeliverableWrite,
  noteSkillReferenceRead,
  type SkillProgressiveDisclosureState
} from "./skill-progressive-disclosure.js";
import type { SkillHookOwner } from "./skill-hooks.js";
import {
  createSkillCatalog,
  pruneUnusedRoots,
  rootSkillsOf,
  type RootSkills,
  type SkillCatalog
} from "./skill-catalog.js";
import { decideSkillLoad, type SkillLoadResult } from "./skill-load-decision.js";
import { skillCatalogEntries, skillCommandHints } from "./skill-command-hints.js";
import {
  invocationArgumentBinding,
  lightSkillWithBody,
  prepareSkillBody,
  renderSkillBodies,
  skillBodyCacheKey
} from "./skill-body.js";
import { wrapSkillBody, type SkillBodySpan } from "./skill-history.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Central skill service. An instance is one conversation's view (active and
 * sticky skills, disclosure, injection cache) over a shared catalog, looking
 * at one project root; the instance the host constructs is the catalog owner
 * and its first view (the process root).
 */
export class SkillService {
  private readonly catalog: SkillCatalog;
  /** The project root this view looks at (resolved). */
  private root: string;
  private sessionActiveSkills: Set<string> = new Set();
  /** Skills that stay active across follow-up turns until /clear or a new session. */
  private stickySessionSkills: Set<string> = new Set();
  /** Tracks reference/* preload vs skill_output writes for progressive disclosure hints. */
  private progressiveDisclosure: SkillProgressiveDisclosureState =
    createSkillProgressiveDisclosureState();

  /** Rendered bodies by skill, so a submit does not re-resolve SKILL.md files while they are unchanged. */
  private readonly renderedBodies = new Map<string, string>();
  /** Live prompt window (tokens) from the last submit; scales the body budget. */
  private maxPromptTokens: number | undefined;
  /**
   * Skills a structural fact of THIS conversation's project keeps active —
   * today the design skill of a Design tab project. Restored on every submit
   * and kept across `/clear`; never chosen from the catalog. Per view: one
   * runtime serves chats of several projects, so a deck project's skill must
   * never reach a website project's chat.
   */
  private structuralSkills: string[] = [];
  /**
   * User-invoked-only skills the project's structural fact lets the model
   * load itself — today the output-type skills of a Design tab project of type
   * `auto`, whose skill picks the medium and loads that type's skill. Never
   * active by itself.
   */
  private admissibleSkills: string[] = [];
  /**
   * Skills a tool result delivered to the model (the design medium entry):
   * their files are readable with `read_skill_file`, but the skill is never
   * active, so the body is not carried across compaction.
   */
  private openedSkills: Set<string> = new Set();

  constructor(settings: SkillSettings, baseDir?: string, sharedCatalog?: SkillCatalog) {
    this.catalog = sharedCatalog ?? createSkillCatalog(settings, baseDir ?? process.cwd());
    this.root = this.catalog.baseDir;
    this.catalog.members.add(this);
  }

  /**
   * A conversation's own view over this catalog: loaded skills, disclosure and
   * the injection cache are per conversation, so concurrent chats never load,
   * clear or bust each other's skills. {@link release} it with the session.
   */
  forSession(): SkillService {
    return new SkillService(this.catalog.defaults, this.catalog.baseDir, this.catalog);
  }

  /**
   * The skills of project `root`, without a conversation: what listing,
   * installing, deleting and the project's switches act on. Not a member — it
   * holds no session state, so it never keeps a root alive.
   */
  forProject(root: string): SkillService {
    const key = path.resolve(root);
    let view = this.catalog.projectViews.get(key);
    if (!view) {
      view = new SkillService(this.catalog.defaults, this.catalog.baseDir, this.catalog);
      this.catalog.members.delete(view);
      view.root = key;
      this.catalog.projectViews.set(key, view);
    }
    return view;
  }

  /**
   * Look at project `root` from now on (a chat of that project): its own
   * skill folders are discovered, its own switches apply. A root nobody
   * looked at yet is discovered here.
   */
  bindProject(root: string): this {
    const next = path.resolve(root);
    if (next === this.root) return this;
    this.root = next;
    this.discover();
    return this;
  }

  /** The project roots the catalog knows (the process root first). */
  knownRoots(): string[] {
    return [...this.catalog.roots.keys()];
  }

  /** Stop receiving catalog-wide updates (the conversation is gone); a root nobody looks at any more is dropped. */
  release(): void {
    this.catalog.members.delete(this);
    pruneUnusedRoots(
      this.catalog,
      [...this.catalog.members].map((member) => member.root)
    );
  }

  private get rootSkills(): RootSkills {
    return rootSkillsOf(this.catalog, this.root);
  }

  private get allMeta(): DiscoveredSkillMeta[] {
    return this.rootSkills.allMeta;
  }

  private get settings(): SkillSettings {
    return this.rootSkills.settings;
  }

  private get baseDir(): string {
    return this.root;
  }

  private get surfaceMode(): SkillSurfaceMode {
    return this.catalog.surfaceMode;
  }

  /** Discover skills (metadata only — fast, no body content or asset scanning). */
  discover(): this {
    // With the whole skill system off, keep allMeta intact (once discovered) so
    // the UI can still list the skills.
    if (this.settings.enabled || this.allMeta.length === 0) {
      this.rootSkills.allMeta = discoverSkillsMetadata(this.baseDir, this.settings.discoveryDirs);
    }
    return this;
  }

  /** Add pre-loaded skills (for testing or builtin). */
  addSkills(skills: Skill[]): this {
    // Pre-loaded full skills are stored directly (bypass lazy loading)
    this.allMeta.push(...skills.map(skillToMetadata));
    return this;
  }

  /** Every skill on the current surface, metadata only — content and assets load per skill via `getById`. */
  listMeta(): DiscoveredSkillMeta[] {
    return this.surfaceMeta();
  }

  /** Resolve a single skill by id (full content + assets), or undefined. */
  getById(id: string): Skill | undefined {
    const meta = this.metaById(id);
    return meta ? resolveSkillContent(meta) : undefined;
  }

  /** Check if any skills are loaded (including disabled). */
  hasSkills(): boolean {
    return this.allMeta.length > 0;
  }

  /**
   * Keep these skills active in THIS conversation (its project's structural
   * fact, see {@link structuralSkills}); `admissible` skills the model may load
   * although they are user-invoked only. Takes effect at the next
   * {@link prepareForPrompt}; an unchanged set costs nothing.
   */
  setStructuralSkills(ids: readonly string[], admissible: readonly string[] = []): this {
    this.structuralSkills = [...new Set(ids)].sort();
    this.admissibleSkills = [...new Set(admissible)].sort();
    return this;
  }

  /** Limit visible skills to chat or code surfaces. */
  setSurfaceMode(mode: SkillSurfaceMode): this {
    this.catalog.surfaceMode = mode;
    return this;
  }

  /** Current chat/code surface — shared with builtin composer command filtering. */
  getSurfaceMode(): SkillSurfaceMode {
    return this.surfaceMode;
  }

  /**
   * Id-unique view for the current surface: discovery keeps same-id skills on
   * disjoint surfaces, and every id-keyed read goes through this projection.
   */
  private surfaceMeta(): DiscoveredSkillMeta[] {
    return projectSkillsOntoSurface(this.allMeta, this.surfaceMode);
  }

  private metaById(id: string): DiscoveredSkillMeta | undefined {
    return this.surfaceMeta().find((m) => m.id === id);
  }

  /** Every discovered skill's id, root, and surface — installer collision checks. */
  listDiscoveredIdentities(): Array<{ id: string; sourceDir: string; mode: string | undefined }> {
    return this.allMeta.map((m) => ({ id: m.id, sourceDir: m.sourceDir, mode: m.mode }));
  }

  private isDisabled(id: string): boolean {
    return this.settings.projectDisabledSkills?.includes(id) === true;
  }

  private isMetaVisible(meta: DiscoveredSkillMeta): boolean {
    return skillMatchesSurface(meta.mode, this.surfaceMode) && !this.isDisabled(meta.id);
  }

  private visibleMeta(): DiscoveredSkillMeta[] {
    return this.surfaceMeta().filter((m) => this.isMetaVisible(m));
  }

  /** Resolve a `load_skill` key; ambiguity narrows to what the catalog offers. */
  private findMeta(skillIdOrName: string): SkillKeyResolution<DiscoveredSkillMeta> {
    return resolveSkillKey(
      this.surfaceMeta().filter((m) => !this.isDisabled(m.id)),
      skillIdOrName,
      {
        matchName: true,
        loose: true,
        prefer: (m) => this.isMetaVisible(m) && m.modelInvocable !== false
      }
    );
  }

  private markSkillActive(skillId: string): void {
    this.sessionActiveSkills.add(skillId);
    this.stickySessionSkills.add(skillId);
  }

  /** Toggle the master skills enabled flag. */
  setEnabled(enabled: boolean): this {
    if (this.settings.enabled === enabled) return this;
    this.settings.enabled = enabled;
    return this;
  }

  /** Switch these skills off for this project (the ids it lists); the rest of the catalog is untouched. */
  setDisabledSkills(ids: readonly string[]): this {
    this.settings.projectDisabledSkills = [...ids];
    return this;
  }

  /**
   * Per-submit prep: restore the sticky set (explicit `load_skill` / slash
   * activations) and the structural skills, minus skills no longer visible,
   * and record the live window.
   * No lexical auto-activation — the model picks from AVAILABLE SKILLS.
   */
  prepareForPrompt(options: { maxPromptTokens?: number | undefined } = {}): void {
    if (!this.settings.enabled) return;
    this.maxPromptTokens = options.maxPromptTokens;
    this.sessionActiveSkills.clear();
    for (const id of [...this.stickySessionSkills, ...this.structuralSkills]) {
      const meta = this.metaById(id);
      if (meta && this.isMetaVisible(meta)) this.sessionActiveSkills.add(id);
    }
  }

  private effectiveTokenBudget(): number {
    return resolveSkillInjectionTokenBudget(this.maxPromptTokens, this.settings.tokenBudget);
  }

  private injectionSettings(): SkillSettings {
    return { ...this.settings, tokenBudget: this.effectiveTokenBudget() };
  }

  /** Clear sticky + active skills for the session. */
  clearSessionSkills(): void {
    this.sessionActiveSkills.clear();
    this.stickySessionSkills.clear();
    this.openedSkills.clear();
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
      this.surfaceMode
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
    return this.sessionActiveSkills.size > 0;
  }

  /** UI snapshot of skills active this turn. */
  getActiveSkillSnapshots(): ActiveSkillSnapshot[] {
    return this.activeMeta().map((m) => ({ id: m.id, name: m.name }));
  }

  /** The surface's skills active this turn (every active-skill query reads these). */
  private activeMeta(): DiscoveredSkillMeta[] {
    return this.surfaceMeta().filter((m) => this.sessionActiveSkills.has(m.id));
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
    const opened = this.surfaceMeta().filter(
      (m) =>
        this.openedSkills.has(m.id) && !this.sessionActiveSkills.has(m.id) && this.isMetaVisible(m)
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
    const meta = this.metaById(skillId);
    if (!this.settings.enabled || !meta || !this.isMetaVisible(meta)) return null;
    this.openedSkills.add(meta.id);
    return {
      id: meta.id,
      name: meta.name,
      sourceDir: meta.sourceDir,
      body: lightSkillWithBody(meta, this.baseDir).content
    };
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
    const { match: meta, candidates } = this.findMeta(skillIdOrName);
    if (!meta) {
      return {
        success: false,
        message: describeUnresolvedSkillKey(skillIdOrName, candidates, "load_skill")
      };
    }
    const result = decideSkillLoad(meta, {
      surfaceMode: this.surfaceMode,
      active: this.sessionActiveSkills.has(meta.id),
      admissible: this.admissibleSkills.includes(meta.id)
    });
    if (result.success) this.markSkillActive(meta.id);
    return result;
  }

  /**
   * The delimited body of one skill (`skill-history.ts`), as the conversation
   * carries it: the `load_skill` result, or an appended context message. Null
   * when the skill is off, unknown, or its scaffold does not fit the budget.
   * AVAILABLE SKILLS metadata is owned by Context Epoch `mokun/skill-catalog`.
   */
  renderBody(skillId: string): SkillBodySpan | null {
    const meta = this.metaById(skillId);
    if (!meta || !this.settings.enabled || this.isDisabled(meta.id)) return null;
    const settings = this.injectionSettings();
    const key = skillBodyCacheKey(meta, this.surfaceMode, settings.tokenBudget, this.baseDir);
    let text = this.renderedBodies.get(key);
    if (text === undefined) {
      text = this.renderBodyText(meta, settings);
      this.renderedBodies.set(key, text);
    }
    return text ? { id: meta.id, text } : null;
  }

  /** The delimited body text; empty when the scaffold does not fit the budget or SKILL.md is unreadable. */
  private renderBodyText(meta: DiscoveredSkillMeta, settings: SkillSettings): string {
    try {
      const { block, injected } = renderSkillBodies(
        [prepareSkillBody(resolveSkillContent(meta), this.baseDir)],
        settings,
        this.surfaceMode,
        this.baseDir
      );
      return injected.length > 0 && block ? wrapSkillBody(meta.id, block) : "";
    } catch (error) {
      noteSuppressedError("service.renderBody", error, "best-effort");
      return "";
    }
  }

  /** The bodies of every active skill — a submit writes the ones its history lacks. */
  renderActiveBodies(): SkillBodySpan[] {
    if (!this.settings.enabled) return [];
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
    return this.settings.enabled ? this.activeMeta().filter((m) => m.hooks) : [];
  }

  /** Resolve a slash command against enabled skills. Optionally marks the skill active. */
  resolveSlash(input: string, options: { activate?: boolean } = {}): SlashCommandResult {
    const visible = this.visibleMeta();
    const matched = resolveSlashCommand(input, visible.map(metadataToSkill));
    const meta = matched.skill ? visible.find((m) => m.id === matched.skill?.id) : undefined;
    const result = meta ? { ...matched, skill: resolveSkillContent(meta) } : matched;
    if (options.activate && result.matched && result.skill) {
      this.markSkillActive(result.skill.id);
    }
    return result;
  }

  /**
   * Activate a skill by id for this turn (works even when the skill is toggled
   * off in UI). `args` is the text after the `/command` — the `$ARGUMENTS`.
   * Returns the invocation's argument binding for the append-only command
   * context (undefined when the body has no placeholders).
   */
  activateForCommand(skillId: string, args = ""): string | undefined {
    const meta = this.metaById(skillId);
    if (!meta) return undefined;
    this.markSkillActive(skillId);
    return invocationArgumentBinding(meta, args);
  }

  /** Resolve and activate a skill slash command; carries the argument binding like `activateForCommand`. */
  activateSlash(input: string): SlashCommandResult & { argumentBinding?: string } {
    const result = this.resolveSlash(input, { activate: true });
    if (!result.matched || !result.skill) return result;
    const meta = this.metaById(result.skill.id);
    const argumentBinding = meta
      ? invocationArgumentBinding(meta, result.arguments ?? "")
      : undefined;
    return argumentBinding ? { ...result, argumentBinding } : result;
  }

  /** The skills of the current surface as composer slash command descriptors. */
  listCommandHints(): ComposerCommandHint[] {
    return skillCommandHints(this.visibleMeta());
  }

  /** List all skills as a formatted string (metadata only — no content resolution). */
  list(): string {
    return formatList(this.surfaceMeta().map(metadataToSkill));
  }

  /**
   * Return just the formatted skill sections text that would be appended to a
   * system prompt — without any base prompt prefix.
   *
   * Uses lazy content resolution: only resolves body text (no assets) for
   * better performance when propagating to sub-agents.
   */
  getInjectionText(): string {
    if (!this.settings.enabled) return "";
    const active = this.activeMeta();
    if (active.length === 0) return "";
    const lightSkills = active.map((m) => lightSkillWithBody(m, this.baseDir));
    return renderSkillBodies(lightSkills, this.injectionSettings(), this.surfaceMode, this.baseDir)
      .block;
  }

  /** Enabled, model-invocable skills for Context Epoch `mokun/skill-catalog` (see {@link skillCatalogEntries}). */
  listCatalogEntries(): Array<{ id: string; name: string; description: string }> {
    return this.settings.enabled ? skillCatalogEntries(this.visibleMeta()) : [];
  }

  /** Clear all skill content caches. */
  clearCache(): void {
    clearSkillCache();
    for (const member of this.catalog.members) member.renderedBodies.clear();
  }
}
