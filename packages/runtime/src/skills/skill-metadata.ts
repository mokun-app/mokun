/**
 * Skill metadata — frontmatter-only view of a SKILL.md (discovery).
 *
 * Reads name/description/flags without the body or assets; the full skill is
 * resolved lazily in `lazy-loader.ts` when it is actually injected.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type {
  Skill,
  SkillDependencies,
  SkillInjectAssetsMode,
  SkillPriority,
  SkillSource
} from "./types.js";
import {
  parseFrontmatter,
  parseFrontmatterDocument,
  parseSkillDependencies,
  splitAllowedTools
} from "./frontmatter-parser.js";
import {
  parseDeniedOutputs,
  parseIntermediateFiles,
  skillPackageShipsVisualTemplates,
  type SkillDeniedOutput
} from "./skill-output-policy.js";
import { parseInjectAllowlist, parseInjectAssets } from "./skill-inject-policy.js";
import {
  readPlainWorkspaceFile,
  warnHarnessRefusal,
  HARNESS_FILE_MAX_BYTES
} from "../utils/harness-fs.js";
import { resolveEnabledClaudePlugins } from "./claude-plugin-skills.js";
import { getGlobalSkillDiscoveryDirs, getHomeDir } from "../utils/skill-paths.js";
import { deriveSkillIdentity } from "../utils/skill-identity.js";
import { resolveSkillMode } from "./skill-surface.js";
import {
  parseSkillExecutionContext,
  type SkillExecutionContext
} from "./skill-execution-context.js";
import { parseSkillHooks, type SkillHooksDeclaration } from "./skill-hooks.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** YAML-ish truthiness for boolean frontmatter flags. */
function parseBooleanFlag(raw: unknown): boolean {
  if (raw === true) return true;
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim().toLowerCase();
  return trimmed === "true" || trimmed === "yes" || trimmed === "1";
}

/** Only an explicit false (`false` / `no` / `0`) — an absent or odd value is not a veto. */
function isExplicitFalse(raw: unknown): boolean {
  if (raw === false) return true;
  return typeof raw === "string" && ["false", "no", "0"].includes(raw.trim().toLowerCase());
}

/**
 * Whether the model may load the skill on its own. Claude's
 * `disable-model-invocation: true` and Codex's `allow_implicit_invocation: false`
 * (flat, or nested under `policy:` as in Codex's agent metadata) say the same
 * thing: only an explicit user mention starts it. Either one vetoes.
 */
function resolveModelInvocable(
  meta: Record<string, unknown>,
  data: Record<string, unknown>
): boolean {
  if (parseBooleanFlag(meta["disable-model-invocation"])) return false;
  const policy = data["policy"];
  const nested =
    typeof policy === "object" && policy !== null
      ? (policy as Record<string, unknown>)["allow_implicit_invocation"]
      : undefined;
  return !isExplicitFalse(meta["allow_implicit_invocation"]) && !isExplicitFalse(nested);
}

function parseOwnsOutput(raw: unknown): boolean | string | undefined {
  if (raw === true) return true;
  if (raw === false) return false;
  if (typeof raw === "string") {
    const trimmed = raw.trim().toLowerCase();
    if (trimmed === "true") return true;
    if (trimmed === "false") return false;
    if (trimmed) return raw.trim();
  }
  return undefined;
}

/**
 * `when_to_use` is appended to the description in the skill listing — it is
 * where authors put trigger phrases, and the AVAILABLE SKILLS catalog is the
 * model's only way to pick a skill (there is no lexical auto-activation).
 */
function listingDescription(meta: Record<string, unknown>): string {
  const baseDescription = (meta["description"] as string) ?? "";
  const whenToUse = typeof meta["when_to_use"] === "string" ? meta["when_to_use"].trim() : "";
  return [baseDescription, whenToUse].filter(Boolean).join(" ");
}

function parsePriority(value: unknown): SkillPriority {
  const rawPriority = value as string | undefined;
  return (
    rawPriority && ["low", "normal", "high", "critical"].includes(rawPriority)
      ? rawPriority
      : "normal"
  ) as SkillPriority;
}

function parseDisallowedTools(raw: unknown): string[] | undefined {
  const list = (Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : []).flatMap(
    splitAllowedTools
  );
  return list.length > 0 ? list : undefined;
}

function parseAllowlistEntries(raw: unknown): string[] | undefined {
  const list = parseInjectAllowlist(raw);
  return list.length > 0 ? list : undefined;
}

/**
 * A discovered skill with metadata only — no body content, no assets.
 * Used during discovery for fast startup.
 */
