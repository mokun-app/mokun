import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { CheckpointManager } from "../checkpoints/checkpoint-manager.js";
import { chatSessionRoot } from "../workspace/chat-session-layout.js";
import type { IpcServerDeps } from "../ipc/ipc-server-deps.js";
import { handleDesignRequestAction } from "../ipc/processors/design-request-processor.js";
import { designStringRows, designStrings, resolveDesignLocale } from "./design-locale-strings.js";
import {
  DESIGN_ACTION_KINDS,
  designActionMessage,
  designActionReferenceMarkdown,
  isDesignActionKind,
  parseRestyleChanges,
  renderPageForReview
} from "./design-requests.js";
import { importDesignSystemToLibrary, listDesignSystemLibrary } from "./design-system-library.js";

// No Chromium in unit tests: the render an improve attaches is a fixed image.
vi.mock("../tools/browser-verify/render-export.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../tools/browser-verify/render-export.js")>()),
  rasterizeHtml: vi.fn(async () => Buffer.from("png"))
}));

function deps(projectRoot: string, messages: Array<{ role: string; text: string }> = []) {
  const sent: unknown[] = [];
  const admitted: unknown[] = [];
  const references: Array<{ label: string; markdown: string; reference: unknown }> = [];
  const value = {
    store: {
      getState: () => ({ sessionId: "sess-1", generating: false, activeModel: "m", messages }),
      subscribe: () => () => undefined
    },
    resolveChatProjectRoots: () => [projectRoot],
    getAvailableModels: () => [],
    attachments: {
      admit: vi.fn(async (input: unknown) => {
        admitted.push(input);
        return { id: "att-1" };
      }),
      admitReference: vi.fn(
        async (input: { label: string; markdown: string; reference: unknown }) => {
          references.push(input);
          return { id: `ref-${references.length}` };
        }
      ),
      markSent: vi.fn(),
      resolve: vi.fn(async () => ({ images: [], documents: [], missing: [] })),
      releaseRun: vi.fn(async () => undefined),
      describe: () => []
    },
    agentController: {
      recordDesignMoment: vi.fn(),
      sendComposer: vi.fn(async (text: string, options: unknown) => {
        sent.push({ text, options });
      })
    }
  } as unknown as IpcServerDeps;
  return { value, sent, admitted, references };
}

function writePage(root: string, ref: string, html: string, session = "sess-1"): string {
  const page = path.join(chatSessionRoot(root, session), ...ref.split("/"));
  mkdirSync(path.dirname(page), { recursive: true });
  writeFileSync(page, html);
  return page;
}

