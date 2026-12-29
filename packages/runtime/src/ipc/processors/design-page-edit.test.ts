import { mkdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { chatProjectLibraryRoot, chatSessionRoot } from "../../workspace/chat-session-layout.js";
import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleDesignRequestAction } from "./design-request-processor.js";

const PAGE = `<!doctype html><html><head><title>Home</title></head><body><main><p>Intro</p><p>Intro</p></main></body></html>`;

function setup(options: { generating?: boolean } = {}) {
  const project = makeTempDirSync("mokun-design-edit-");
  const sessionRoot = chatSessionRoot(project, "sess-1");
  const page = path.join(sessionRoot, "artifacts", "home", "index.html");
  const libraryPage = path.join(chatProjectLibraryRoot(project), "home", "index.html");
  for (const file of [page, libraryPage]) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, PAGE);
  }
  const manager = new CheckpointManager(sessionRoot, "sess-1");
  const state = { sessionId: "sess-1", generating: options.generating === true };
  const moments: Array<Record<string, unknown>> = [];
  const deps = {
    store: { getState: () => state },
    agentController: {
      recordDesignMoment: (moment: Record<string, unknown>) => moments.push(moment)
    },
    resolveChatProjectRoots: () => [project],
    checkpointManager: manager,
    notifyWorkspaceFilesChanged: vi.fn()
  } as unknown as IpcServerDeps;
  const call = async (method: string, params: unknown) => {
    const outcome = await handleDesignRequestAction({ deps }, method, params);
    return outcome.handled ? (outcome.result as Record<string, unknown>) : {};
  };
  return { project, page, libraryPage, manager, state, moments, deps, call };
}

describe("editDesignPage moments", () => {
  it("times a save as an edit_saved moment of its kind, and a preview not at all", async () => {
    const { moments, call } = setup();
    const edit = {
      kind: "style",
      selector: "body > main > p:nth-of-type(2)",
      props: { color: "#c00" }
    };
    await call("editDesignPage", { ref: "artifacts/home/index.html", edit, preview: true });
    expect(moments).toEqual([]);
    await call("editDesignPage", { ref: "artifacts/home/index.html", edit });
    expect(moments).toMatchObject([{ moment: "edit_saved", variant: "style", outcome: "ok" }]);
    await call("editDesignPage", { ref: "artifacts/home/index.html", edit: { kind: "bogus" } });
    expect(moments).toHaveLength(1);
  });

  it("records a refused save as failed", async () => {
    const { moments, call } = setup();
    await call("editDesignPage", {
      ref: "artifacts/home/index.html",
      edit: { kind: "style", selector: "#missing", props: { color: "#c00" } }
    });
    expect(moments).toMatchObject([{ moment: "edit_saved", variant: "style", outcome: "failed" }]);
  });
});

describe("editDesignPage notes", () => {
  const DECK_PAGE = `<!doctype html><html><body><div data-deck><section data-slide><h1>One</h1></section></div></body></html>`;

  it("writes a slide's notes as one step, refuses a missing slide and a preview", async () => {
    const { page, call } = setup();
    writeFileSync(page, DECK_PAGE);
    const ref = "artifacts/home/index.html";
    const written = await call("editDesignPage", {
      ref,
      edit: { kind: "notes", slide: 0, notes: "Say <hi>\nBye" }
    });
    expect(written).toMatchObject({ success: true });
    expect(readFileSync(page, "utf8")).toContain(
      "<aside data-notes><p>Say &lt;hi&gt;</p><p>Bye</p></aside>"
    );
    expect(
      await call("editDesignPage", { ref, edit: { kind: "notes", slide: 4, notes: "x" } })
    ).toMatchObject({ success: false, code: "deck_slide_not_found" });
    expect(
      await call("editDesignPage", {
        ref,
        edit: { kind: "notes", slide: 0, notes: "x" },
        preview: true
      })
    ).toMatchObject({ success: false, code: "invalid_params" });
    expect(
      await call("editDesignPage", { ref, edit: { kind: "notes", slide: "0", notes: "x" } })
    ).toMatchObject({ code: "invalid_params" });
  });

  it("answers stale before touching the page", async () => {
    const { page, call } = setup();
    writeFileSync(page, DECK_PAGE);
    const stale = await call("editDesignPage", {
      ref: "artifacts/home/index.html",
      edit: { kind: "notes", slide: 0, notes: "x" },
      expectedModifiedAtMs: 1
    });
    expect(stale).toMatchObject({ success: false, code: "stale" });
    expect(readFileSync(page, "utf8")).toBe(DECK_PAGE);
  });
});

