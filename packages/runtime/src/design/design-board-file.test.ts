import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { listChatFiles, resolveChatFileAcrossRoots } from "../chat/chat-files.js";
import { listProjectArtifactPreviews } from "../chat/chat-artifact-previews.js";
import { chatSessionRoot } from "../chat/chat-session-layout.js";
import type { IpcServerDeps } from "../ipc/ipc-server-deps.js";
import { handleCanvasAction } from "../ipc/processors/canvas-processor.js";
import { handleChatFilesAction } from "../ipc/processors/chat-files-processor.js";
import type { IpcActionResult } from "../ipc/protocol.js";
import { readBoardHidden } from "../tools/definitions/handlers/artifact-manifest.js";
import { saveArtifactContent } from "../tools/definitions/handlers/artifact-save.js";
import { mergeWhiteboardSpec } from "../whiteboard/whiteboard-edit.js";
import type { WhiteboardElement } from "../whiteboard/whiteboard-spec-types.js";
import { DESIGN_BOARD_REF } from "./design-board-file.js";

const SESSION = "sess-a";

function resultOf(answer: IpcActionResult): Record<string, unknown> {
  if (!answer.handled) throw new Error("the action was not handled");
  return answer.result as Record<string, unknown>;
}

function writePage(root: string, ref: string, title: string): string {
  const file = path.join(chatSessionRoot(root, SESSION), ...ref.split("/"));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `<html><head><title>${title}</title></head><body>${title}</body></html>`);
  utimesSync(file, 1_000, 1_000);
  return file;
}

type Page = Extract<WhiteboardElement, { kind: "page" }>;
type Board = {
  success: boolean;
  path: string;
  spec: { elements?: WhiteboardElement[]; schemaVersion: number };
  revision: string;
  created: boolean;
  added: string[];
  missing: string[];
};

async function openBoard(root: string, notified: string[] = []): Promise<Board> {
  const deps = {
    resolveChatProjectRoots: () => [root],
    notifyWorkspaceFilesChanged: (paths: string[]) => notified.push(...paths)
  } as unknown as IpcServerDeps;
  const answer = await handleChatFilesAction({ deps }, "getDesignBoard", {
    sessionId: SESSION,
    title: "Shop"
  });
  return resultOf(answer) as unknown as Board;
}

const canvas = (root: string) => ({
  deps: { workspaceRoot: root, resolveChatProjectRoots: () => [root] } as unknown as IpcServerDeps
});

const pagesOf = (board: Pick<Board, "spec">): Page[] =>
  (board.spec.elements ?? []).filter((element): element is Page => element.kind === "page");