describe("design requests", () => {
  it("words each request as a plain sentence; the exact page rides in the reference", () => {
    for (const kind of DESIGN_ACTION_KINDS) {
      const text = designActionMessage(kind);
      expect(text, kind).not.toMatch(/artifacts\/|\.html|rubric|skill/);
      expect(text, kind).toMatch(/^\p{Lu}/u);
    }
    const page = { ref: "artifacts/a/a.html", absolutePath: "/p/chats/s/artifacts/a/a.html" };
    expect(designActionReferenceMarkdown("blend", page)).toContain("`artifacts/a/`");
    expect(designActionReferenceMarkdown("blend", page)).toContain("`artifacts/a/a.html`");
    expect(DESIGN_ACTION_KINDS).toEqual(["improve", "blend", "restyle", "variant"]);
    for (const retired of ["critique", "review", "directions", "markup", "derive", "delete"]) {
      expect(isDesignActionKind(retired), retired).toBe(false);
    }
  });

  it("points a review at the page's design skill whether the chat opened it or the project has it active", () => {
    const page = { ref: "artifacts/a/a.html", absolutePath: "/p/chats/s/artifacts/a/a.html" };
    const text = designActionReferenceMarkdown("improve", page);
    expect(text).toContain("references/critique.md");
    expect(text).toContain("`read_skill_file`");
    expect(text).toContain("`get_artifact_craft`");
    expect(text).not.toContain("active design skill");
    expect(designActionReferenceMarkdown("blend", page)).not.toContain("critique.md");
  });

  it("names the changed parts of a restyle in the reference, within the notice's bound", async () => {
    const page = { ref: "artifacts/a/a.html", absolutePath: "/p/chats/s/artifacts/a/a.html" };
    const text = designActionReferenceMarkdown("restyle", page, undefined, {
      changed: parseRestyleChanges({
        components: ["Hero", 7, "  "],
        tokens: Array.from({ length: 30 }, (_, index) => `t${index}`)
      })
    });
    expect(text).toContain("`Hero`");
    expect(text).toContain("`t11`");
    expect(text).not.toContain("`t12`");
    expect(text).toContain("edit each page in place");
    expect(parseRestyleChanges({ components: [], tokens: [] })).toBeNull();

    const root = makeTempDirSync("mokun-design-restyle-");
    writePage(root, "artifacts/a/a.html", "<title>Landing</title><p>A</p>");
    const { value, sent, references } = deps(root);
    const result = await handleDesignRequestAction({ deps: value }, "requestDesignAction", {
      kind: "restyle",
      ref: "artifacts/a/a.html",
      changed: { components: ["Hero"], tokens: ["accent"] }
    });
    expect(result).toMatchObject({ result: { success: true, screenshot: false } });
    expect(sent).toHaveLength(1);
    expect((sent[0] as { text: string }).text).toBe(designActionMessage("restyle"));
    expect(references[0]?.markdown).toContain("`accent`");
  });

  it("renders a page for review from its folder, and answers null when it cannot", async () => {
    const dir = makeTempDirSync("mokun-review-");
    const page = path.join(dir, "a.html");
    writeFileSync(page, "<p>A</p>");
    const raster = vi.fn(async () => Buffer.from("png"));
    expect(await renderPageForReview(page, raster)).toEqual(Buffer.from("png"));
    expect(raster).toHaveBeenCalledWith(
      "<p>A</p>",
      expect.objectContaining({ baseDir: dir, fullPage: true })
    );
    expect(await renderPageForReview(path.join(dir, "missing.html"), raster)).toBeNull();
  });

  it("stops waiting for a render once the caller aborts", async () => {
    const dir = makeTempDirSync("mokun-review-abort-");
    const page = path.join(dir, "a.html");
    writeFileSync(page, "<p>A</p>");
    const raster = vi.fn(() => new Promise<Buffer | null>(() => {}));
    const gone = new AbortController();
    gone.abort();
    expect(await renderPageForReview(page, raster, gone.signal)).toBeNull();
    expect(raster).not.toHaveBeenCalled();

    const later = new AbortController();
    const pending = renderPageForReview(page, raster, later.signal);
    await vi.waitFor(() => expect(raster).toHaveBeenCalledOnce());
    later.abort();
    expect(await pending).toBeNull();
  });

  it("words every request in every language it carries", () => {
    const rows = designStringRows();
    for (const [lang, row] of Object.entries(rows)) {
      const cells = row.split("|");
      expect(cells, lang).toHaveLength(8);
      expect(
        cells.every((cell) => cell.trim().length > 0),
        lang
      ).toBe(true);
    }
    // English stays the wording the model has always read.
    expect(designActionMessage("improve")).toBe(
      "Improve this design: find what holds it back most and fix it."
    );
    expect(designStrings("zh-TW").specimenButton).toBe("開始使用");
    expect(designStrings("xx").improve).toBe(designStrings().improve);
  });

  it("picks the client's locale, else the chat's language, else English", () => {
    expect(resolveDesignLocale("fr-CA", "Bitte mach die Überschrift größer")).toBe("fr");
    expect(
      resolveDesignLocale("sw-KE", "Bitte mach die Überschrift größer und die Farben ruhiger")
    ).toBe("de");
    expect(resolveDesignLocale(undefined, "このページの見出しをもっと大きくしてください")).toBe(
      "ja"
    );
    expect(resolveDesignLocale(undefined, "ok")).toBe("en");
    expect(resolveDesignLocale(42)).toBe("en");
  });

  it("sends the request in the client's locale, falling back to the chat's language", async () => {
    const root = makeTempDirSync("mokun-design-request-");
    writePage(root, "artifacts/a/a.html", "<title>Landing</title><p>A</p>");
    const { value, sent } = deps(root, [
      {
        role: "user",
        text: "Erstelle eine ruhige Landingpage für unser Café mit den Öffnungszeiten"
      },
      { role: "assistant", text: "Here is the page." }
    ]);
    await handleDesignRequestAction({ deps: value }, "requestDesignAction", {
      kind: "improve",
      ref: "artifacts/a/a.html"
    });
    await handleDesignRequestAction({ deps: value }, "requestDesignAction", {
      kind: "improve",
      ref: "artifacts/a/a.html",
      locale: "es-ES"
    });
    expect(sent).toEqual([
      { text: designStrings("de").improve, options: expect.anything() },
      { text: designStrings("es").improve, options: expect.anything() }
    ]);
  });

  it("refuses unknown kinds and pages outside the chat", async () => {
    const root = makeTempDirSync("mokun-design-request-");
    const { value } = deps(root);
    const bad = await handleDesignRequestAction({ deps: value }, "requestDesignAction", {
      kind: "delete",
      ref: "artifacts/a/a.html"
    });
    expect(bad).toMatchObject({ handled: true, result: { success: false } });
    for (const retired of ["critique", "review", "directions", "markup", "derive"]) {
      const refused = await handleDesignRequestAction({ deps: value }, "requestDesignAction", {
        kind: retired,
        ref: "artifacts/a/a.html"
      });
      expect(refused, retired).toMatchObject({ handled: true, result: { success: false } });
    }
    const outside = await handleDesignRequestAction({ deps: value }, "requestDesignAction", {
      kind: "improve",
      ref: "../../etc/passwd.html"
    });
    expect(outside).toMatchObject({ handled: true, result: { success: false } });
    expect(await handleDesignRequestAction({ deps: value }, "sendMessage", {})).toEqual({
      handled: false
    });
  });

  it("sends an improve into the page's chat with the page as a reference chip and its render", async () => {
    const root = makeTempDirSync("mokun-design-request-");
    const page = writePage(root, "artifacts/a/a.html", "<title>Landing</title><p>A</p>");
    const { value, sent, admitted, references } = deps(root);
    const result = await handleDesignRequestAction({ deps: value }, "requestDesignAction", {
      kind: "improve",
      ref: "artifacts/a/a.html"
    });
    expect(result).toMatchObject({ handled: true, result: { success: true, screenshot: true } });
    expect(sent).toEqual([{ text: designActionMessage("improve"), options: expect.anything() }]);
    expect(value.attachments!.resolve).toHaveBeenCalledWith(["ref-1", "att-1"]);
    expect(admitted).toEqual([expect.objectContaining({ filename: "a-render.png" })]);
    expect(references).toHaveLength(1);
    expect(references[0]).toMatchObject({
      label: "Landing",
      reference: { kind: "browser_element", tag: "html", selector: "html", name: "Landing" }
    });
    expect(references[0]!.markdown).toContain("`artifacts/a/a.html`");
    expect(references[0]!.markdown).toContain(page);
  });

  it("carries what the preview shows on the page line of the request's reference", async () => {
    const root = makeTempDirSync("mokun-design-request-");
    writePage(root, "artifacts/a/a.html", "<title>Deck</title><p>A</p>");
    const { value, references } = deps(root);
    for (const view of [
      { slide: { index: 3, total: 9, title: "Pricing" }, device: { name: "iPhone 15" } },
      undefined
    ]) {
      await handleDesignRequestAction({ deps: value }, "requestDesignAction", {
        kind: "improve",
        ref: "artifacts/a/a.html",
        ...(view ? { view } : {})
      });
    }
    expect(references[0]!.markdown).toMatch(/^- Page: .*\) — slide 4 of 9 “Pricing” — iPhone 15$/m);
    expect(references[1]!.markdown).toMatch(/^- Page: [^\n]*\)$/m);
    expect(
      designActionReferenceMarkdown(
        "improve",
        { ref: "artifacts/a/a.html", absolutePath: "/p/a.html" },
        undefined,
        { view: { version: "run-3" } }
      )
    ).toContain(" — version of run run-3");
  });

  it("blends two pages, the second from another chat of the project", async () => {
    const root = makeTempDirSync("mokun-design-request-");
    writePage(root, "artifacts/a/a.html", "<p>A</p>");
    const second = writePage(root, "artifacts/b/b.html", "<title>Bold</title>", "sess-2");
    const { value, sent, references } = deps(root);
    const missing = await handleDesignRequestAction({ deps: value }, "requestDesignAction", {
      kind: "blend",
      ref: "artifacts/a/a.html"
    });
    expect(missing).toMatchObject({ result: { success: false } });
    const same = await handleDesignRequestAction({ deps: value }, "requestDesignAction", {
      kind: "blend",
      ref: "artifacts/a/a.html",
      otherRef: "artifacts/a/a.html"
    });
    expect(same).toMatchObject({ result: { success: false } });
    const result = await handleDesignRequestAction({ deps: value }, "requestDesignAction", {
      kind: "blend",
      ref: "artifacts/a/a.html",
      otherRef: "artifacts/b/b.html",
      otherSessionId: "sess-2"
    });
    expect(result).toMatchObject({ result: { success: true } });
    expect(sent).toEqual([{ text: designActionMessage("blend"), options: expect.anything() }]);
    expect(value.attachments!.resolve).toHaveBeenCalledWith(["ref-1", "ref-2"]);
    expect(references.map((entry) => entry.label)).toEqual(["a.html", "Bold"]);
    expect(references[0]!.markdown).toContain(second);
  });
});

