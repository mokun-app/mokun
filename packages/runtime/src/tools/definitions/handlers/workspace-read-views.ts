import { extractRegexSkeleton } from "../../../symbols/file-skeleton.js";
import {
  describeFoundSymbols,
  getFileSkeletonAst,
  getSymbolBlock
} from "../../../symbols/index.js";
import { hashLinesStateful } from "../../../workspace/anchor-state-manager.js";
import { ANCHOR_DELIMITER, withHashlineDisclosure } from "../../../utils/line-hashing.js";
import { validateSandbox } from "../../../workspace/guards.js";

import { readGuardedText } from "../../workspace-read/text-source.js";
import { recordWorkspaceRead } from "../../workspace/workspace-tools.js";

import { asStringArray } from "../../../utils/tool-arg-utils.js";

import { workspaceReduce, type WorkspaceReduceMode } from "../../workspace/workspace-reduce.js";

import {
  documentSkeleton,
  isExtractableDocumentPath,
  isStructuredDocumentPath
} from "./workspace-document-read.js";

import { mapReadPath } from "./workspace-read-paths.js";
import { capReadResult, readCharLimit, readFanoutBudget } from "../../workspace-read/result-cap.js";

import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import { isToolResultFailure } from "../../tool-result/tool-result-outcome.js";
import { reportOpenedFiles } from "../../../utils/tool-call-context.js";
import type { WorkspaceReadToolDeps } from "./workspace-read-tool-handlers.js";
import { readDepsForPath, readFailed, readWorkspacePathContent } from "./workspace-read-content.js";

function formatReadFanoutSection(logicalPath: string, content: string): string {
  try {
    const parsed = JSON.parse(content) as { ok?: boolean; result?: { message?: unknown } };
    if (parsed.ok === false && typeof parsed.result?.message === "string") {
      return `=== ${logicalPath} ===\nError: ${parsed.result.message}`;
    }
  } catch (error) {
    // plain file content
    noteSuppressedError("workspace-read-tool-handlers.formatReadFanoutSection", error, "probe");
  }
  // Belt-and-braces: an error envelope must NEVER surface as raw JSON in a
  // fan-out section (seen once as a suite-order-dependent flake). If the
  // strict parse above missed it, extract the message lexically.
  if (content.startsWith('{"ok":false')) {
    const message = content.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1];
    if (message) {
      return `=== ${logicalPath} ===\nError: ${message.replace(/\\"/g, '"')}`;
    }
  }
  return `=== ${logicalPath} ===\n${content}`;
}

function readExtraRoots(deps: WorkspaceReadToolDeps): string[] {
  return [...(deps.readOnlyRoots ?? []), ...(deps.workingFolder ? [deps.workingFolder] : [])];
}

/** One disclosure around the whole anchored read, however many paths it covers. */
export async function readSkeletonSections(
  args: Record<string, unknown>,
  deps: WorkspaceReadToolDeps
): Promise<string> {
  const { workspaceRoot, sessionId } = deps;
  const extraRoots = readExtraRoots(deps);
  const paths = asStringArray(args.paths, 8);
  if (paths.length === 0) return readFailed("workspace_read_skeleton requires paths");
  const includeAnchors = args.include_anchors === true;
  let anchored = false;
  const sections: string[] = [];
  const opened: string[] = [];
  for (const logicalPath of paths) {
    const relPath = mapReadPath(logicalPath, deps.workingFolder, workspaceRoot);
    try {
      const abs = validateSandbox(workspaceRoot, relPath, extraRoots);
      if (isStructuredDocumentPath(logicalPath)) {
        sections.push(
          `=== ${logicalPath} (outline) ===\n${await documentSkeleton(abs, logicalPath)}`
        );
        await recordWorkspaceRead(workspaceRoot, relPath, extraRoots, sessionId ?? "").catch(
          (error: unknown) =>
            noteSuppressedError("workspace-read.document-skeleton", error, "best-effort")
        );
        opened.push(logicalPath);
        continue;
      }
      const guarded = await readGuardedText(abs, logicalPath);
      if (!guarded.ok) {
        sections.push(`=== ${logicalPath} ===\nError: ${guarded.error}`);
        continue;
      }
      const raw = guarded.text;
      let skeleton =
        (await getFileSkeletonAst(abs, {
          includeAnchors,
          ...(sessionId ? { sessionId } : {})
        })) ?? extractRegexSkeleton(raw);
      if (includeAnchors && !skeleton.includes(ANCHOR_DELIMITER)) {
        skeleton = hashLinesStateful(abs, skeleton, sessionId);
      }
      await recordWorkspaceRead(workspaceRoot, relPath, extraRoots, sessionId ?? "").catch(
        (error: unknown) => {
          noteSuppressedError("workspace-read-tool-handlers.readSkeletonSections", error, "probe");
        }
      );
      sections.push(`=== ${logicalPath} (skeleton) ===\n${skeleton}`);
      opened.push(logicalPath);
      anchored = includeAnchors;
    } catch (err) {
      sections.push(`=== ${logicalPath} ===\nError: ${unknownErrorMessage(err, "read failed")}`);
    }
  }
  if (paths.length > 1) reportOpenedFiles(opened);
  const body = sections.join("\n\n");
  return anchored ? withHashlineDisclosure(body) : body;
}