describe("getDesignBoard", () => {
  it("lays the project's pages out on first open and edits through the whiteboard IPC", async () => {
    const root = makeTempDirSync("mokun-design-board-");
    writePage(root, "artifacts/landing/a.html", "A");
    writePage(root, "artifacts/landing/b.html", "B");
    writePage(root, "artifacts/checkout/cart.html", "Cart");

    const notified: string[] = [];
    const first = await openBoard(root, notified);
    expect(first).toMatchObject({ success: true, path: DESIGN_BOARD_REF, created: true });
    expect(first.spec.schemaVersion).toBe(2);
    expect(
      pagesOf(first)
        .map((p) => p.page)
        .sort()
    ).toEqual([
      `${SESSION}/artifacts/checkout/cart.html`,
      `${SESSION}/artifacts/landing/a.html`,
      `${SESSION}/artifacts/landing/b.html`
    ]);
    expect(first.added).toHaveLength(3);
    expect(notified).toHaveLength(1);

    // The board is an ordinary whiteboard file for the whiteboard IPC, with the same session.
    const loaded = resultOf(
      await handleCanvasAction(canvas(root), "loadWhiteboard", {
        sessionId: SESSION,
        path: first.path
      })
    ) as { success: boolean; revision: string; spec: Board["spec"] };
    expect(loaded.success).toBe(true);
    expect(loaded.revision).toBe(first.revision);
    expect(pagesOf(loaded)).toHaveLength(3);

    // Nothing changed: a second open writes nothing and keeps the revision.
    notified.length = 0;
    const second = await openBoard(root, notified);
    expect(second).toMatchObject({ created: false, added: [], revision: first.revision });
    expect(notified).toEqual([]);

    // The board is hidden from the variant listing and the file catalog.
    const units = listProjectArtifactPreviews(root).units;
    expect(units.flatMap((unit) => unit.pages.map((p) => p.ref)).sort()).toEqual([
      "artifacts/checkout/cart.html",
      "artifacts/landing/a.html",
      "artifacts/landing/b.html"
    ]);
    expect(listChatFiles(root, SESSION).entries.some((e) => e.path.includes("design-board"))).toBe(
      false
    );
  });

  it("keeps the user's arrangement, places a new page, and marks a removed one", async () => {
    const root = makeTempDirSync("mokun-design-board-");
    writePage(root, "artifacts/landing/a.html", "A");
    const gone = writePage(root, "artifacts/landing/b.html", "B");
    const first = await openBoard(root);

    // The user drags page A far away and saves through the whiteboard IPC.
    const arranged = structuredClone(first.spec) as Board["spec"];
    const a = pagesOf({ spec: arranged }).find((p) => p.page.endsWith("/a.html"))!;
    a.box = { ...a.box, x: 1500, y: 900 };
    const saved = resultOf(
      await handleCanvasAction(canvas(root), "saveWhiteboard", {
        sessionId: SESSION,
        path: first.path,
        spec: arranged,
        baseRevision: first.revision
      })
    ) as { success: boolean; revision: string };
    expect(saved.success).toBe(true);

    await rm(gone);
    writePage(root, "artifacts/landing/c.html", "C");
    const next = await openBoard(root);
    const byPage = new Map(pagesOf(next).map((p) => [p.page.split("/").pop(), p]));
    expect(byPage.get("a.html")!.box).toMatchObject({ x: 1500, y: 900 });
    expect(next.added).toEqual([`${SESSION}/artifacts/landing/c.html`]);
    expect(byPage.get("c.html")!.box.x).toBeGreaterThan(0);
    expect(next.missing).toEqual([byPage.get("b.html")!.id]);
    expect(byPage.get("b.html")!.missing).toBe(true);
    expect(next.revision).not.toBe(saved.revision);

    // The model's edit ops and a full-spec merge both keep the marker element.
    const merged = mergeWhiteboardSpec(next.spec as never, { title: "Shop" });
    expect(pagesOf({ spec: merged.spec })).toHaveLength(3);
  });

  it("keeps a hidden page off the board across saves, and shows it again on request", async () => {
    const root = makeTempDirSync("mokun-design-board-");
    const kept = writePage(root, "artifacts/landing/a.html", "A");
    writePage(root, "artifacts/landing/b.html", "B");
    const deps = {
      resolveChatProjectRoots: () => [root],
      notifyWorkspaceFilesChanged: () => undefined
    } as unknown as IpcServerDeps;
    const call = async (method: string, args: Record<string, unknown>) =>
      resultOf(await handleChatFilesAction({ deps }, method, { sessionId: SESSION, ...args }));
    const first = await openBoard(root);
    expect(pagesOf(first)).toHaveLength(2);

    const hid = await call("setDesignPageBoardHidden", {
      path: "artifacts/landing/a.html",
      hidden: true
    });
    expect(hid).toEqual({ success: true, page: `${SESSION}/artifacts/landing/a.html` });
    const board = (await openBoard(root)) as Board & { hidden: string[] };
    expect(pagesOf(board).map((p) => p.page)).toEqual([`${SESSION}/artifacts/landing/b.html`]);
    expect(board.hidden).toEqual([`${SESSION}/artifacts/landing/a.html`]);
    expect(board.missing).toEqual([]);

    // The page itself is still listed (hiding is a board matter), and a later write keeps the marker.
    const listed = listProjectArtifactPreviews(root).units.flatMap((unit) => unit.pages);
    expect(listed.map((p) => p.ref)).toContain("artifacts/landing/a.html");
    await saveArtifactContent(
      chatSessionRoot(root, SESSION),
      kept,
      "artifacts/landing/a.html",
      "<html><head><title>A2</title></head><body>A2</body></html>",
      { mode: "updated" }
    );
    expect(readBoardHidden(kept)).toBe(true);
    expect(pagesOf(await openBoard(root))).toHaveLength(1);

    const shown = await call("showHiddenDesignPages", {});
    expect(shown).toEqual({ success: true, pages: [`${SESSION}/artifacts/landing/a.html`] });
    const again = (await openBoard(root)) as Board & { hidden: string[] };
    expect(pagesOf(again)).toHaveLength(2);
    expect(again.hidden).toEqual([]);

    expect(
      await call("setDesignPageBoardHidden", { path: "artifacts/landing/a.html" })
    ).toMatchObject({ success: false });
    expect(
      await call("setDesignPageBoardHidden", { path: "artifacts/landing/none.html", hidden: true })
    ).toMatchObject({ success: false, code: "page_not_found" });
  });

  it("refuses a session it has no project for", async () => {
    const deps = { resolveChatProjectRoots: () => [] } as unknown as IpcServerDeps;
    const answer = await handleChatFilesAction({ deps }, "getDesignBoard", { sessionId: SESSION });
    expect(resultOf(answer)).toMatchObject({ success: false });
  });
});

describe("an unreadable board", () => {
  it("is read back from the page itself, never replaced by a fresh layout", async () => {
    const root = makeTempDirSync("mokun-design-board-");
    writePage(root, "artifacts/landing/a.html", "A");
    const first = await openBoard(root);
    const arranged = structuredClone(first.spec) as Board["spec"];
    arranged.elements!.push({
      id: "mine",
      kind: "sticky",
      box: { x: 900, y: 900, width: 200, height: 200 },
      content: "keep me",
      color: "#fef3bd",
      fontSize: 16
    });
    await handleCanvasAction(canvas(root), "saveWhiteboard", {
      sessionId: SESSION,
      path: first.path,
      spec: arranged,
      baseRevision: first.revision
    });
    const file = resolveChatFileAcrossRoots([root], SESSION, DESIGN_BOARD_REF).abs;
    const sidecar = path.join(path.dirname(file), ".mokun", "specs", "board.html.whiteboard.json");
    writeFileSync(sidecar, "{ not json");

    const reopened = await openBoard(root);
    expect(reopened.created).toBe(false);
    expect(reopened.spec.elements!.map((element) => element.id)).toContain("mine");

    writeFileSync(sidecar, "{ not json");
    writeFileSync(file, "<html>cut off");
    await expect(openBoard(root)).rejects.toThrow("left untouched");
    expect(readFileSync(file, "utf8")).toBe("<html>cut off");
  });
});