describe("editDesignPage", () => {
  it("styles an element by the selector the picker emits and answers the new baseline", async () => {
    const { page, call } = setup();
    const result = await call("editDesignPage", {
      ref: "artifacts/home/index.html",
      edit: {
        kind: "style",
        selector: "body > main > p:nth-of-type(2)",
        props: { color: "#c00" }
      }
    });
    expect(result).toMatchObject({
      success: true,
      modifiedAtMs: statSync(page).mtimeMs,
      css: expect.stringContaining("color: #c00")
    });
    expect(readFileSync(page, "utf8")).toContain(
      "body > main > p:nth-of-type(2) { color: #c00 !important; }"
    );
  });

  it("edits the picked paragraph's text, not its twin, and shares one version across a series", async () => {
    const { page, call, manager } = setup();
    for (const [from, to] of [
      ["Intro", "Hello"],
      ["Hello", "Hello again"]
    ]) {
      const result = await call("editDesignPage", {
        ref: "artifacts/home/index.html",
        edit: { kind: "text", from, to, selector: "body > main > p:nth-of-type(2)" }
      });
      expect(result).toMatchObject({ success: true });
    }
    expect(readFileSync(page, "utf8")).toContain("<p>Intro</p><p>Hello again</p>");
    expect(manager.listRuns()).toHaveLength(1);
  });

  it("answers a refused edit with a code, its data and the base text", async () => {
    const { call } = setup();
    const ref = "artifacts/home/index.html";
    expect(
      await call("editDesignPage", {
        ref,
        edit: { kind: "style", selector: "p", props: { position: "fixed" } }
      })
    ).toMatchObject({
      success: false,
      code: "edit_property_refused",
      error: "Edit mode does not change “position”.",
      displayPhrases: {
        error: { key: "design.error.edit_property_refused", args: { property: "position" } }
      }
    });
    expect(
      await call("editDesignPage", { ref, edit: { kind: "text", from: "Intro", to: "Hi" } })
    ).toMatchObject({ success: false, code: "edit_text_ambiguous" });
  });

  it("refuses with code stale when the page changed after the client's baseline", async () => {
    const { page, call } = setup();
    const baseline = statSync(page).mtimeMs - 5_000;
    const result = await call("editDesignPage", {
      ref: "artifacts/home/index.html",
      expectedModifiedAtMs: baseline,
      edit: { kind: "style", selector: "p", props: { color: "red" } }
    });
    expect(result).toMatchObject({ success: false, code: "stale" });
    expect(readFileSync(page, "utf8")).toBe(PAGE);
    const fresh = await call("editDesignPage", {
      ref: "artifacts/home/index.html",
      expectedModifiedAtMs: statSync(page).mtimeMs,
      edit: { kind: "style", selector: "p", props: { color: "red" } }
    });
    expect(fresh).toMatchObject({ success: true });
  });

  it("previews and saves a page's own tweaks, an attribute as a preview attribute", async () => {
    const { page, call } = setup();
    const declaration = {
      tweaks: [
        { id: "gap", label: "Abstand", kind: "range", var: "--gap", min: 4, max: 32, unit: "px" },
        {
          id: "hero",
          label: "Hero",
          kind: "select",
          attribute: "data-hero",
          options: [
            { label: "Geteilt", value: "split" },
            { label: "Zentriert", value: "centered" }
          ]
        }
      ]
    };
    writeFileSync(
      page,
      PAGE.replace(
        "</head>",
        `<script type="application/json" id="mokun-tweaks">${JSON.stringify(declaration)}</script></head>`
      )
    );
    const ref = "artifacts/home/index.html";
    const previewed = await call("editDesignPage", {
      ref,
      preview: true,
      edit: { kind: "tweak", id: "hero", value: "centered" }
    });
    expect(previewed).toEqual({ success: true, css: "", attributes: { "data-hero": "centered" } });
    expect(readFileSync(page, "utf8")).not.toContain("data-hero=");

    const gap = await call("editDesignPage", {
      ref,
      preview: true,
      edit: { kind: "tweak", id: "gap", value: 12 }
    });
    expect(gap).toEqual({ success: true, css: ":root { --gap: 12px; }" });

    expect(
      await call("editDesignPage", { ref, edit: { kind: "tweak", id: "hero", value: "centered" } })
    ).toMatchObject({ success: true, modifiedAtMs: statSync(page).mtimeMs });
    expect(
      await call("editDesignPage", { ref, edit: { kind: "tweak", id: "gap", value: 12 } })
    ).toMatchObject({ success: true });
    const saved = readFileSync(page, "utf8");
    expect(saved).toContain('<html data-hero="centered">');
    expect(saved).toContain("--gap: 12px;");

    expect(
      await call("editDesignPage", { ref, edit: { kind: "tweak", id: "hero", value: "wide" } })
    ).toMatchObject({
      success: false,
      code: "edit_tweak_value",
      error: "The value does not fit the tweak “hero”."
    });
    expect(
      await call("editDesignPage", { ref, edit: { kind: "tweak", id: "nope", value: 1 } })
    ).toMatchObject({ success: false, code: "edit_tweak_unknown" });
    expect(
      await call("editDesignPage", { ref, edit: { kind: "tweak", id: "gap", value: {} } })
    ).toMatchObject({ success: false, code: "invalid_params" });
  });

  it("refuses a tweak save with code stale when the page changed after the baseline", async () => {
    const { page, call } = setup();
    writeFileSync(
      page,
      PAGE.replace(
        "</head>",
        `<script type="application/json" id="mokun-tweaks">${JSON.stringify({
          tweaks: [
            { id: "motion", label: "Bewegung", kind: "toggle", attribute: "data-motion", on: "on" }
          ]
        })}</script></head>`
      )
    );
    const before = readFileSync(page, "utf8");
    const result = await call("editDesignPage", {
      ref: "artifacts/home/index.html",
      expectedModifiedAtMs: statSync(page).mtimeMs - 5_000,
      edit: { kind: "tweak", id: "motion", value: true }
    });
    expect(result).toMatchObject({ success: false, code: "stale" });
    expect(readFileSync(page, "utf8")).toBe(before);
  });

  it("lets exactly one of two edits with the same baseline through, the other is stale", async () => {
    const { page, call } = setup();
    const baseline = Date.now() - 60_000;
    utimesSync(page, baseline / 1000, baseline / 1000);
    const ref = "artifacts/home/index.html";
    const [style, text] = await Promise.all([
      call("editDesignPage", {
        ref,
        expectedModifiedAtMs: baseline,
        edit: {
          kind: "style",
          selector: "body > main > p:nth-of-type(1)",
          props: { color: "#c00" }
        }
      }),
      call("editDesignPage", {
        ref,
        expectedModifiedAtMs: baseline,
        edit: {
          kind: "text",
          from: "Intro",
          to: "Hello",
          selector: "body > main > p:nth-of-type(2)"
        }
      })
    ]);
    expect([style.success, text.success].sort()).toEqual([false, true]);
    expect([style, text].find((outcome) => !outcome.success)).toMatchObject({ code: "stale" });
    const saved = readFileSync(page, "utf8");
    expect(saved.includes("color: #c00") !== saved.includes("Hello")).toBe(true);
  });

  it("serializes edits of one page so a second edit builds on the first", async () => {
    const { page, call } = setup();
    const ref = "artifacts/home/index.html";
    const results = await Promise.all([
      call("editDesignPage", {
        ref,
        edit: {
          kind: "style",
          selector: "body > main > p:nth-of-type(1)",
          props: { color: "#c00" }
        }
      }),
      call("editDesignPage", {
        ref,
        edit: {
          kind: "text",
          from: "Intro",
          to: "Hello",
          selector: "body > main > p:nth-of-type(2)"
        }
      })
    ]);
    expect(results.every((outcome) => outcome.success === true)).toBe(true);
    const saved = readFileSync(page, "utf8");
    expect(saved).toContain("color: #c00");
    expect(saved).toContain("<p>Intro</p><p>Hello</p>");
  });

  it("writes a library page in the library, not into a copy under the chat", async () => {
    const { project, libraryPage, call, manager } = setup();
    const result = await call("editDesignPage", {
      ref: "library/home/index.html",
      edit: { kind: "style", selector: "p", props: { color: "red" } }
    });
    expect(result).toMatchObject({ success: true });
    expect(readFileSync(libraryPage, "utf8")).toContain("mokun-design-edits");
    const stray = path.join(chatSessionRoot(project, "sess-1"), "library");
    expect(() => statSync(stray)).toThrow();
    const versions = (await call("listDesignPageVersions", { ref: "library/home/index.html" }))
      .versions as unknown[];
    expect(versions).toHaveLength(1);
    expect(manager.listRuns()).toHaveLength(1);
  });

  it("does not let undoing an edit made during the agent's run discard the agent's later write", async () => {
    const { page, call, manager, state } = setup();
    manager.beginRun("agent");
    manager.recordBeforeWrite(page);
    writeFileSync(page, PAGE.replace("Intro", "Agent one"));
    state.generating = true;
    const edited = await call("editDesignPage", {
      ref: "artifacts/home/index.html",
      edit: {
        kind: "text",
        from: "Agent one",
        to: "User",
        selector: "body > main > p:nth-of-type(1)"
      }
    });
    expect(edited).toMatchObject({ success: true });
    writeFileSync(page, PAGE.replace("Intro", "Agent two"));
    const side = manager.listRuns()[0]!;
    expect(manager.revertFile(side.runId, "artifacts/home/index.html")).toMatchObject({
      error: expect.stringContaining("newer version")
    });
    expect(readFileSync(page, "utf8")).toContain("Agent two");
  });

  it("keeps the agent's newer work restorable when the user restores during its run", async () => {
    const { page, call, manager, state } = setup();
    manager.beginRun("agent");
    manager.recordBeforeWrite(page);
    writeFileSync(page, "<p>agent draft</p>");
    state.generating = true;
    const versionsBefore = (
      await call("listDesignPageVersions", { ref: "artifacts/home/index.html" })
    ).versions as Array<{ runId: string }>;
    const restored = await call("restoreDesignPageVersion", {
      ref: "artifacts/home/index.html",
      runId: versionsBefore[0]!.runId
    });
    expect(restored).toMatchObject({ success: true });
    expect(readFileSync(page, "utf8")).toBe(PAGE);
    manager.rewindLast();
    expect(readFileSync(page, "utf8")).toBe("<p>agent draft</p>");
  });

  it("answers a typed failure when the snapshot was pruned", async () => {
    const { page, call, manager } = setup();
    manager.beginRun("agent");
    manager.recordBeforeWrite(page);
    writeFileSync(page, "<p>agent draft</p>");
    const [version] = (await call("listDesignPageVersions", { ref: "artifacts/home/index.html" }))
      .versions as Array<{ runId: string; snapshotPath: string }>;
    await rm(version!.snapshotPath);
    expect(
      await call("restoreDesignPageVersion", {
        ref: "artifacts/home/index.html",
        runId: version!.runId
      })
    ).toMatchObject({ success: false, code: "version_unavailable" });
  });

  it("refuses incomplete requests and unknown pages with codes, never a throw", async () => {
    const { call } = setup();
    expect(await call("editDesignPage", { ref: "artifacts/home/index.html" })).toMatchObject({
      success: false,
      code: "invalid_params"
    });
    expect(
      await call("editDesignPage", {
        ref: "artifacts/none/index.html",
        edit: { kind: "style", selector: "p", props: { color: "red" } }
      })
    ).toMatchObject({ success: false, code: "page_not_found" });
  });
});

