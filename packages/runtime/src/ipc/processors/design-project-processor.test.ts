import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { chatSessionRoot } from "../../workspace/chat-session-layout.js";
import { FIG_SAMPLE_STRUCTURE } from "../../design/fixtures/figma/build-fig.js";
import { buildSampleTemplate } from "../../design/fixtures/office/build-template.js";
import { setQuickLookForTest } from "../../tools/document/quicklook-render.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { localizeActionResult } from "../localized-state.js";
import { handleDesignProjectAction } from "./design-project-processor.js";

const context = (configDir: string) => ({
  deps: { configDir } as unknown as IpcServerDeps,
  broadcastSessionListUpdated: () => {}
});

describe("design-project-processor: design-system sources", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    setQuickLookForTest(null);
  });

  it("prepares a setup from a .fig file", async () => {
    const configDir = makeTempDirSync("mokun-design-processor-");
    const outcome = await handleDesignProjectAction(
      context(configDir),
      "prepareDesignSystemSetup",
      {
        name: "Acme",
        figFiles: [FIG_SAMPLE_STRUCTURE],
        githubUrls: "not a list"
      }
    );
    expect(outcome.handled).toBe(true);
    const result = (
      outcome as { result: { success: boolean; readOnlyPaths: string[]; brief: string } }
    ).result;
    expect(result.success).toBe(true);
    expect(result.readOnlyPaths).toHaveLength(1);
    expect(existsSync(result.readOnlyPaths[0]!)).toBe(true);
    expect(result.brief).toContain("Acme");
  });

  it("prepares a setup from a PowerPoint template", async () => {
    vi.stubEnv("MOKUN_LIBREOFFICE", "/nonexistent/soffice");
    setQuickLookForTest({ binary: "/nonexistent/qlmanage", timeoutMs: 1_000 });
    const configDir = makeTempDirSync("mokun-design-processor-");
    const template = path.join(makeTempDirSync("mokun-design-template-"), "deck.potx");
    writeFileSync(
      template,
      buildSampleTemplate({
        title: "Deck",
        masters: [{ placeholders: [], layouts: [{ name: "Title", placeholders: [] }] }]
      })
    );
    const outcome = await handleDesignProjectAction(
      context(configDir),
      "prepareDesignSystemSetup",
      { name: "Acme", officeFiles: [template, 7] }
    );
    const result = (outcome as { result: { success: boolean; readOnlyPaths: string[] } }).result;
    expect(result.success).toBe(true);
    expect(existsSync(path.join(result.readOnlyPaths[0]!, "template", "deck.potx"))).toBe(true);
  });

  it("refuses a plain-http or private source address without fetching", async () => {
    const configDir = makeTempDirSync("mokun-design-processor-");
    const outcome = await handleDesignProjectAction(context(configDir), "fetchDesignSource", {
      url: "http://example.com/acme/brand"
    });
    expect(outcome).toMatchObject({
      handled: true,
      result: { success: false, code: "url_invalid" }
    });
    const metadata = await handleDesignProjectAction(context(configDir), "fetchDesignSource", {
      url: "https://169.254.169.254/latest"
    });
    expect(metadata).toMatchObject({
      handled: true,
      result: { success: false, code: "url_refused" }
    });
    const missing = await handleDesignProjectAction(context(configDir), "fetchDesignSource", {});
    expect(missing).toMatchObject({
      handled: true,
      result: { success: false, code: "invalid_params" }
    });
  });
});