describe("editDesignPage", () => {
  it("writes an edit into the page through the checkpointed user write; a preview writes nothing", async () => {
    const root = makeTempDirSync("mokun-design-edit-");
    const page = path.join(chatSessionRoot(root, "sess-1"), "artifacts", "a", "a.html");
    mkdirSync(path.dirname(page), { recursive: true });
    writeFileSync(page, "<html><head></head><body><h1>Hello</h1></body></html>");
    const recorded: string[] = [];
    const { value } = deps(root);
    Object.assign(value, {
      checkpointManager: {
        userChange: () => ({
          record: (file: string) => void recorded.push(file),
          settle: () => {}
        })
      },
      notifyWorkspaceFilesChanged: vi.fn()
    });
    const edit = { kind: "style", selector: "h1", props: { color: "#112233" } };
    const preview = await handleDesignRequestAction({ deps: value }, "editDesignPage", {
      ref: "artifacts/a/a.html",
      edit,
      preview: true
    });
    const css = (preview as { result: { success: boolean; css: string } }).result;
    expect(css.success).toBe(true);
    expect(css.css).toContain("h1 { color: #112233 !important; }");
    expect(readFileSync(page, "utf8")).not.toContain("mokun-design-edits");

    const saved = await handleDesignRequestAction({ deps: value }, "editDesignPage", {
      ref: "artifacts/a/a.html",
      edit
    });
    expect(saved).toMatchObject({ result: { success: true } });
    expect(recorded).toEqual([page]);
    expect(readFileSync(page, "utf8")).toContain('<style id="mokun-design-edits">');

    const text = await handleDesignRequestAction({ deps: value }, "editDesignPage", {
      ref: "artifacts/a/a.html",
      edit: { kind: "text", from: "Hello", to: "Hi" }
    });
    expect(text).toMatchObject({ result: { success: true } });
    expect(readFileSync(page, "utf8")).toContain("<h1>Hi</h1>");
    expect(
      await handleDesignRequestAction({ deps: value }, "editDesignPage", {
        ref: "artifacts/a/a.html",
        edit: { kind: "style", selector: "h1", props: { position: "fixed" } }
      })
    ).toMatchObject({ result: { success: false } });
  });
});