describe("addDesignSystemToLibrary", () => {
  it("imports the artifact's own folder, whichever of its pages was named", async () => {
    const { project, deps } = setup();
    const nested = path.join(chatSessionRoot(project, "sess-1"), "artifacts", "brand", "specimen");
    mkdirSync(nested, { recursive: true });
    writeFileSync(path.join(nested, "index.html"), PAGE);
    const importDesignSystem = vi.fn(async () => ({
      success: true,
      system: { id: "ds-1", title: "Brand" }
    }));
    const withImport = Object.assign(Object.create(deps), { importDesignSystem }) as IpcServerDeps;
    const outcome = await handleDesignRequestAction(
      { deps: withImport },
      "addDesignSystemToLibrary",
      { ref: "artifacts/brand/specimen/index.html" }
    );
    expect(outcome).toMatchObject({ result: { success: true, id: "ds-1" } });
    expect(importDesignSystem).toHaveBeenCalledWith({
      path: path.join(chatSessionRoot(project, "sess-1"), "artifacts", "brand")
    });
  });

  it("answers a page outside a folder, and a refused import, with typed failures", async () => {
    const { project, deps } = setup();
    const nested = path.join(chatSessionRoot(project, "sess-1"), "artifacts", "brand");
    mkdirSync(nested, { recursive: true });
    writeFileSync(path.join(nested, "index.html"), PAGE);
    const importDesignSystem = vi.fn(async () => ({
      success: false,
      error: "x",
      code: "import_no_system" as const
    }));
    const withImport = Object.assign(Object.create(deps), { importDesignSystem }) as IpcServerDeps;
    const add = (ref: string) =>
      handleDesignRequestAction({ deps: withImport }, "addDesignSystemToLibrary", { ref });
    expect(await add("artifacts/home.html")).toMatchObject({
      result: { success: false, code: "system_folder_required" }
    });
    expect(await add("artifacts/brand/index.html")).toMatchObject({
      result: { success: false, code: "import_no_system" }
    });
  });
});