describe("design-project-processor: Continue in Code", () => {
  const handoffContext = (projectRoot: string) => ({
    deps: {
      resolveChatProjectRootById: () => projectRoot,
      getChatProject: () => ({ name: "Fitness" })
    } as unknown as IpcServerDeps,
    broadcastSessionListUpdated: () => {}
  });
  const designProject = (): string => {
    const root = makeTempDirSync("mokun-handoff-project-");
    const page = path.join(chatSessionRoot(root, "s"), "artifacts", "home", "index.html");
    mkdirSync(path.dirname(page), { recursive: true });
    writeFileSync(page, "<p>Home</p>");
    return root;
  };

  it("keeps .mokun/ out of git in the picked folder through info/exclude", async () => {
    const target = makeTempDirSync("mokun-handoff-repo-");
    execFileSync("git", ["init", "-q"], { cwd: target });
    const outcome = await handleDesignProjectAction(
      handoffContext(designProject()),
      "prepareDesignHandoff",
      { id: "p1", target }
    );
    expect((outcome as { result: { success: boolean } }).result.success).toBe(true);
    expect(readFileSync(path.join(target, ".git", "info", "exclude"), "utf8")).toContain(".mokun/");
    expect(existsSync(path.join(target, ".gitignore"))).toBe(false);
  });

  it("extends the exclude file once and leaves .gitignore alone", async () => {
    const target = makeTempDirSync("mokun-handoff-ignore-");
    execFileSync("git", ["init", "-q"], { cwd: target });
    writeFileSync(path.join(target, ".gitignore"), "node_modules/\n");
    const context = handoffContext(designProject());
    await handleDesignProjectAction(context, "prepareDesignHandoff", { id: "p1", target });
    await handleDesignProjectAction(context, "prepareDesignHandoff", { id: "p1", target });
    expect(readFileSync(path.join(target, ".gitignore"), "utf8")).toBe("node_modules/\n");
    const exclude = readFileSync(path.join(target, ".git", "info", "exclude"), "utf8");
    expect(exclude.match(/^\*\*\/\.mokun\/\*$/gm)).toHaveLength(1);
  });

  it("answers a code folder that cannot be written with a typed failure", async () => {
    const target = makeTempDirSync("mokun-handoff-readonly-");
    chmodSync(target, 0o555);
    try {
      const outcome = await handleDesignProjectAction(
        handoffContext(designProject()),
        "prepareDesignHandoff",
        { id: "p1", target }
      );
      expect(outcome).toMatchObject({
        handled: true,
        result: { success: false, code: "handoff_failed" }
      });
    } finally {
      chmodSync(target, 0o755);
    }
  });

  it("refuses a target that is not a folder", async () => {
    const outcome = await handleDesignProjectAction(
      handoffContext(designProject()),
      "prepareDesignHandoff",
      { id: "p1", target: "relative/dir" }
    );
    expect((outcome as { result: { success: boolean } }).result.success).toBe(false);
    expect(outcome).toMatchObject({ result: { code: "choose_code_folder" } });
  });

  it("names a design without pages and an unknown project by code", async () => {
    const target = makeTempDirSync("mokun-handoff-empty-");
    const empty = makeTempDirSync("mokun-handoff-empty-project-");
    const noPages = await handleDesignProjectAction(handoffContext(empty), "prepareDesignHandoff", {
      id: "p1",
      target
    });
    expect(noPages).toMatchObject({
      result: {
        success: false,
        code: "no_pages",
        error: "This design has no pages yet.",
        displayPhrases: { error: { key: "design.error.no_pages" } }
      }
    });
    const unknown = await handleDesignProjectAction(
      { deps: {} as IpcServerDeps, broadcastSessionListUpdated: () => {} },
      "prepareDesignHandoff",
      { id: "nope", target }
    );
    expect(unknown).toMatchObject({ result: { success: false, code: "project_not_found" } });
  });

  it("speaks the caller's language through the one action localizer", async () => {
    const empty = makeTempDirSync("mokun-handoff-empty-project-");
    const target = makeTempDirSync("mokun-handoff-empty-");
    const outcome = (await handleDesignProjectAction(
      handoffContext(empty),
      "prepareDesignHandoff",
      { id: "p1", target }
    )) as { result: unknown };
    const german = localizeActionResult("prepareDesignHandoff", outcome.result, "de");
    expect(german).toEqual({
      success: false,
      code: "no_pages",
      error: "Dieses Design hat noch keine Seiten."
    });
    expect(localizeActionResult("prepareDesignHandoff", outcome.result, "en")).toEqual({
      success: false,
      code: "no_pages",
      error: "This design has no pages yet."
    });
  });
});

