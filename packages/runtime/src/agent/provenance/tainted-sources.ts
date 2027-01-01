/**
 * Files untrusted by origin: tainted paths (attachments, majority-untrusted
 * writes, downloads) and the directories a clone or download filled.
 */

import nodePath from "node:path";

import { ChatServers } from "./chat-servers.js";
import { ForeignMarks } from "./foreign-marks.js";
import { foreignSourcePathsFromCall } from "./foreign-source-paths.js";
import { downloadedPathsFromToolResult } from "./shell-retrieval.js";
import { normalizeWorkspaceRelPath } from "../../workspace/workspace-scan-utils.js";
import { listedFileBlocks } from "./listed-file-blocks.js";
import { buildShingleHashes } from "./tool-result-provenance.js";
import { extractUrlsAndDomains } from "./named-urls.js";
import type { ToolResultProvenance } from "./types.js";
import { rootRelativePath } from "./ledger-support.js";
import { trimTrailing } from "../../utils/char-trim.js";

/** A finished call as the origin checks read it. */
export interface ArrivingCall {
  toolName: string;
  argumentsJson: string;
  content: string;
  workspaceRoot?: string | undefined;
}

export class TaintedSources {
  private readonly taintedPaths = new Set<string>();
  /** Directories and files a clone or download filled with other people's content (read-only taint: running them is not gated). */
  private readonly foreignRoots = new Set<string>();
  /** The same files as they are on disk, wherever they are moved or copied to. */
  readonly marks = new ForeignMarks();

  /** Whose answers and downloads are the project's own. */
  readonly ownServers: ChatServers;

  constructor(sessionId = "") {
    this.ownServers = new ChatServers(sessionId);
  }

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
  noteTaintedSource(path: string, workspaceRoot?: string): void {
    const normalizedPath = normalizeWorkspaceRelPath(path);
    if (normalizedPath) this.taintedPaths.add(normalizedPath);
    if (workspaceRoot !== undefined || nodePath.isAbsolute(path)) {
      this.marks.noteArrival(nodePath.resolve(workspaceRoot ?? "", path));
    }
  }

  /**
   * Mark a clone / download location foreign: reading anything under it
   * re-enters as untrusted. On disk it is marked when the step that brought it
   * names its start (`since`), and never where it holds the workspace itself.
   */
  noteForeignSource(path: string, workspaceRoot?: string, since?: number): void {
    const root = rootRelativePath(path, workspaceRoot);
    if (!root || root === "." || root === "..") return;
    this.foreignRoots.add(root);
    if (workspaceRoot === undefined) return;
    const abs = nodePath.resolve(workspaceRoot, path);
    const holdsWorkspace = !nodePath.relative(abs, workspaceRoot).startsWith("..");
    if (!holdsWorkspace) this.marks.noteArrival(abs, since);
  }

  /**
   * The files a call brought from outside (a download, a clone), marked. True
   * when it brought any. `since` is when the call started: a folder older than
   * that did not arrive with it. A file fetched from an untrusted domain is
   * untrusted by origin: reading it re-enters as untrusted, running it needs the user.
   */
  noteArrivals(
    call: ArrivingCall,
    isUntrustedDomain: (domain: string) => boolean,
    since?: number
  ): boolean {
    const { toolName, argumentsJson, content, workspaceRoot } = call;
    const fromOwnServer = this.ownServers.sentAll(call);
    const fetched = fromOwnServer
      ? []
      : downloadedPathsFromToolResult(toolName, argumentsJson, content, isUntrustedDomain);
    for (const path of fetched) this.noteTaintedSource(path, workspaceRoot);
    const arrived = foreignSourcePathsFromCall(toolName, argumentsJson, content, fromOwnServer);
    for (const path of arrived) this.noteForeignSource(path, workspaceRoot, since);
    return arrived.length > 0;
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

  /** Whether a call that read `paths` and returned `content` showed a tainted or foreign file. */
  shownBy(paths: readonly string[], content: string, workspaceRoot?: string): boolean {
    return (
      paths.some(
        (path) => this.hasTaintedPath(path) || this.isUnderForeignRoot(path, workspaceRoot)
      ) || this.listedIn(content, workspaceRoot) !== null
    );
  }

  hasTaintedPath(path: string): boolean {
    return this.taintedPaths.has(normalizeWorkspaceRelPath(path));
  }
}