describe("editDesignPage preview stylesheet", () => {
  it("answers the full preview stylesheet and writes nothing", async () => {
    const root = makeTempDirSync("mokun-design-edit-css-");
    const page = path.join(chatSessionRoot(root, "sess-1"), "artifacts", "a", "a.html");
    mkdirSync(path.dirname(page), { recursive: true });
    const html =
      '<html><head><style id="mokun-design-edits">\np { color: #000000 !important; }\n</style></head><body><h1>Hi</h1><p>x</p></body></html>';
    writeFileSync(page, html);
    const { value } = deps(root);
    const preview = await handleDesignRequestAction({ deps: value }, "editDesignPage", {
      ref: "artifacts/a/a.html",
      edit: { kind: "style", selector: "h1", props: { "font-size": "40px" } },
      preview: true
    });
    const result = (preview as { result: { success: boolean; css: string } }).result;
    expect(result.success).toBe(true);
    // Every saved edit plus this one: the native view replaces its preview style with it.
    expect(result.css).toContain("p { color: #000000 !important; }");
    expect(result.css).toContain("h1 { font-size: 40px !important; }");
    expect(readFileSync(page, "utf8")).toBe(html);
  });
});

describe("design page versions", () => {
  it("lists the states before each run that changed a page and restores one as a new change", async () => {
    const root = makeTempDirSync("mokun-design-versions-");
    const chatRoot = chatSessionRoot(root, "sess-1");
    const page = path.join(chatRoot, "artifacts", "a", "a.html");
    mkdirSync(path.dirname(page), { recursive: true });
    writeFileSync(page, "<p>v1</p>");
    const manager = new CheckpointManager(chatRoot, "sess-1");
    manager.beginRun("make it bolder");
    manager.recordBeforeWrite(page);
    writeFileSync(page, "<p>v2</p>");
    manager.beginRun("make it calmer");
    manager.recordBeforeWrite(page);
    writeFileSync(page, "<p>v3</p>");
    const { value } = deps(root);
    Object.assign(value, { checkpointManager: manager, notifyWorkspaceFilesChanged: vi.fn() });

    const listed = await handleDesignRequestAction({ deps: value }, "listDesignPageVersions", {
      ref: "artifacts/a/a.html"
    });
    const versions = (listed as { result: { versions: Array<Record<string, unknown>> } }).result
      .versions;
    expect(versions.map((v) => v.label)).toEqual(["make it calmer", "make it bolder"]);
    expect(versions.every((v) => typeof v.snapshotPath === "string")).toBe(true);
    expect(readFileSync(String(versions[1]!.snapshotPath), "utf8")).toBe("<p>v1</p>");

    const restored = await handleDesignRequestAction({ deps: value }, "restoreDesignPageVersion", {
      ref: "artifacts/a/a.html",
      runId: versions[1]!.runId
    });
    expect(restored).toMatchObject({ result: { success: true } });
    expect(readFileSync(page, "utf8")).toBe("<p>v1</p>");
    // The restore is a change of its own: the state before it is kept too.
    expect(manager.fileVersions(page)[0]?.snapshotPath).toBeDefined();
    expect(readFileSync(manager.fileVersions(page)[0]!.snapshotPath!, "utf8")).toBe("<p>v3</p>");
  });
});

