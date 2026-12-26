/**
 * Files untrusted by origin: tainted paths (attachments, majority-untrusted
 * writes, downloads) and the directories a clone or download filled.
 */

import { normalizeWorkspaceRelPath } from "../../workspace/workspace-scan-utils.js";
import { listedFileBlocks } from "./listed-file-blocks.js";
import { buildShingleHashes, extractUrlsAndDomains } from "./tool-result-provenance.js";
import type { ToolResultProvenance } from "./types.js";
import { rootRelativePath } from "./ledger-support.js";
import { trimTrailing } from "../../utils/char-trim.js";

export class TaintedSources {
  private readonly taintedPaths = new Set<string>();
  /** Directories and files a clone or download filled with other people's content (read-only taint: running them is not gated). */
  private readonly foreignRoots = new Set<string>();

  get pathCount(): number {
    return this.taintedPaths.size;
  }

  /** Taint a path that is already workspace-normalized. */
  addPath(normalizedPath: string): void {
    this.taintedPaths.add(normalizedPath);
  }

  /**
   * Mark a source file untrusted by origin (a user attachment). The shingle
   * ledger keeps one result's shingles only up to its cap; registering the path
   * means every later tool read of ANY part of it re-enters as untrusted.
   */
  noteTaintedSource(path: string): void {
    const normalizedPath = normalizeWorkspaceRelPath(path);
    if (normalizedPath) this.taintedPaths.add(normalizedPath);
  }

  /** Mark a clone / download location foreign: reading anything under it re-enters as untrusted. */
  noteForeignSource(path: string, workspaceRoot?: string): void {
    const root = rootRelativePath(path, workspaceRoot);
    if (root && root !== "." && root !== "..") this.foreignRoots.add(root);
  }

  /** What reading this path re-enters as, when it is tainted or under a foreign root. */
  reentryProvenance(
    path: string,
    content: string,
    workspaceRoot?: string
  ): ToolResultProvenance | null {
    const normalizedPath = normalizeWorkspaceRelPath(path);
    if (!normalizedPath) return null;
    if (!this.isUnderForeignRoot(path, workspaceRoot) && !this.taintedPaths.has(normalizedPath)) {
      return null;
    }
    const { urls, domains } = extractUrlsAndDomains(content);
    const shingleHashes = buildShingleHashes(content);
    return {
      toolName: "tainted_path_reentry",
      provenanceClass: "untrusted_origin",
      urls,
      domains,
      shingleHashes,
      reenteredFromTaintedPath: normalizedPath
    };
  }

  /**
   * The lines of a search result that belong to tainted files or foreign roots
   * (what the search read of them), found by the result's structure; null when
   * it lists none.
   */
  listedIn(
    content: string,
    workspaceRoot?: string
  ): { path: string; text: string; foreign: boolean } | null {
    const root = workspaceRoot ? trimTrailing(normalizeWorkspaceRelPath(workspaceRoot), "/") : "";
    let first: string | undefined;
    let foreign = false;
    const texts: string[] = [];
    for (const block of listedFileBlocks(content)) {
      const relative = rootRelativePath(block.path, workspaceRoot);
      const underForeign = this.isUnderForeignRoot(block.path, workspaceRoot);
      const tainted = [
        normalizeWorkspaceRelPath(block.path),
        relative,
        root ? `${root}/${relative}` : relative
      ].find((candidate) => this.taintedPaths.has(candidate));
      if (!underForeign && tainted === undefined) continue;
      first ??= underForeign ? block.path : tainted;
      foreign ||= underForeign;
      texts.push(block.text);
    }
    return first === undefined ? null : { path: first, text: texts.join("\n"), foreign };
  }

  isUnderForeignRoot(path: string, workspaceRoot?: string): boolean {
    const relative = rootRelativePath(path, workspaceRoot);
    return [...this.foreignRoots].some(
      (root) => relative === root || relative.startsWith(`${root}/`)
    );
  }

  hasTaintedPath(path: string): boolean {
    return this.taintedPaths.has(normalizeWorkspaceRelPath(path));
  }
}
