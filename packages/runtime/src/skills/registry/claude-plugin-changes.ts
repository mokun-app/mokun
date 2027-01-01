/** What an update of an installed plugin would change, by comparing both folders. */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import { canonicalJson } from "../../utils/canonical-json.js";
import { listSkillHookPackage } from "../skill-hook-package-digest.js";
import {
  previewClaudePluginDir,
  type ClaudePluginComponentKind,
  type ClaudePluginLocalPreview
} from "./claude-plugin-preview.js";

export interface ClaudePluginChange {
  kind: ClaudePluginComponentKind;
  name: string;
}

export interface ClaudePluginChanges {
  added: ClaudePluginChange[];
  changed: ClaudePluginChange[];
  removed: ClaudePluginChange[];
  /** The hooks or any file they could run differ. */
  hooksChanged: boolean;
}

/** Relative path → content hash of every file, links by their target. */
function fileHashes(root: string): Map<string, string> {
  const listing = listSkillHookPackage(realpathSync(root));
  if (!listing.ok) return new Map();
  return new Map(
    listing.entries.map(({ rel, abs, link }) => [
      rel,
      createHash("sha256")
        .update(link ?? readFileSync(abs))
        .digest("hex")
    ])
  );
}

/** Component → everything that makes it what it is. */
function prints(
  preview: ClaudePluginLocalPreview,
  files: Map<string, string>
): Map<string, { change: ClaudePluginChange; print: string }> {
  const out = new Map<string, { change: ClaudePluginChange; print: string }>();
  for (const component of preview.components) {
    if (component.kind === "hook") continue;
    const { kind, name, description, path: at } = component;
    const own =
      at === undefined
        ? []
        : [...files].filter(([rel]) => !at || rel === at || rel.startsWith(`${at}/`));
    out.set(`${kind}:${name}`, {
      change: { kind, name },
      print: canonicalJson({ description: description ?? "", own })
    });
  }
  return out;
}

/** Prose cannot be run by a hook command; every other file can. */
const runnable = (files: Map<string, string>) =>
  canonicalJson([...files].filter(([rel]) => path.extname(rel) !== ".md").sort());

export function claudePluginChanges(
  installedRoot: string,
  nextRoot: string,
  next: ClaudePluginLocalPreview
): ClaudePluginChanges | undefined {
  if (!existsSync(installedRoot)) return undefined;
  const installed = previewClaudePluginDir(installedRoot);
  const beforeFiles = fileHashes(installedRoot);
  const afterFiles = fileHashes(nextRoot);
  const before = prints(installed, beforeFiles);
  const after = prints(next, afterFiles);
  const pick = (from: typeof before, keep: (key: string) => boolean) =>
    [...from].filter(([key]) => keep(key)).map(([, { change }]) => change);
  return {
    added: pick(after, (key) => !before.has(key)),
    changed: pick(
      after,
      (key) => before.has(key) && before.get(key)!.print !== after.get(key)!.print
    ),
    removed: pick(before, (key) => !after.has(key)),
    hooksChanged: runnable(beforeFiles) !== runnable(afterFiles)
  };
}
