import { stat as fsStat } from "node:fs/promises";
import * as path from "node:path";
import { findGrantedPaths, findSimilarFiles, isImageFile } from "../workspace-read/utils.js";
import type { IndentationParams } from "../workspace-read/extractors.js";
export type { IndentationParams };
import { hasBinarySample } from "../workspace-read/text-source.js";
import {
  DEFAULT_LINE_LIMIT,
  readIndentationWindow,
  readNotice,
  readSliceWindow,
  stoppedAtLimit,
  type ReadWindow
} from "../workspace-read/windows.js";
import { validateSandbox } from "../../workspace/guards.js";
import { hashLinesStateful } from "../../workspace/anchor-state-manager.js";
import { withHashlineDisclosure } from "../../utils/line-hashing.js";
import { clampReadWindow } from "./workspace-read-seek-policy.js";
import { isMissingPathError, unknownErrorMessage } from "../../utils/unknown-error.js";

function formatNumberedRead(
  displayLines: string[],
  displayOffset: number,
  includeAnchors?: boolean
): string {
  const body = displayLines.map((l, i) => `${displayOffset + i}: ${l}`).join("\n");
  return includeAnchors ? withHashlineDisclosure(body) : body;
}

export type ReadMode = "slice" | "indentation";

export interface ReadFileResult {
  success: true;
  path: string;
  content: string;
  totalLines: number;
  readLines: number;
  truncated: boolean;
  truncationReason?: "byteLimit" | "lineLimit" | "none";
}

export interface ReadFileError {
  success: false;
  path: string;
  error: string;
  suggestions?: string[];
}

export interface ListDirectoryResult {
  success: true;
  path: string;
  entries: string[];
  totalEntries: number;
  truncated: boolean;
}

export type ReadResult = ReadFileResult | ReadFileError | ListDirectoryResult;

/** A read that returns a message instead of file lines. */
function messageResult(relativePath: string, content: string): ReadFileResult {
  return {
    success: true,
    path: relativePath,
    content,
    totalLines: 0,
    readLines: 0,
    truncated: false,
    truncationReason: "none"
  };
}

/** The read window as numbered lines, hash-anchored on request, with what was left out. */
function formatReadWindow(
  relativePath: string,
  window: ReadWindow,
  limit: number,
  anchors: {
    absPath: string;
    includeAnchors: boolean | undefined;
    anchorTaskId: string | undefined;
  }
): ReadFileResult {
  const { absPath, includeAnchors, anchorTaskId } = anchors;
  // Format with line numbers (optionally hash-anchored for precise edits)
  const lines = window.lineCount === 0 ? [] : window.content.split("\n");
  const anchored = includeAnchors && lines.length > 0;
  const displayLines = anchored
    ? hashLinesStateful(absPath, window.content, anchorTaskId).split("\n")
    : lines;
  const formatted = formatNumberedRead(displayLines, window.displayOffset, anchored);
  const lineLimited = stoppedAtLimit(window, limit) || window.truncatedByLines;

  return {
    success: true,
    path: relativePath,
    content: formatted + readNotice(window, limit),
    totalLines: window.totalLines,
    readLines: lines.length,
    truncated: window.truncatedByBytes || lineLimited,
    truncationReason: window.truncatedByBytes ? "byteLimit" : lineLimited ? "lineLimit" : "none"
  };
}

export class WorkspaceRead {
  private readonly extraRoots: string[];

  constructor(
    private readonly workspaceRoot: string,
    options?: { extraRoots?: string[] }
  ) {
    this.extraRoots = options?.extraRoots ?? [];
  }

  async execute(
    relativePath: string,
    options?: {
      offset?: number;
      limit?: number;
      mode?: ReadMode;
      indentation?: IndentationParams;
      includeAnchors?: boolean;
      anchorTaskId?: string;
    }
  ): Promise<ReadResult> {
    const { mode = "slice", indentation, includeAnchors, anchorTaskId } = options ?? {};
    const { offset, limit } = clampReadWindow(options?.offset, options?.limit, DEFAULT_LINE_LIMIT);

    let absPath: string;
    try {
      absPath = validateSandbox(this.workspaceRoot, relativePath, this.extraRoots);
    } catch (err) {
      return { success: false, path: relativePath, error: unknownErrorMessage(err) };
    }

    let stats: import("node:fs").Stats;
    try {
      stats = await fsStat(absPath);
    } catch (err: unknown) {
      return this.statFailure(relativePath, absPath, err);
    }

    if (stats.isDirectory()) {
      return this.listDirectory(relativePath, absPath, offset, limit);
    }

    if (stats.size === 0) {
      return messageResult(
        relativePath,
        "<system-reminder>Warning: the file exists but the contents are empty.</system-reminder>"
      );
    }

    const ext = path.extname(relativePath).toLowerCase();
    if (isImageFile(ext)) {
      // The tool handler tries document extraction (OCR) when it sees this prefix.
      return messageResult(
        relativePath,
        `Image file: ${relativePath}\n` +
          "No text could be read from the image itself. " +
          "For visual inspection, attach the image via @path/to/image.png in your next message or use the composer attachment control."
      );
    }

    if (await hasBinarySample(absPath, ext, stats.size)) {
      return {
        success: false,
        path: relativePath,
        error: `Cannot read binary file: ${relativePath}`
      };
    }

    const window =
      mode === "indentation" && indentation
        ? await readIndentationWindow(absPath, stats.size, indentation, limit)
        : await readSliceWindow(absPath, stats.size, offset, limit);

    return formatReadWindow(relativePath, window, limit, {
      absPath,
      includeAnchors,
      anchorTaskId
    });
  }

  private async statFailure(
    relativePath: string,
    absPath: string,
    err: unknown
  ): Promise<ReadFileError> {
    if (!isMissingPathError(err)) {
      return {
        success: false,
        path: relativePath,
        error: `Cannot stat file: ${unknownErrorMessage(err)}`
      };
    }
    // Look where the path points: a granted folder's file is suggested relative to that folder.
    const root =
      this.extraRoots.find((extra) => {
        const rel = path.relative(extra, absPath);
        return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
      }) ?? this.workspaceRoot;
    const granted = await findGrantedPaths(this.workspaceRoot, this.extraRoots, relativePath);
    const suggestions = [...granted, ...(await findSimilarFiles(root, absPath))];
    let message = `File does not exist: ${relativePath}`;
    if (granted.length > 0) {
      message += " It exists in a granted folder — read it by its absolute path.";
    }
    return { success: false, path: relativePath, error: message, suggestions };
  }

  private async listDirectory(
    relativePath: string,
    absPath: string,
    offset: number,
    limit: number
  ): Promise<ListDirectoryResult | ReadFileError> {
    try {
      const { readdirSync } = await import("node:fs");
      const entries = readdirSync(absPath).sort((a, b) => a.localeCompare(b));
      const start = offset - 1;
      const sliced = entries.slice(start, start + limit);
      return {
        success: true,
        path: relativePath,
        entries: sliced,
        totalEntries: entries.length,
        truncated: start + sliced.length < entries.length
      };
    } catch (err: unknown) {
      return {
        success: false,
        path: relativePath,
        error: `Cannot list directory: ${unknownErrorMessage(err)}`
      };
    }
  }
}
