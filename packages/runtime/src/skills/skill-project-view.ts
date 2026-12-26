/**
 * The catalog side of a skill view: which skills one project root sees on the
 * current surface, and the project's own switches. `SkillService` adds what a
 * conversation has loaded.
 */

import path from "node:path";

import type { Skill, SkillSettings } from "./types.js";
import {
  discoverSkillsMetadata,
  resolveSkillContent,
  type DiscoveredSkillMeta
} from "./lazy-loader.js";
import { listSkills as formatList } from "./slash-handler.js";
import type { ComposerCommandHint } from "../contracts/composer-command-hint.js";
import {
  projectSkillsOntoSurface,
  skillMatchesSurface,
  type SkillSurfaceMode
} from "./skill-surface.js";
import { metadataToSkill, skillToMetadata } from "./skill-metadata.js";
import { resolveSkillKey, type SkillKeyResolution } from "./skill-lookup.js";
import { rootSkillsOf, type RootSkills, type SkillCatalog } from "./skill-catalog.js";
import { skillCatalogEntries, skillCommandHints } from "./skill-command-hints.js";

export class SkillProjectView {
  /** The project root this view looks at (resolved). */
  protected root: string;

  constructor(protected readonly catalog: SkillCatalog) {
    this.root = catalog.baseDir;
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

  protected get rootSkills(): RootSkills {
    return rootSkillsOf(this.catalog, this.root);
  }

  protected get allMeta(): DiscoveredSkillMeta[] {
    return this.rootSkills.allMeta;
  }

  protected get settings(): SkillSettings {
    return this.rootSkills.settings;
  }

  protected get baseDir(): string {
    return this.root;
  }

  protected get surfaceMode(): SkillSurfaceMode {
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
  protected surfaceMeta(): DiscoveredSkillMeta[] {
    return projectSkillsOntoSurface(this.allMeta, this.surfaceMode);
  }

  protected metaById(id: string): DiscoveredSkillMeta | undefined {
    return this.surfaceMeta().find((m) => m.id === id);
  }

  /** Every discovered skill's id, root, and surface — installer collision checks. */
  listDiscoveredIdentities(): Array<{ id: string; sourceDir: string; mode: string | undefined }> {
    return this.allMeta.map((m) => ({ id: m.id, sourceDir: m.sourceDir, mode: m.mode }));
  }

  protected isDisabled(id: string): boolean {
    return this.settings.projectDisabledSkills?.includes(id) === true;
  }

  protected isMetaVisible(meta: DiscoveredSkillMeta): boolean {
    return skillMatchesSurface(meta.mode, this.surfaceMode) && !this.isDisabled(meta.id);
  }

  protected visibleMeta(): DiscoveredSkillMeta[] {
    return this.surfaceMeta().filter((m) => this.isMetaVisible(m));
  }

  /** Resolve a `load_skill` key; ambiguity narrows to what the catalog offers. */
  protected findMeta(skillIdOrName: string): SkillKeyResolution<DiscoveredSkillMeta> {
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

  /** The skills of the current surface as composer slash command descriptors. */
  listCommandHints(): ComposerCommandHint[] {
    return skillCommandHints(this.visibleMeta());
  }

  /** List all skills as a formatted string (metadata only — no content resolution). */
  list(): string {
    return formatList(this.surfaceMeta().map(metadataToSkill));
  }

  /** Enabled, model-invocable skills for Context Epoch `mokun/skill-catalog` (see {@link skillCatalogEntries}). */
  listCatalogEntries(): Array<{ id: string; name: string; description: string }> {
    return this.settings.enabled ? skillCatalogEntries(this.visibleMeta()) : [];
  }
}