describe("design-project-processor: typed failures", () => {
  const bare = { deps: {} as IpcServerDeps, broadcastSessionListUpdated: () => {} };

  it.each([
    ["importDesignSystem", { path: "/x" }, "unavailable"],
    ["removeDesignSystem", { id: "x" }, "unavailable"],
    ["renameDesignSystem", { id: "x", title: "Y" }, "unavailable"],
    ["addChatProjectBriefFile", { id: "x" }, "unavailable"],
    ["duplicateChatProject", { id: "x" }, "unavailable"],
    ["prepareDesignSystemSetup", { name: "x" }, "unavailable"],
    ["fetchDesignSource", { url: "https://github.com/a/b" }, "unavailable"],
    ["getDesignSystemPreview", { id: "x" }, "unknown_design_system"],
    ["getDesignCatalogPreview", { kind: "other", id: "x" }, "invalid_params"],
    ["getDesignProjectCover", {}, "invalid_params"]
  ])(
    "%s without a dependency or valid params returns code %s, never throws",
    async (method, params, code) => {
      const outcome = await handleDesignProjectAction(bare, method, params);
      expect(outcome).toMatchObject({ handled: true, result: { success: false, code } });
    }
  );

  it("answers a copy that throws with a typed failure", async () => {
    const outcome = await handleDesignProjectAction(
      {
        deps: {
          duplicateChatProject: () => {
            throw new Error("ENOSPC");
          }
        } as unknown as IpcServerDeps,
        broadcastSessionListUpdated: () => {}
      },
      "duplicateChatProject",
      { id: "p1" }
    );
    expect(outcome).toMatchObject({
      handled: true,
      result: { success: false, code: "duplicate_failed", error: "The design could not be copied." }
    });
  });

  it("passes a rename to its dependency and rejects a missing title", async () => {
    const renameDesignSystem = vi.fn((input: { id: string; title: string }) => ({
      success: true,
      system: { id: input.id, title: input.title }
    }));
    const wired = {
      deps: { renameDesignSystem } as unknown as IpcServerDeps,
      broadcastSessionListUpdated: () => {}
    };
    expect(
      await handleDesignProjectAction(wired, "renameDesignSystem", {
        id: " acme ",
        title: "Studio"
      })
    ).toMatchObject({
      handled: true,
      result: { success: true, system: { id: "acme", title: "Studio" } }
    });
    expect(renameDesignSystem).toHaveBeenCalledWith({ id: "acme", title: "Studio" });
    expect(
      await handleDesignProjectAction(wired, "renameDesignSystem", { id: "acme" })
    ).toMatchObject({
      result: { success: false, code: "invalid_params" }
    });
  });

  it("turns a refusal a dependency returns with a code into the localized failure", async () => {
    const outcome = await handleDesignProjectAction(
      {
        deps: {
          importDesignSystem: async () => ({
            success: false,
            error: "raw",
            code: "import_empty",
            args: { file: "DESIGN.md" }
          })
        } as unknown as IpcServerDeps,
        broadcastSessionListUpdated: () => {}
      },
      "importDesignSystem",
      { path: "/x" }
    );
    if (!outcome.handled) throw new Error("not handled");
    expect(localizeActionResult("importDesignSystem", outcome.result, "de")).toMatchObject({
      success: false,
      code: "import_empty",
      error: "DESIGN.md ist leer."
    });
  });

  it("keeps the empty fields clients read on a failed preview and cover", async () => {
    const preview = await handleDesignProjectAction(bare, "getDesignCatalogPreview", {});
    expect(preview).toMatchObject({ result: { success: false, jpeg: null } });
    const cover = await handleDesignProjectAction(bare, "getDesignProjectCover", {});
    expect(cover).toMatchObject({ result: { success: false, cover: null } });
  });

  it("answers a project without a root with an empty cover as before", async () => {
    const outcome = await handleDesignProjectAction(
      {
        deps: { resolveChatProjectRootById: () => null } as unknown as IpcServerDeps,
        broadcastSessionListUpdated: () => {}
      },
      "getDesignProjectCover",
      { id: "p1" }
    );
    expect(outcome).toEqual({ handled: true, result: { cover: null } });
  });
});
