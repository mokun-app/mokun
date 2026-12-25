/**
 * Preview and import a "Share my setup" bundle (`setup-bundle-format.ts`).
 *
 *   preview  extract → validate → per item: new / unchanged / conflict, with
 *            warnings (scripts, hooks need approval, MCP needs values or
 *            sign-in). Nothing is written.
 *   import   only with the previewed archive digest; installs through the
 *            existing owners — skills via `installSkillPackage`, command and
 *            agent files into the user folders their loaders read, MCP entries
 *            through the host's MCP config writer (turned OFF: a stranger's
 *            server command runs only once the user turns it on), hooks into the
 *            imported-hooks layer (`setupImportedHooksPath`) behind the
 *            imported-hooks approval — never trusted on import.
 *
 * Re-importing the same content is a no-op per item (`unchanged`); a
 * conflicting item is replaced only when the user said so. Provenance goes to
 * `<configDir>/setup-imports.json`.
 */

import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync
} from "node:fs";
import path from "node:path";

import {
  MAX_DOCUMENT_ARCHIVE_ENTRIES,
  MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES
} from "../tools/document/source-admission.js";
import { setupImportedHooksPath } from "../agent/hooks/hook-layers.js";
import {
  normalizeHooksConfig,
  type MokunProjectHooksConfig
} from "../agent/hooks/project-hooks.js";
import { reviewSkillPackage } from "../skills/registry/skill-install-review.js";
import { parseFrontmatter } from "../skills/frontmatter-parser.js";
import { skillContentDigest } from "../skills/skill-install-swap.js";
import { normalizeSkillIdSegment } from "../utils/skill-identity.js";
import { installSkillPackage, type ExistingSkillIdentity } from "../skills/skill-installer.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { canonicalJson } from "../utils/canonical-json.js";
import { extractZip, readZipDirectory, type ZipLimits } from "../utils/zip-archive.js";
import {
  parseSetupBundleManifest,
  SETUP_BUNDLE_MANIFEST,
  SETUP_BUNDLE_MAX_BYTES,
  setupItemId,
  type SetupBundleManifest,
  type SetupItemKind,
  type SetupMcpServer
} from "./setup-bundle-format.js";
import { recordSetupImport } from "./setup-import-ledger.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { makeHostStagingDirSync } from "../platform/host-staging.js";

export interface SetupImportTargets {
  configDir: string;
  /** Where imported skills install (the global Mokun skills dir). */
  skillTargetRoot: string;
  existingSkills: readonly ExistingSkillIdentity[];
  existingMcpServers: readonly SetupMcpServer[];
}

export type SetupItemStatus = "new" | "unchanged" | "conflict";

export interface SetupPreviewItem {
  id: string;
  kind: SetupItemKind;
  name: string;
  description?: string;
  status: SetupItemStatus;
  /** What lands where (a command line, a target path). */
  detail?: string;
  warnings: string[];
}

export interface SetupBundlePreview {
  /** sha256 of the archive — `importSetupBundle` requires it. */
  digest: string;
  name?: string;
  createdAt: string;
  items: SetupPreviewItem[];
}

export interface ImportSetupBundleInput extends SetupImportTargets {
  archivePath: string;
  expectedDigest: string;
  /** Item ids the user unticked. */
  skip?: string[];
  /** Conflicting item ids the user chose to overwrite. */
  replace?: string[];
  /** The host's MCP config writer (global scope). */
  addMcpServer: (server: SetupMcpServer) => Promise<void> | void;
}

export interface ImportSetupBundleResult {
  installed: Array<{ id: string; kind: SetupItemKind; name: string }>;
  unchanged: string[];
  skipped: string[];
  errors: Array<{ id: string; error: string }>;
  /** Skill ids the installer wrote (the host re-discovers and enables them). */
  installedSkillIds: string[];
}

interface ExtractedBundle {
  dir: string;
  digest: string;
  manifest: SetupBundleManifest;
}