export async function readSymbolSection(
  args: Record<string, unknown>,
  deps: WorkspaceReadToolDeps
): Promise<string> {
  const { workspaceRoot, sessionId } = deps;
  const extraRoots = readExtraRoots(deps);
  const logicalPath = typeof args.path === "string" ? args.path : "";
  const relPath = mapReadPath(logicalPath, deps.workingFolder, workspaceRoot);
  const symbol = typeof args.symbol === "string" ? args.symbol.trim() : "";
  const symbolType = typeof args.type === "string" ? args.type.trim() : undefined;
  if (!logicalPath || !symbol) return readFailed("workspace_read_symbol requires path and symbol");
  try {
    const abs = validateSandbox(workspaceRoot, relPath, extraRoots);
    let block = await getSymbolBlock(abs, symbol, symbolType);
    if (!block) {
      return readFailed(
        `symbol "${symbol}" not found in ${logicalPath}. ${await describeFoundSymbols(abs)}`
      );
    }
    const includeAnchors = args.include_anchors === true;
    if (includeAnchors) block = hashLinesStateful(abs, block, sessionId);
    await recordWorkspaceRead(workspaceRoot, relPath, extraRoots, sessionId ?? "").catch(
      (error: unknown) => {
        noteSuppressedError("workspace-read-tool-handlers.readSymbolSection", error, "probe");
      }
    );
    const section = `=== ${logicalPath} :: ${symbol} ===\n${block}`;
    return includeAnchors ? withHashlineDisclosure(section) : section;
  } catch (err) {
    return readFailed(unknownErrorMessage(err, "read failed"));
  }
}

/**
 * `workspace_reduce` and the excerpt / reduce views. A text reducer cannot read a binary document,
 * so a document goes to the document plane, which windows it by its own
 * budget: an excerpt of a PDF is its read, never "Cannot read binary file".
 */
export async function readReducedViews(
  targets: string[],
  mode: WorkspaceReduceMode,
  maxChars: number | undefined,
  deps: WorkspaceReadToolDeps
): Promise<string> {
  const { workspaceRoot, sessionId } = deps;
  const sections = await Promise.all(
    targets.map(async (target) => {
      const filePath = mapReadPath(target, deps.workingFolder, workspaceRoot);
      if (!filePath)
        return { text: `=== ${target} ===\nError: workspace_read view requires a path` };
      try {
        const content = isExtractableDocumentPath(filePath)
          ? await readWorkspacePathContent(target, filePath, readDepsForPath(deps), {})
          : await workspaceReduce(workspaceRoot, filePath, readExtraRoots(deps), {
              mode,
              ...(maxChars !== undefined ? { maxChars } : {}),
              ...(sessionId ? { sessionId } : {})
            });
        return {
          text: targets.length > 1 ? `=== ${target} ===\n${content}` : content,
          opened: !isToolResultFailure(content, "workspace_read")
        };
      } catch (error) {
        return { text: `=== ${target} ===\nError: ${unknownErrorMessage(error, "read failed")}` };
      }
    })
  );
  if (targets.length > 1) reportOpenedFiles(targets.filter((_, i) => sections[i]!.opened));
  return sections.map((section) => section.text).join("\n\n");
}

/** One section per file, the line limit and the character budget shared among them. */
export async function readFanout(
  multiPaths: string[],
  args: Record<string, unknown>,
  deps: WorkspaceReadToolDeps,
  readOptions: Parameters<typeof readWorkspacePathContent>[3]
): Promise<string> {
  const perFileLimit =
    typeof args.limit === "number"
      ? Math.max(50, Math.min(2000, args.limit))
      : Math.max(150, Math.floor(900 / multiPaths.length));
  const share = Math.floor(readFanoutBudget(readCharLimit(args.max_chars)) / multiPaths.length);
  const sections = await Promise.all(
    multiPaths.map(async (pLogical) => {
      const p = mapReadPath(pLogical, deps.workingFolder, deps.workspaceRoot);
      try {
        const content = await readWorkspacePathContent(pLogical, p, readDepsForPath(deps), {
          ...readOptions,
          limit: perFileLimit
        });
        return {
          text: formatReadFanoutSection(pLogical, capReadResult(content, share)),
          opened: !isToolResultFailure(content, "workspace_read")
        };
      } catch (err) {
        return { text: `=== ${pLogical} ===\nError: ${unknownErrorMessage(err, "read failed")}` };
      }
    })
  );
  reportOpenedFiles(multiPaths.filter((_, i) => sections[i]!.opened));
  return sections.map((section) => section.text).join("\n\n");
}
