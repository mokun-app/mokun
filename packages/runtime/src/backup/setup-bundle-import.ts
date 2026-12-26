/**
 * Import a previewed "Share my setup" bundle (`setup-bundle-preview.ts`), only
 * with the previewed archive digest. It installs through the existing owners —
 * skills via `installSkillPackage`, command and agent files into the user
 * folders their loaders read, MCP entries through the host's MCP config writer
 * (turned OFF: a stranger's server command runs only once the user turns it
 * on), hooks into the imported-hooks layer (`setupImportedHooksPath`) behind
 * the imported-hooks approval — never trusted on import.
 *
 * Re-importing the same content is a no-op per item (`unchanged`); a
 * conflicting item is replaced only when the user said so. Provenance goes to
 * `<configDir>/setup-imports.json`.
 */

import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { normalizeHooksConfig } from "../agent/hooks/project-hooks.js";

import { installSkillPackage } from "../skills/skill-installer.js";
import { writeFileAtomic } from "../utils/atomic-write.js";

import { setupItemId, type SetupItemKind, type SetupMcpServer } from "./setup-bundle-format.js";
import { recordSetupImport } from "./setup-import-ledger.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

import {
  type SetupImportTargets,
  type SetupPreviewItem,
  previewItems
} from "./setup-bundle-preview.js";
import { type ExtractedBundle, bundlePath, withExtracted } from "./setup-bundle-extract.js";
import { mergeSetupHooks } from "./setup-bundle-hooks.js";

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
