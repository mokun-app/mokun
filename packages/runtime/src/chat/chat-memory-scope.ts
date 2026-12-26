/**
 * Which workspace hashes a chat project's memory is read and written under:
 * its own root, the read-only repos that carry its name and, for an older
 * workspace layout, the indexed project it belongs to.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { slugifyChatName } from "./chat-name-slug.js";
import type { ChatProjectReadOnlyPath } from "./chat-project-sources.js";
import { canonicalizePath, hashWorkspace } from "../utils/canonical-path.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * A folder directly under the user's home holds many unrelated projects
 * (Documents, Developer, Desktop, …, whatever the system language calls
 * them); a memory scope never widens to one.
 */
function isHomeLevelContainer(dir: string): boolean {
  return canonicalizePath(path.dirname(dir)) === canonicalizePath(os.homedir());
}

type IndexedProject = {
  name: string;
  rootPath: string;
  readOnlyPaths?: ChatProjectReadOnlyPath[];
};

function addIndexedProjectScopes(
  scopePaths: Set<string>,
  match: IndexedProject,
  oldDirSlug: string
): void {
  scopePaths.add(match.rootPath);
  for (const rop of match.readOnlyPaths ?? []) {
    if (rop.path && rop.enabled !== false && fs.existsSync(rop.path)) {
      scopePaths.add(path.resolve(rop.path));
      const parent = path.dirname(path.resolve(rop.path));
      const basenameSlug = slugifyChatName(
        path.basename(path.resolve(rop.path)).replace(/-\d+$/, ""),
        ""
      );
      if (oldDirSlug && basenameSlug === oldDirSlug && !isHomeLevelContainer(parent)) {
        scopePaths.add(parent);
      }
    }
  }
}

// Old-format workspace: if the workspace sits directly inside configDir (not in
// Chat Projects/Projects/), find the matching new-format project and pull in its paths.
// Comparisons are done case-insensitively because macOS's realpathSync preserves
// the caller's casing rather than the filesystem's canonical casing.
function addOldFormatProjectScopes(
  scopePaths: Set<string>,
  workspaceRoot: string,
  configDir: string
): void {
  const realConfigDir = canonicalizePath(configDir);
  const realWorkspace = canonicalizePath(workspaceRoot);
  const chatProjectsBase = path.join(realConfigDir, "Chat Projects", "Projects");
  const chatWorkspaceDir = path.join(realConfigDir, "Chat Workspace");

  const lw = realWorkspace.toLowerCase();
  const isNewFormat =
    lw.startsWith(chatProjectsBase.toLowerCase() + path.sep) ||
    lw === chatWorkspaceDir.toLowerCase() ||
    lw.startsWith(chatWorkspaceDir.toLowerCase() + path.sep);

  const isInsideConfigDir =
    lw.startsWith(realConfigDir.toLowerCase() + path.sep) ||
    lw.startsWith(configDir.toLowerCase() + path.sep);

  if (!isNewFormat && isInsideConfigDir) {
    // Strip trailing -<digits> from old-format dir names to get the project slug.
    const oldDirSlug = slugifyChatName(path.basename(workspaceRoot).replace(/-\d+$/, ""), "");
    try {
      const indexPath = path.join(configDir, "Chat Projects", "index.json");
      const index = JSON.parse(fs.readFileSync(indexPath, "utf-8")) as {
        projects?: IndexedProject[];
      };
      const match = (index.projects ?? []).find((p) => {
        return (
          slugifyChatName(p.name, "") === oldDirSlug ||
          slugifyChatName(path.basename(p.rootPath).replace(/-\d+$/, ""), "") === oldDirSlug
        );
      });
      if (match) addIndexedProjectScopes(scopePaths, match, oldDirSlug);
    } catch (error) {
      // non-fatal — no index or parse error
      noteSuppressedError("chat-project-context.buildMemoryWorkspaceHashes", error, "probe");
    }
  }
}

export function buildMemoryWorkspaceHashes(
  workspaceRoot: string,
  projectName: string,
  readOnlyPaths: ChatProjectReadOnlyPath[],
  configDir?: string
): string[] {
  const projectSlug = slugifyChatName(projectName, "");
  const scopePaths = new Set<string>([workspaceRoot]);

  for (const entry of readOnlyPaths) {
    if (!entry.path || !fs.existsSync(entry.path)) continue;
    const root = path.resolve(entry.path);
    scopePaths.add(root);

    const basenameSlug = slugifyChatName(path.basename(root), "");
    const labelSlug = slugifyChatName(entry.label, "");
    const matchesProjectName =
      projectSlug.length > 0 && (basenameSlug === projectSlug || labelSlug === projectSlug);
    if (!matchesProjectName) continue;

    const parent = path.dirname(root);
    if (parent !== root && !isHomeLevelContainer(parent)) {
      scopePaths.add(parent);
    }
  }

  if (configDir) addOldFormatProjectScopes(scopePaths, workspaceRoot, configDir);

  return [...new Set([...scopePaths].map((scopePath) => hashWorkspace(scopePath)))];
}