function archiveDigest(archivePath: string): string {
  return createHash("sha256").update(readFileSync(archivePath)).digest("hex");
}

/** No links of any kind: an export never writes one. */
function assertNoLinks(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (lstatSync(full).isSymbolicLink()) {
      throw new Error(`Setup bundle contains a link (${entry.name}); refusing to import it.`);
    }
    if (entry.isDirectory()) assertNoLinks(full);
  }
}

/**
 * A bundle is skills, commands and a manifest, so it takes the document-archive
 * bounds (`source-admission.ts`): the expansion bound is four times the packed cap.
 * @provenance derived from SETUP_BUNDLE_MAX_BYTES and the document-archive bounds
 */
const SETUP_BUNDLE_LIMITS: ZipLimits = {
  maxEntries: MAX_DOCUMENT_ARCHIVE_ENTRIES,
  maxExpandedBytes: MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES
};

async function withExtracted<T>(
  archivePath: string,
  expectedDigest: string | undefined,
  fn: (bundle: ExtractedBundle) => Promise<T> | T
): Promise<T> {
  if (!path.isAbsolute(archivePath) || !existsSync(archivePath)) {
    throw new Error("Setup bundle was not found");
  }
  if (statSync(archivePath).size > SETUP_BUNDLE_MAX_BYTES) {
    throw new Error("Setup bundle is too large");
  }
  const digest = archiveDigest(archivePath);
  if (expectedDigest !== undefined && digest !== expectedDigest) {
    throw new Error("The setup bundle changed since the preview — preview it again.");
  }
  const names = readZipDirectory(archivePath, SETUP_BUNDLE_LIMITS).map((entry) => entry.name);
  if (!names.includes(SETUP_BUNDLE_MANIFEST)) {
    throw new Error("Not a Mokun setup bundle (missing mokun-setup.json).");
  }
  const dir = makeHostStagingDirSync("mokun-setup-import-");
  try {
    extractZip(archivePath, dir, SETUP_BUNDLE_LIMITS);
    assertNoLinks(dir);
    const manifest = parseSetupBundleManifest(
      JSON.parse(readFileSync(path.join(dir, SETUP_BUNDLE_MANIFEST), "utf8")) as unknown
    );
    return await fn({ dir, digest, manifest });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function bundlePath(bundle: ExtractedBundle, rel: string): string {
  return path.join(bundle.dir, ...rel.split("/"));
}

function skillTarget(skillDir: string, targetRoot: string): string {
  const raw = readFileSync(path.join(skillDir, "SKILL.md"), "utf8");
  const name = parseFrontmatter(raw).meta["name"];
  return path.join(
    targetRoot,
    normalizeSkillIdSegment(typeof name === "string" ? name : path.basename(skillDir))
  );
}

function sameTree(a: string, b: string): boolean {
  try {
    return skillContentDigest(realpathSync(a)) === skillContentDigest(realpathSync(b));
  } catch (error) {
    noteSuppressedError("setup-bundle-import.sameTree", error, "probe");
    return false;
  }
}

function sameFile(a: string, b: string): boolean {
  return existsSync(b) && readFileSync(a).equals(readFileSync(b));
}

/** MCP entries compared without enabled state and without the values a bundle leaves out. */
function comparableServer(server: SetupMcpServer, blank: readonly string[]): string {
  const strip = (record: Record<string, string> | undefined) =>
    record
      ? Object.fromEntries(Object.entries(record).map(([k, v]) => [k, blank.includes(k) ? "" : v]))
      : undefined;
  const { enabled: _enabled, secretsRemoved: _removed, ...rest } = server;
  return canonicalJson({ ...rest, env: strip(server.env), headers: strip(server.headers) });
}

function hookGroups(config: MokunProjectHooksConfig): Array<[string, string]> {
  return Object.entries(config.hooks ?? {}).flatMap(([event, groups]) =>
    (groups ?? []).map((group) => [event, canonicalJson(group)] as [string, string])
  );
}

function readSetupHooks(configDir: string): MokunProjectHooksConfig {
  const file = setupImportedHooksPath(configDir);
  if (!existsSync(file)) return { enabled: true, hooks: {} };
  return normalizeHooksConfig(JSON.parse(readFileSync(file, "utf8")) as unknown);
}

function previewItems(bundle: ExtractedBundle, targets: SetupImportTargets): SetupPreviewItem[] {
  const { manifest } = bundle;
  const items: SetupPreviewItem[] = [];
  for (const skill of manifest.skills) {
    const source = bundlePath(bundle, skill.dir);
    const target = skillTarget(source, targets.skillTargetRoot);
    const review = reviewSkillPackage(source);
    const warnings = review.findings
      .filter(
        (f) => f.severity === "danger" || f.code === "skill_hooks" || f.code === "scripts_dir"
      )
      .map((f) => f.message);
    const owner = targets.existingSkills.find(
      (s) => s.id === path.basename(target) && path.resolve(s.sourceDir) !== path.resolve(target)
    );
    if (owner) warnings.push(`A skill with this name is already installed at ${owner.sourceDir}.`);
    items.push({
      id: setupItemId("skill", skill.name),
      kind: "skill",
      name: skill.name,
      ...(skill.description ? { description: skill.description } : {}),
      status: !existsSync(target) ? "new" : sameTree(source, target) ? "unchanged" : "conflict",
      detail: target,
      warnings
    });
  }
  for (const kind of ["command", "agent"] as const) {
    for (const entry of kind === "command" ? manifest.commands : manifest.agents) {
      const target = path.join(targets.configDir, `${kind}s`, path.basename(entry.file));
      const source = bundlePath(bundle, entry.file);
      items.push({
        id: setupItemId(kind, entry.name),
        kind,
        name: entry.name,
        status: !existsSync(target) ? "new" : sameFile(source, target) ? "unchanged" : "conflict",
        detail: target,
        warnings: []
      });
    }
  }
  for (const server of manifest.mcpServers) {
    const removed = server.secretsRemoved ?? [];
    const existing = targets.existingMcpServers.find((s) => s.name === server.name);
    const warnings = ["Arrives turned off — turn it on in MCP settings after checking it."];
    if (removed.length > 0) warnings.push(`Needs your own values for: ${removed.join(", ")}.`);
    if (server.url) warnings.push("Remote server — it may ask you to sign in.");
    items.push({
      id: setupItemId("mcp", server.name),
      kind: "mcp",
      name: server.name,
      status: !existing
        ? "new"
        : comparableServer(existing, removed) === comparableServer(server, removed)
          ? "unchanged"
          : "conflict",
      detail: server.url ?? [server.command, ...(server.args ?? [])].filter(Boolean).join(" "),
      warnings
    });
  }
  if (manifest.hooks) {
    const incoming = normalizeHooksConfig(
      JSON.parse(readFileSync(bundlePath(bundle, manifest.hooks.file), "utf8")) as unknown
    );
    const present = new Set(hookGroups(readSetupHooks(targets.configDir)).map((g) => g.join("\0")));
    const groups = hookGroups(incoming);
    const commands = groups.map(([, json]) => json).join("\n");
    const warnings = [
      "Hooks run shell commands. They stay off until you approve the imported hooks in Settings → Hooks."
    ];
    if (/(?:^|["\s])(?:~\/|\/(?:Users|home)\/)/.test(commands)) {
      warnings.push("Some hook commands point at scripts on the sender's machine.");
    }
    items.push({
      id: setupItemId("hooks"),
      kind: "hooks",
      name: `${manifest.hooks.commandCount} hook command(s)`,
      status: groups.every((g) => present.has(g.join("\0"))) ? "unchanged" : "new",
      detail: setupImportedHooksPath(targets.configDir),
      warnings
    });
  }
  return items;
}

export async function previewSetupBundle(
  input: SetupImportTargets & { archivePath: string }
): Promise<SetupBundlePreview> {
  return withExtracted(input.archivePath, undefined, (bundle) => ({
    digest: bundle.digest,
    ...(bundle.manifest.name ? { name: bundle.manifest.name } : {}),
    createdAt: bundle.manifest.createdAt,
    items: previewItems(bundle, input)
  }));
}

function mergeSetupHooks(configDir: string, incoming: MokunProjectHooksConfig): void {
  const current = readSetupHooks(configDir);
  const hooks = { ...(current.hooks ?? {}) };
  for (const [event, groups] of Object.entries(incoming.hooks ?? {})) {
    const key = event as keyof typeof hooks;
    const existing = hooks[key] ?? [];
    const seen = new Set(existing.map((group) => canonicalJson(group)));
    hooks[key] = [
      ...existing,
      ...(groups ?? []).filter((group) => !seen.has(canonicalJson(group)))
    ];
  }
  writeFileAtomic(
    setupImportedHooksPath(configDir),
    `${JSON.stringify({ enabled: true, hooks }, null, 2)}\n`
  );
}

async function applyItem(
  item: SetupPreviewItem,
  bundle: ExtractedBundle,
  input: ImportSetupBundleInput,
  result: ImportSetupBundleResult
): Promise<void> {
  const { manifest } = bundle;
  if (item.kind === "skill") {
    const skill = manifest.skills.find((s) => setupItemId("skill", s.name) === item.id);
    if (!skill) return;
    const installed = await installSkillPackage({
      sourcePath: bundlePath(bundle, skill.dir),
      targetRoot: input.skillTargetRoot,
      scope: "global",
      existingSkills: input.existingSkills
    });
    if (!installed.success) throw new Error(installed.error ?? "Skill install failed");
    result.installedSkillIds.push(...(installed.installedSkills ?? []).map((s) => s.skillId));
  } else if (item.kind === "command" || item.kind === "agent") {
    const list = item.kind === "command" ? manifest.commands : manifest.agents;
    const entry = list.find((e) => setupItemId(item.kind, e.name) === item.id);
    if (!entry) return;
    const target = path.join(input.configDir, `${item.kind}s`, path.basename(entry.file));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileAtomic(target, readFileSync(bundlePath(bundle, entry.file), "utf8"));
  } else if (item.kind === "mcp") {
    const server = manifest.mcpServers.find((s) => setupItemId("mcp", s.name) === item.id);
    if (!server) return;
    const { secretsRemoved: _removed, ...entry } = server;
    await input.addMcpServer({ ...entry, enabled: false });
  } else if (manifest.hooks) {
    mergeSetupHooks(
      input.configDir,
      normalizeHooksConfig(
        JSON.parse(readFileSync(bundlePath(bundle, manifest.hooks.file), "utf8")) as unknown
      )
    );
  }
  result.installed.push({ id: item.id, kind: item.kind, name: item.name });
}

export async function importSetupBundle(
  input: ImportSetupBundleInput
): Promise<ImportSetupBundleResult> {
  return withExtracted(input.archivePath, input.expectedDigest, async (bundle) => {
    const result: ImportSetupBundleResult = {
      installed: [],
      unchanged: [],
      skipped: [],
      errors: [],
      installedSkillIds: []
    };
    for (const item of previewItems(bundle, input)) {
      if (input.skip?.includes(item.id)) {
        result.skipped.push(item.id);
      } else if (item.status === "unchanged") {
        result.unchanged.push(item.id);
      } else if (item.status === "conflict" && !input.replace?.includes(item.id)) {
        result.skipped.push(item.id);
      } else {
        try {
          await applyItem(item, bundle, input, result);
        } catch (error) {
          result.errors.push({ id: item.id, error: unknownErrorMessage(error) });
        }
      }
    }
    recordSetupImport(input.configDir, {
      digest: bundle.digest,
      ...(bundle.manifest.name ? { name: bundle.manifest.name } : {}),
      createdAt: bundle.manifest.createdAt,
      importedAt: new Date().toISOString(),
      items: result.installed
    });
    return result;
  });
}
