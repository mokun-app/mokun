/**
 * The design board's file. A design's board is a whiteboard artifact in the
 * project library, in a hidden folder so neither the Library page nor the
 * variant listing shows it as a page: the one whiteboard format, saved through
 * the one save site, edited through the whiteboard IPC (`loadWhiteboard`,
 * `saveWhiteboard`, `renderWhiteboardEditor`, `exportWhiteboard` with this
 * `path`). Opening it lays the design's pages out the first time and keeps
 * later pages and removed pages true to the listing (`design-board.ts`).
 *
 * A page can be kept off the board without being deleted: the marker is the
 * page's own manifest (`hiddenFromBoard`, written by `setArtifactBoardHidden`
 * beside the one save site), not a board field — it belongs to the page, so it
 * survives a regenerated board, shows in every view of the page, and needs no
 * second format in the whiteboard spec.
 */

import { readFile } from "node:fs/promises";

import type { ArtifactPreviewUnit } from "../chat/chat-artifact-previews.js";
import { chatFileToolPath, resolveChatFileAcrossRoots } from "../chat/chat-files.js";
import { chatSessionRoot } from "../workspace/chat-session-layout.js";
import { readBoardHidden } from "../tools/artifact/artifact-manifest.js";
import { setArtifactBoardHidden } from "../tools/artifact/artifact-save.js";
import {
  saveWhiteboardContent,
  WhiteboardRevisionConflict
} from "../tools/artifact/artifact-whiteboard-save.js";
import { loadWhiteboardSpec } from "../tools/artifact/artifact-whiteboard-read.js";
import { readWhiteboardDocument } from "../whiteboard/whiteboard-document.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { emptyDesignBoard, reconcileDesignBoard } from "./design-board.js";
import { readDesignFlows } from "../design/design-board-links.js";

/** The board's ref, as the whiteboard IPC and the chat file grammar name it. */
export const DESIGN_BOARD_REF = "library/.design-board/board.html";

export interface OpenedDesignBoard {
  /** Pass as `path` (with the same `sessionId`) to the whiteboard IPC. */
  path: string;
  absolutePath: string;
  spec: WhiteboardSpec;
  revision: string;
  /** This call made the board file. */
  created: boolean;
  /** Page refs this call placed on the board. */
  added: string[];
  /** Ids of the page elements whose page is gone from the design. */
  missing: string[];
  /** Pages the board had no room for. */
  omitted: number;
  /** Pages kept off the board (`<sessionId>/<ref>`), still in the design. */
  hidden: string[];
  /** The board file was written by this call. */
  written: boolean;
}

/** The pages of `units` whose manifest keeps them off the board, as `<sessionId>/<ref>`. */
export function hiddenBoardPages(units: readonly ArtifactPreviewUnit[]): Set<string> {
  const hidden = new Set<string>();
  for (const unit of units) {
    for (const page of unit.pages) {
      if (readBoardHidden(page.absolutePath)) hidden.add(`${unit.sessionId}/${page.ref}`);
    }
  }
  return hidden;
}

/**
 * Keep the page `requested` (a ref of chat `sessionId`) off the design board, or
 * put it back. Returns the page's id on the board (`<sessionId>/<ref>`).
 */
export async function setDesignPageBoardHidden(input: {
  projectRoots: readonly string[];
  sessionId: string;
  requested: string;
  hidden: boolean;
}): Promise<string> {
  const file = resolveChatFileAcrossRoots(input.projectRoots, input.sessionId, input.requested);
  await setArtifactBoardHidden(file.abs, chatFileToolPath(file), input.hidden);
  return `${input.sessionId}/${file.ref}`;
}

/** Put every hidden page of the design back on the board; returns their ids. */
export async function showHiddenDesignPages(
  units: readonly ArtifactPreviewUnit[]
): Promise<string[]> {
  const shown: string[] = [];
  for (const unit of units) {
    for (const page of unit.pages) {
      if (!readBoardHidden(page.absolutePath)) continue;
      await setArtifactBoardHidden(page.absolutePath, page.ref, false);
      shown.push(`${unit.sessionId}/${page.ref}`);
    }
  }
  return shown;
}

/**
 * The board inside the HTML when its spec file cannot be read, or null when
 * there is no board file at all. A file that is there and holds no readable
 * board is an error: laying out a fresh board would overwrite it.
 */
async function recoverBoard(abs: string): Promise<WhiteboardSpec | null> {
  let html: string;
  try {
    html = await readFile(abs, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const embedded = readWhiteboardDocument(html);
  if (!embedded) throw new Error("The design board file could not be read; it was left untouched.");
  return embedded.spec;
}

/** A save that lost a race with another writer is redone on what that writer saved. */
const SAVE_ATTEMPTS = 2;

/**
 * The design's board, brought up to date with `units` (its pages) and saved
 * when that changed anything. `title` names a board made now.
 */
export async function openDesignBoard(input: {
  projectRoots: readonly string[];
  sessionId: string;
  units: readonly ArtifactPreviewUnit[];
  title: string;
}): Promise<OpenedDesignBoard> {
  const file = resolveChatFileAcrossRoots(input.projectRoots, input.sessionId, DESIGN_BOARD_REF);
  const saveRoot = chatSessionRoot(file.projectRoot, input.sessionId);
  const rel = chatFileToolPath(file);
  const flows = await readDesignFlows(input.units);
  for (let attempt = 1; ; attempt += 1) {
    const loaded = await loadWhiteboardSpec(file.abs);
    const recovered = loaded ? null : await recoverBoard(file.abs);
    const hidden = hiddenBoardPages(input.units);
    const result = reconcileDesignBoard(
      loaded?.spec ?? recovered ?? emptyDesignBoard(input.title),
      input.units,
      hidden,
      flows
    );
    const existed = Boolean(loaded ?? recovered);
    const opened = {
      hidden: [...hidden],
      path: DESIGN_BOARD_REF,
      absolutePath: file.abs,
      created: !existed,
      added: result.added,
      missing: result.missing,
      omitted: result.omitted
    };
    if (loaded && !result.changed) {
      return { ...opened, spec: loaded.spec, revision: loaded.revision, written: false };
    }
    try {
      const saved = await saveWhiteboardContent(saveRoot, file.abs, rel, result.spec, {
        mode: existed ? "updated" : "created",
        title: input.title,
        baseRevision: loaded?.revision ?? null
      });
      return { ...opened, spec: saved.spec, revision: saved.revision, written: true };
    } catch (error) {
      if (!(error instanceof WhiteboardRevisionConflict) || attempt >= SAVE_ATTEMPTS) throw error;
    }
  }
}
