import { existsSync, realpathSync } from "node:fs";
import { copyFile, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  generateCoworkCorpus,
  type CoworkCorpus
} from "../tools/document/fixtures/cowork-corpus.js";
import { OFFICE_RENDER_EXTENSIONS } from "../tools/document/office-render.js";
import { relativeWithin, renderDocumentPreview, resolveFileInRoots } from "./document-preview.js";

let corpus: CoworkCorpus;
beforeAll(async () => {
  corpus = await generateCoworkCorpus(await makeTempDir("mokun-doc-preview-corpus-"));
}, 60_000);

describe("resolveFileInRoots", () => {
  it("admits files below a root, resolving symlinks, and refuses hidden segments on request", async () => {
    const root = realpathSync(await makeTempDir("mokun-roots-in-"));
    const outside = realpathSync(await makeTempDir("mokun-roots-out-"));
    await mkdir(path.join(root, ".git"), { recursive: true });
    await writeFile(path.join(root, "page.html"), "x");
    await writeFile(path.join(root, ".env"), "KEY=1");
    await writeFile(path.join(root, ".git", "HEAD"), "ref");
    await writeFile(path.join(outside, "leak.txt"), "x");
    await symlink(path.join(outside, "leak.txt"), path.join(root, "link.txt"));

    expect(resolveFileInRoots(path.join(root, "page.html"), [root])).toEqual({
      ok: true,
      target: path.join(root, "page.html")
    });
    expect(resolveFileInRoots(path.join(root, ".env"), [root])).toMatchObject({ ok: true });
    for (const hidden of [".env", path.join(".git", "HEAD")]) {
      expect(
        resolveFileInRoots(path.join(root, hidden), [root], { denyHidden: true })
      ).toMatchObject({ ok: false });
    }
    expect(resolveFileInRoots(path.join(root, "link.txt"), [root])).toMatchObject({ ok: false });
    expect(resolveFileInRoots(path.join(root, "page.html"), [outside, ""])).toMatchObject({
      ok: false
    });
    // A root that lives in a hidden folder is not itself a hidden path.
    const dotRoot = path.join(root, ".site");
    await mkdir(dotRoot);
    await writeFile(path.join(dotRoot, "a.html"), "x");
    expect(
      resolveFileInRoots(path.join(dotRoot, "a.html"), [dotRoot], { denyHidden: true })
    ).toMatchObject({ ok: true });
    expect(relativeWithin(root, path.join(outside, "leak.txt"))).toBeNull();
  });

  it("opens exactly .mokun/mockups below a root, and no dot segment inside it", async () => {
    const root = realpathSync(await makeTempDir("mokun-roots-mockups-"));
    const files = {
      ok: path.join(root, ".mokun", "mockups", "a", "index.html"),
      dotInside: path.join(root, ".mokun", "mockups", "a", ".secret"),
      sibling: path.join(root, ".mokun", "design-handoff", "x.html"),
      bare: path.join(root, ".mokun", "mockups.html")
    };
    for (const file of Object.values(files)) {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, "x");
    }
    const open = (file: string) => resolveFileInRoots(file, [root], { denyHidden: true }).ok;
    expect(open(files.ok)).toBe(true);
    expect(open(files.dotInside)).toBe(false);
    expect(open(files.sibling)).toBe(false);
    expect(open(files.bare)).toBe(false);
    expect(resolveFileInRoots(files.sibling, [root]).ok).toBe(true);
  });
});

describe("renderDocumentPreview", () => {
  it("renders only files inside the workspace or the session's granted folders", async () => {
    const workspace = await makeTempDir("mokun-doc-preview-ws-");
    const outside = await makeTempDir("mokun-doc-preview-out-");
    const secret = path.join(outside, "Geheim.docx");
    await copyFile(corpus.files.docx, secret);
    expect(await renderDocumentPreview(workspace, secret, [])).toEqual({
      success: false,
      error: "This file is outside the chat's folders."
    });
    // A relative path cannot climb out either.
    expect(
      (await renderDocumentPreview(workspace, path.relative(workspace, secret), [])).error
    ).toBe("This file is outside the chat's folders.");
    expect((await renderDocumentPreview(workspace, "fehlt.docx", [])).error).toBe(
      "File not found: fehlt.docx"
    );
  });

  it("refuses files without a paged preview", async () => {
    const workspace = await makeTempDir("mokun-doc-preview-kind-");
    await mkdir(path.join(workspace, "data"), { recursive: true });
    await writeFile(path.join(workspace, "data", "a.csv"), "a,b\n1,2\n");
    expect(await renderDocumentPreview(workspace, "data/a.csv", [])).toEqual({
      success: false,
      error: ".csv has no paged preview."
    });
  });

  it("pages a PDF as it is, without an Office renderer", async () => {
    const workspace = await makeTempDir("mokun-doc-preview-pdf-");
    await copyFile(corpus.files.pdf, path.join(workspace, "Report.pdf"));
    const result = await renderDocumentPreview(workspace, "Report.pdf", []);
    expect(result).toMatchObject({ success: true, engine: "pdf", pages: expect.any(Number) });
    expect(result.pdfPath).toBe(realpathSync(path.join(workspace, "Report.pdf")));
  });

  it("keeps the Canvas's paged and table renderers on what the runtime renders", async () => {
    const contract = JSON.parse(
      await readFile(
        new URL("../../../../contracts/canvas-renderers.json", import.meta.url),
        "utf8"
      )
    ) as { extensions: { office: string[]; pdf: string[]; table: string[] } };
    // Office pages only what the renderer chain renders; spreadsheets read as tables.
    for (const ext of contract.extensions.office)
      expect(OFFICE_RENDER_EXTENSIONS.has(ext)).toBe(true);
    const covered = new Set([...contract.extensions.office, ...contract.extensions.table]);
    for (const ext of OFFICE_RENDER_EXTENSIONS) expect(covered.has(ext)).toBe(true);
    expect(contract.extensions.pdf).toEqual(["pdf"]);
  });

  it.skipIf(process.platform !== "darwin" || !existsSync("/usr/bin/qlmanage"))(
    "pages a deck in a granted folder",
    async () => {
      const workspace = await makeTempDir("mokun-doc-preview-ok-");
      const folder = await makeTempDir("mokun-doc-preview-folder-");
      const deck = path.join(folder, "Deck.pptx");
      await copyFile(corpus.files.pptx, deck);
      const result = await renderDocumentPreview(workspace, deck, [folder]);
      // Without Chromium the chain reports honestly instead of rendering.
      if (!result.success) expect(result.error).toMatch(/No renderer/);
      else
        expect(result).toMatchObject({
          success: true,
          engine: expect.any(String),
          pages: expect.any(Number)
        });
    },
    120_000
  );
});
