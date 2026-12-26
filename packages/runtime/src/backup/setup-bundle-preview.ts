/**
 * Preview a "Share my setup" bundle (`setup-bundle-format.ts`): extract,
 * validate, and say per item whether it is new, unchanged or a conflict, with
 * warnings (scripts, hooks need approval, MCP needs values or sign-in).
 * Nothing is written.
 */
import path from "node:path";
import type { ExistingSkillIdentity } from "../skills/skill-installer.js";
import {
  type SetupMcpServer,
  type SetupItemKind,
  type SetupBundleManifest,
  setupItemId
} from "./setup-bundle-format.js";
import { readFileSync, realpathSync, existsSync } from "node:fs";
import { parseFrontmatter } from "../skills/frontmatter-parser.js";
import { normalizeSkillIdSegment } from "../utils/skill-identity.js";
import { skillContentDigest } from "../skills/skill-install-swap.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { canonicalJson } from "../utils/canonical-json.js";
import { reviewSkillPackage } from "../skills/registry/skill-install-review.js";
import { normalizeHooksConfig } from "../agent/hooks/project-hooks.js";
import { setupImportedHooksPath } from "../agent/hooks/hook-layers.js";
import { type ExtractedBundle, bundlePath, withExtracted } from "./setup-bundle-extract.js";
import { hookGroups, readSetupHooks } from "./setup-bundle-hooks.js";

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
    noteSuppressedError("setup-bundle-preview.sameTree", error, "probe");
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

function previewSkill(
  skill: SetupBundleManifest["skills"][number],
  bundle: ExtractedBundle,
  targets: SetupImportTargets
): SetupPreviewItem {
  const source = bundlePath(bundle, skill.dir);
  const target = skillTarget(source, targets.skillTargetRoot);
  const review = reviewSkillPackage(source);
  const warnings = review.findings
    .filter((f) => f.severity === "danger" || f.code === "skill_hooks" || f.code === "scripts_dir")
    .map((f) => f.message);
  const owner = targets.existingSkills.find(
    (s) => s.id === path.basename(target) && path.resolve(s.sourceDir) !== path.resolve(target)
  );
  if (owner) warnings.push(`A skill with this name is already installed at ${owner.sourceDir}.`);
  return {
    id: setupItemId("skill", skill.name),
    kind: "skill",
    name: skill.name,
    ...(skill.description ? { description: skill.description } : {}),
    status: !existsSync(target) ? "new" : sameTree(source, target) ? "unchanged" : "conflict",
    detail: target,
    warnings
  };
}

function previewFileEntry(
  kind: "command" | "agent",
  entry: SetupBundleManifest["commands"][number],
  bundle: ExtractedBundle,
  targets: SetupImportTargets
): SetupPreviewItem {
  const target = path.join(targets.configDir, `${kind}s`, path.basename(entry.file));
  const source = bundlePath(bundle, entry.file);
  return {
    id: setupItemId(kind, entry.name),
    kind,
    name: entry.name,
    status: !existsSync(target) ? "new" : sameFile(source, target) ? "unchanged" : "conflict",
    detail: target,
    warnings: []
  };
}

function previewMcpServer(server: SetupMcpServer, targets: SetupImportTargets): SetupPreviewItem {
  const removed = server.secretsRemoved ?? [];
  const existing = targets.existingMcpServers.find((s) => s.name === server.name);
  const warnings = ["Arrives turned off — turn it on in MCP settings after checking it."];
  if (removed.length > 0) warnings.push(`Needs your own values for: ${removed.join(", ")}.`);
  if (server.url) warnings.push("Remote server — it may ask you to sign in.");
  return {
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
  };
}

function previewHooks(
  ref: NonNullable<SetupBundleManifest["hooks"]>,
  bundle: ExtractedBundle,
  targets: SetupImportTargets
): SetupPreviewItem {
  const incoming = normalizeHooksConfig(
    JSON.parse(readFileSync(bundlePath(bundle, ref.file), "utf8")) as unknown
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
  return {
    id: setupItemId("hooks"),
    kind: "hooks",
    name: `${ref.commandCount} hook command(s)`,
    status: groups.every((g) => present.has(g.join("\0"))) ? "unchanged" : "new",
    detail: setupImportedHooksPath(targets.configDir),
    warnings
  };
}

export function previewItems(
  bundle: ExtractedBundle,
  targets: SetupImportTargets
): SetupPreviewItem[] {
  const { manifest } = bundle;
  const items: SetupPreviewItem[] = [];
  for (const skill of manifest.skills) items.push(previewSkill(skill, bundle, targets));
  for (const kind of ["command", "agent"] as const) {
    for (const entry of kind === "command" ? manifest.commands : manifest.agents) {
      items.push(previewFileEntry(kind, entry, bundle, targets));
    }
  }
  for (const server of manifest.mcpServers) items.push(previewMcpServer(server, targets));
  if (manifest.hooks) items.push(previewHooks(manifest.hooks, bundle, targets));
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