export interface DiscoveredSkillMeta {
  /** Explicit frontmatter `id`, else the normalized directory name; `<plugin>:` for plugin skills. */
  id: string;
  /** Ids earlier Mokun versions derived — honoured for persisted enable/disable lists. */
  legacyIds?: string[] | undefined;
  name: string;
  description: string;
  filePath: string;
  sourceDir: string;
  /** Claude plugin install root when the skill ships inside a plugin. */
  pluginRoot?: string | undefined;
  /** Set for a skill found below the workspace: its SKILL.md is read confined to it. */
  workspaceRoot?: string | undefined;
  source: SkillSource;
  priority: SkillPriority;
  mode: string | undefined;
  slashCommand: string | undefined;
  references: string[] | undefined;
  /** When true, the skill ships its own HTML/deck/dashboard output — skip Mokun artifacts. */
  ownsOutput: boolean | string | undefined;
  /** Frontmatter `intermediate_files` globs. */
  intermediateFiles: string[] | undefined;
  /** Frontmatter `denied_outputs` kinds. */
  deniedOutputs: SkillDeniedOutput[] | undefined;
  /** Agent Skills `compatibility` — environment requirements the skill declares. */
  compatibility: string | undefined;
  /** Autocomplete hint for expected arguments (`argument-hint`). */
  argumentHint: string | undefined;
  /** False when `user-invocable: false` — background knowledge, hidden from `/`. */
  userInvocable: boolean;
  /** Tools removed from the pool while this skill is active (`disallowed-tools`). */
  disallowedTools: string[] | undefined;
  /** `context: fork` — the skill runs as an isolated sub-agent task. */
  executionContext: SkillExecutionContext | undefined;
  /** `agent` — sub-agent type a fork skill asks for. */
  agent: string | undefined;
  /** `hooks` (Claude format); only trusted project skills run them. */
  hooks: SkillHooksDeclaration | undefined;
  /** False for `disable-model-invocation` / `allow_implicit_invocation: false` — user-invoked only. */
  modelInvocable: boolean;
  /** Frontmatter `inject_assets` — lean progressive disclosure for large packages. */
  injectAssets: SkillInjectAssetsMode | undefined;
  /** Frontmatter `inject_allowlist` paths (relative to skill root). */
  injectAllowlist: string[] | undefined;
  dependencies: SkillDependencies | undefined;
}

export interface SkillMetadataContext {
  source?: SkillSource;
  /** Claude plugin the skill belongs to — namespaces the id as `<plugin>:<skill>`. */
  pluginName?: string | undefined;
  /** Marketplace qualifier when two enabled installs share the plugin name. */
  pluginMarketplace?: string | undefined;
  pluginRoot?: string | undefined;
  workspaceRoot?: string | undefined;
  /** Link roots resolved once by the caller (a discovery pass); built per read when absent. */
  linkRoots?: (() => readonly string[]) | undefined;
}

/** The dirs discovery scans globally: a project skill may be a link into any of them. */
export function skillInstallRoots(workspaceRoot: string): string[] {
  const home = getHomeDir();
  return [
    ...getGlobalSkillDiscoveryDirs(),
    ...(home
      ? resolveEnabledClaudePlugins(home, workspaceRoot).map((install) => install.installPath)
      : [])
  ];
}

/**
 * SKILL.md text. A skill below the workspace is repo-controlled: a link to a
 * credential file, or out of the workspace to anywhere but the user's own
 * skill install dirs, reads as missing (and is announced once). Global, plugin
 * and bundled skill dirs are installed with links on purpose and read as-is.
 */
export function readSkillFileText(
  filePath: string,
  workspaceRoot?: string,
  linkRoots?: () => readonly string[]
): string | null {
  if (!workspaceRoot) return readFileSync(filePath, "utf-8");
  const read = readPlainWorkspaceFile(
    workspaceRoot,
    path.relative(workspaceRoot, filePath),
    HARNESS_FILE_MAX_BYTES,
    linkRoots ?? (() => skillInstallRoots(workspaceRoot))
  );
  if (read.ok) return read.text;
  if (read.reason === "refused") warnHarnessRefusal("skills", filePath, "skill");
  return null;
}

/**
 * Read only the frontmatter metadata from a SKILL.md file.
 * Does NOT read body content or scan assets.
 */