describe("addDesignSystemToLibrary", () => {
  it("imports the page's folder — DESIGN.md plus specimen — and never the whole artifacts/", async () => {
    const root = makeTempDirSync("mokun-design-system-out-");
    const library = makeTempDirSync("mokun-design-system-lib-");
    const folder = path.join(chatSessionRoot(root, "sess-1"), "artifacts", "acme");
    mkdirSync(path.join(folder, ".mokun"), { recursive: true });
    writeFileSync(
      path.join(folder, "DESIGN.md"),
      "# Acme\n\nCalm product UI.\n\n## 2. Color\n\n| Role | Value |\n| --- | --- |\n| Accent | #D9480F |\n"
    );
    writeFileSync(path.join(folder, "index.html"), "<p>specimen</p>");
    writeFileSync(path.join(folder, ".mokun", "thumb.jpg"), "x");
    writeFileSync(path.join(folder, "..", "loose.html"), "<p>loose</p>");
    const { value } = deps(root);
    Object.assign(value, {
      importDesignSystem: async (input: { path: string }) => {
        const result = await importDesignSystemToLibrary(input.path, library);
        return result.ok
          ? { success: true, system: result.system }
          : { success: false, error: result.error };
      }
    });

    const added = await handleDesignRequestAction({ deps: value }, "addDesignSystemToLibrary", {
      ref: "artifacts/acme/index.html"
    });
    expect(added).toMatchObject({ result: { success: true, title: "Acme" } });
    const [system] = listDesignSystemLibrary(library);
    expect(system).toMatchObject({ title: "Acme", swatches: ["#D9480F"] });

    const loose = await handleDesignRequestAction({ deps: value }, "addDesignSystemToLibrary", {
      ref: "artifacts/loose.html"
    });
    expect(loose).toMatchObject({ result: { success: false } });
    expect(listDesignSystemLibrary(library)).toHaveLength(1);
  });

  it("asks for a second version that differs in the named thing and ends in the user's words", async () => {
    const root = makeTempDirSync("mokun-design-variant-");
    writePage(root, "artifacts/a/a.html", "<title>Landing</title><p>A</p>");
    const { value, sent } = deps(root);
    const result = await handleDesignRequestAction({ deps: value }, "requestDesignAction", {
      kind: "variant",
      ref: "artifacts/a/a.html",
      differ: "colors",
      message: "  warmer, please ",
      locale: "de"
    });
    expect(result).toMatchObject({ handled: true, result: { success: true, screenshot: false } });
    expect((sent[0] as { text: string }).text).toBe(
      `${designStrings("de").variantColors}\n\nwarmer, please`
    );
    const page = { ref: "artifacts/a/a.html", absolutePath: "/p/chats/s/artifacts/a/a.html" };
    const markdown = designActionReferenceMarkdown("variant", page, undefined, { differ: "type" });
    expect(markdown).toContain("new page in `artifacts/a/`");
    expect(markdown).toContain("typography");
    expect(markdown).toContain("Leave this page unchanged.");
  });

  it("refuses a second version without a known axis", async () => {
    const root = makeTempDirSync("mokun-design-variant-");
    writePage(root, "artifacts/a/a.html", "<p>A</p>");
    const { value, sent } = deps(root);
    for (const differ of [undefined, "size", "toString"]) {
      const refused = await handleDesignRequestAction({ deps: value }, "requestDesignAction", {
        kind: "variant",
        ref: "artifacts/a/a.html",
        differ
      });
      expect(refused).toMatchObject({ result: { success: false, code: "invalid_params" } });
    }
    expect(sent).toEqual([]);
  });
});