export function readSkillMetadata(
  filePath: string,
  context: SkillMetadataContext = {}
): DiscoveredSkillMeta | null {
  if (!existsSync(filePath)) return null;

  try {
    const raw = readSkillFileText(filePath, context.workspaceRoot, context.linkRoots);
    if (raw === null) return null;
    const { meta } = parseFrontmatter(raw);
    // Nested fields (`hooks`) need the structured view; the flat one drops maps.
    const { data } = parseFrontmatterDocument(raw);

    const sourceDir = path.dirname(filePath);
    const { id, name, legacyIds } = deriveSkillIdentity({
      frontmatterId: meta["id"],
      frontmatterName: meta["name"],
      skillDir: sourceDir,
      pluginName: context.pluginName,
      pluginMarketplace: context.pluginMarketplace
    });
    const description = listingDescription(meta);
    const priority = parsePriority(meta["priority"]);

    return {
      id,
      ...(legacyIds ? { legacyIds } : {}),
      name,
      description,
      filePath,
      sourceDir,
      ...(context.pluginRoot ? { pluginRoot: context.pluginRoot } : {}),
      ...(context.workspaceRoot ? { workspaceRoot: context.workspaceRoot } : {}),
      source: context.source ?? "global",
      priority,
      compatibility:
        typeof meta["compatibility"] === "string" ? meta["compatibility"].trim() : undefined,
      modelInvocable: resolveModelInvocable(meta, data),
      argumentHint:
        typeof meta["argument-hint"] === "string" ? meta["argument-hint"].trim() : undefined,
      userInvocable:
        meta["user-invocable"] === undefined ? true : parseBooleanFlag(meta["user-invocable"]),
      disallowedTools: parseDisallowedTools(meta["disallowed-tools"]),
      executionContext: parseSkillExecutionContext(meta["context"]),
      agent:
        typeof meta["agent"] === "string" && meta["agent"].trim()
          ? meta["agent"].trim()
          : undefined,
      hooks: parseSkillHooks(data["hooks"]),
      mode: resolveSkillMode(meta["mode"] as string | undefined, filePath),
      slashCommand: meta["slash_command"] as string | undefined,
      references: meta["references"] as string[] | undefined,
      ownsOutput:
        parseOwnsOutput(meta["owns_output"]) ??
        (skillPackageShipsVisualTemplates(sourceDir) ? true : undefined),
      intermediateFiles: parseIntermediateFiles(meta["intermediate_files"]),
      deniedOutputs: parseDeniedOutputs(meta["denied_outputs"]),
      injectAssets: parseInjectAssets(meta["inject_assets"]),
      injectAllowlist: parseAllowlistEntries(
        meta["inject_allowlist"] ?? meta["inject_assets_allowlist"]
      ),
      dependencies: parseSkillDependencies(meta)
    };
  } catch (error) {
    noteSuppressedError("skill-metadata.readSkillMetadata", error, "probe");
    return null;
  }
}

/** Convert metadata to a body-less Skill (for listing/matching); content resolves on demand. */
export function metadataToSkill(meta: DiscoveredSkillMeta): Skill {
  return {
    id: meta.id,
    ...(meta.legacyIds ? { legacyIds: meta.legacyIds } : {}),
    name: meta.name,
    description: meta.description,
    content: "",
    slashCommand: meta.slashCommand,
    mode: meta.mode,
    compatibility: meta.compatibility,
    modelInvocable: meta.modelInvocable,
    argumentHint: meta.argumentHint,
    userInvocable: meta.userInvocable,
    disallowedTools: meta.disallowedTools,
    executionContext: meta.executionContext,
    agent: meta.agent,
    hooks: meta.hooks,
    references: meta.references,
    ownsOutput: meta.ownsOutput,
    intermediateFiles: meta.intermediateFiles,
    deniedOutputs: meta.deniedOutputs,
    injectAssets: meta.injectAssets,
    injectAllowlist: meta.injectAllowlist,
    dependencies: meta.dependencies,
    sourceDir: meta.sourceDir,
    ...(meta.pluginRoot ? { pluginRoot: meta.pluginRoot } : {}),
    source: meta.source,
    priority: meta.priority,
    filePath: meta.filePath,
    assetFiles: []
  };
}

/** Metadata view of a pre-loaded Skill (builtin/test skills bypass disk discovery). */
export function skillToMetadata(skill: Skill): DiscoveredSkillMeta {
  return {
    id: skill.id,
    ...(skill.legacyIds ? { legacyIds: skill.legacyIds } : {}),
    name: skill.name,
    description: skill.description,
    filePath: skill.filePath,
    sourceDir: skill.sourceDir,
    ...(skill.pluginRoot ? { pluginRoot: skill.pluginRoot } : {}),
    source: skill.source,
    priority: skill.priority,
    mode: skill.mode,
    compatibility: skill.compatibility,
    modelInvocable: skill.modelInvocable !== false,
    argumentHint: skill.argumentHint,
    userInvocable: skill.userInvocable !== false,
    disallowedTools: skill.disallowedTools,
    executionContext: skill.executionContext,
    agent: skill.agent,
    hooks: skill.hooks,
    slashCommand: skill.slashCommand,
    references: skill.references,
    ownsOutput: skill.ownsOutput,
    intermediateFiles: skill.intermediateFiles,
    deniedOutputs: skill.deniedOutputs,
    injectAssets: skill.injectAssets,
    injectAllowlist: skill.injectAllowlist,
    dependencies: skill.dependencies
  };
}
