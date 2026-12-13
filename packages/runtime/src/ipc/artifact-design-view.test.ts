import fs, { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { DESIGN_PREVIEW_AGENT_BUNDLE } from "../tools/design-preview-agent-bundle.generated.js";
import { bindDesignDraft, DesignPageDraft } from "../design/design-page-draft.js";
import {
  DESIGN_DRAFT_SOURCE_TAIL_CHARS,
  DESIGN_PREVIEW_SCRIPT_ATTRIBUTE,
  designDraftHtmlOf,
  designDraftSourceOf,
  designPageVersionsOf,
  injectDesignPreviewAgent,
  parseDesignViewQuery,
  serveDesignViewRequest
} from "./artifact-design-view.js";
import { syncDesignSystemPageAssets } from "../design/design-system-page-assets.js";
import { MAX_ARTIFACT_FILE_BYTES, artifactFileHeaders } from "./artifact-files.js";

const SESSION = "11111111-2222-3333-4444-555555555555";
const TAG = `<script ${DESIGN_PREVIEW_SCRIPT_ATTRIBUTE}>`;

describe("design view query", () => {
  it("is a design view only with view=design, keeping the version", () => {
    expect(parseDesignViewQuery({})).toBeNull();
    expect(parseDesignViewQuery({ view: "plain" })).toBeNull();
    expect(parseDesignViewQuery({ view: "design" })).toEqual({});
    expect(parseDesignViewQuery({ view: ["design"], version: "run-2" })).toEqual({
      version: "run-2"
    });
  });

  it("asks for the newest state with draft=1, which outranks a version", () => {
    expect(parseDesignViewQuery({ view: "design", draft: "1" })).toEqual({ draft: true });
    expect(parseDesignViewQuery({ view: "design", draft: "1", version: "run-2" })).toEqual({
      draft: true
    });
    expect(parseDesignViewQuery({ view: "design", draft: "0" })).toEqual({});
    expect(parseDesignViewQuery({ view: "design", draft: "1", source: "1" })).toEqual({
      draft: true,
      source: true
    });
    expect(parseDesignViewQuery({ view: "design", source: "1" })).toEqual({});
    expect(parseDesignViewQuery({ draft: "1" })).toBeNull();
  });

  it("uses the agent protocol's script attribute", () => {
    // The agent folder is not part of this build; its protocol test pins the contract file.
    const contract = JSON.parse(
      readFileSync(
        new URL("../../../../contracts/design-preview-agent.json", import.meta.url),
        "utf8"
      )
    ) as { scriptAttribute: string };
    expect(DESIGN_PREVIEW_SCRIPT_ATTRIBUTE).toBe(contract.scriptAttribute);
  });
});

describe("injectDesignPreviewAgent", () => {
  it("puts the agent at the end of head, once", () => {
    const html = "<!doctype html><html><head><title>x</title></head><body><p>a</p></body></html>";
    const out = injectDesignPreviewAgent(html);
    expect(out.indexOf(TAG)).toBeGreaterThan(out.indexOf("<title>"));
    expect(out.indexOf(TAG)).toBeLessThan(out.indexOf("</head>"));
    expect(out.split(TAG)).toHaveLength(2);
    expect(out.endsWith("<body><p>a</p></body></html>")).toBe(true);
  });

  it("finds a place without head, body or html", () => {
    expect(injectDesignPreviewAgent("<body>a</body>").startsWith(TAG)).toBe(true);
    expect(injectDesignPreviewAgent("<html><p>a</p></html>").startsWith(`<html>${TAG}`)).toBe(true);
    expect(
      injectDesignPreviewAgent("<!DOCTYPE html><p>a</p>").startsWith(`<!DOCTYPE html>${TAG}`)
    ).toBe(true);
  });

  it("keeps the bundle intact and cannot close its script early", () => {
    const out = injectDesignPreviewAgent("<head></head>");
    const body = out.slice(out.indexOf(TAG) + TAG.length, out.lastIndexOf("</script>"));
    expect(/<\/script/i.test(body)).toBe(false);
    expect(body.replace(/<\\\//g, "</")).toBe(DESIGN_PREVIEW_AGENT_BUNDLE);
  });
});

describe("serveDesignViewRequest", () => {
  const setup = () => {
    const root = makeTempDirSync("design-view-");
    const dir = path.join(root, "chats", SESSION, "artifacts", "landing");
    fs.mkdirSync(path.join(dir, "design-system"), { recursive: true });
    const page = path.join(dir, "index.html");
    fs.writeFileSync(page, "<html><head></head><body>now</body></html>");
    fs.writeFileSync(path.join(dir, "design-system", "tokens.css"), ":root{}");
    const snapshot = path.join(root, "snapshot.bin");
    fs.writeFileSync(snapshot, "<html><head></head><body>before</body></html>");
    return { root, page, snapshot };
  };

  it("serves the page with the agent, and assets untouched", () => {
    const { root } = setup();
    const page = serveDesignViewRequest(
      { projectRoots: [root] },
      { sessionId: SESSION, relPath: "artifacts/landing/index.html" },
      {},
      () => []
    );
    expect(page.kind === "file" && page.body.toString()).toContain(TAG);
    const css = serveDesignViewRequest(
      { projectRoots: [root] },
      { sessionId: SESSION, relPath: "artifacts/landing/design-system/tokens.css" },
      {},
      () => []
    );
    expect(css).toMatchObject({ kind: "file", mimeType: "text/css; charset=utf-8" });
    expect(css.kind === "file" && css.body.toString()).toBe(":root{}");
  });

  it("serves an earlier version's bytes at the page's URL", () => {
    const { root, page, snapshot } = setup();
    const versionsOf = (abs: string) =>
      abs === page ? [{ runId: "run-1", snapshotPath: snapshot }, { runId: "run-0" }] : [];
    const request = { sessionId: SESSION, relPath: "artifacts/landing/index.html" };
    const before = serveDesignViewRequest(
      { projectRoots: [root] },
      request,
      { version: "run-1" },
      versionsOf
    );
    expect(before.kind).toBe("file");
    if (before.kind !== "file") return;
    expect(before.mimeType).toContain("text/html");
    expect(before.body.toString()).toContain("before");
    expect(before.body.toString()).toContain(TAG);
    expect(
      serveDesignViewRequest({ projectRoots: [root] }, request, { version: "run-0" }, versionsOf)
    ).toMatchObject({ kind: "error", status: 404 });
    expect(
      serveDesignViewRequest({ projectRoots: [root] }, request, { version: "gone" }, versionsOf)
    ).toMatchObject({
      kind: "error",
      status: 404
    });
  });

  it("holds a version to the same size cap and regular-file rule as the page", () => {
    const { root, page, snapshot } = setup();
    const big = path.join(root, "big.bin");
    fs.writeFileSync(big, Buffer.alloc(MAX_ARTIFACT_FILE_BYTES + 1));
    const link = path.join(root, "link.bin");
    fs.symlinkSync(snapshot, link);
    const request = { sessionId: SESSION, relPath: "artifacts/landing/index.html" };
    const serve = (snapshotPath: string) =>
      serveDesignViewRequest({ projectRoots: [root] }, request, { version: "r" }, (abs) =>
        abs === page ? [{ runId: "r", snapshotPath }] : []
      );
    expect(serve(big)).toMatchObject({ kind: "error", status: 413 });
    expect(serve(link)).toMatchObject({ kind: "error", status: 404 });
    expect(serve(root)).toMatchObject({ kind: "error", status: 404 });
    expect(serve(snapshot)).toMatchObject({ kind: "file" });
  });

  it("injects the agent into a working-folder page and finds its versions by path", () => {
    const folder = makeTempDirSync("design-view-folder-");
    const page = path.join(folder, "site", "index.html");
    fs.mkdirSync(path.dirname(page), { recursive: true });
    fs.writeFileSync(page, "<html><head></head><body>folder</body></html>");
    const snapshot = path.join(folder, "snapshot.bin");
    fs.writeFileSync(snapshot, "<html><head></head><body>older</body></html>");
    const scope = { projectRoots: [], resolveGrantedFile: (abs: string) => abs };
    const request = { sessionId: SESSION, relPath: `@fs${page.split(path.sep).join("/")}` };
    const now = serveDesignViewRequest(scope, request, {}, () => []);
    expect(now.kind === "file" && now.body.toString()).toContain(TAG);
    const versionsOf = (abs: string) =>
      abs === page ? [{ runId: "r1", snapshotPath: snapshot }] : [];
    const older = serveDesignViewRequest(scope, request, { version: "r1" }, versionsOf);
    expect(older.kind === "file" && older.body.toString()).toContain("older");
  });

  it("asks the chat that owns the page for its versions", () => {
    const row = { runId: "r", label: "l", startedAt: 1, existed: true };
    const focused = { fileVersions: () => [row] };
    const other = { fileVersions: () => [{ ...row, runId: "other" }] };
    let released = 0;
    const deps = {
      store: { getState: () => ({ sessionId: "focused" }) },
      checkpointManager: focused,
      sessionDeps: (id: string) => (id === "live" ? { checkpointManager: other } : null),
      openSessionDeps: (id: string) =>
        id === "saved"
          ? { deps: { checkpointManager: other }, release: () => (released += 1) }
          : null
    } as unknown as Parameters<typeof designPageVersionsOf>[0];
    expect(designPageVersionsOf(deps, "focused", "/p")[0]?.runId).toBe("r");
    expect(designPageVersionsOf(deps, "live", "/p")[0]?.runId).toBe("other");
    expect(designPageVersionsOf(deps, "saved", "/p")[0]?.runId).toBe("other");
    expect(released).toBe(1);
    expect(designPageVersionsOf(deps, "missing", "/p")).toEqual([]);
  });

  it("serves the draft of a page that is still being written, with the agent", () => {
    const { root } = setup();
    const request = { sessionId: SESSION, relPath: "artifacts/new/new.html" };
    const draftOf = (ref: string) =>
      ref === request.relPath ? "<html><head></head><body><h1>Half" : null;
    const served = serveDesignViewRequest(
      { projectRoots: [root] },
      request,
      { draft: true },
      () => [],
      draftOf
    );
    expect(served).toMatchObject({ kind: "file", mimeType: "text/html; charset=utf-8" });
    const body = served.kind === "file" ? served.body.toString() : "";
    expect(body).toContain("<h1>Half");
    expect(body).toContain(TAG);
  });

  it("serves the file when no draft is live, and a draft only to draft requests", () => {
    const { root } = setup();
    const request = { sessionId: SESSION, relPath: "artifacts/landing/index.html" };
    const draftOf = () => "<body>draft</body>";
    const finished = serveDesignViewRequest(
      { projectRoots: [root] },
      request,
      { draft: true },
      () => [],
      () => null
    );
    expect(finished.kind === "file" && finished.body.toString()).toContain("now");
    const plain = serveDesignViewRequest({ projectRoots: [root] }, request, {}, () => [], draftOf);
    expect(plain.kind === "file" && plain.body.toString()).toContain("now");
    const missing = serveDesignViewRequest(
      { projectRoots: [root] },
      { sessionId: SESSION, relPath: "artifacts/none/none.html" },
      { draft: true },
      () => [],
      () => null
    );
    expect(missing).toMatchObject({ kind: "error", status: 404 });
    const listing = serveDesignViewRequest(
      { projectRoots: [root] },
      { sessionId: SESSION, relPath: null },
      { draft: true },
      () => [],
      draftOf
    );
    expect(listing.kind).toBe("list");
  });

  it("serves the end of a draft's raw source as plain text without the agent", () => {
    const { root } = setup();
    const request = { sessionId: SESSION, relPath: "artifacts/new/new.html" };
    const long = `<script>${"const a = 1;\n".repeat(1000)}const last = 2;`;
    const served = serveDesignViewRequest(
      { projectRoots: [root] },
      request,
      { draft: true, source: true },
      () => [],
      () => "<html>rendered</html>",
      (ref) => (ref === request.relPath ? long : null)
    );
    expect(served).toMatchObject({ kind: "file", mimeType: "text/plain; charset=utf-8" });
    const body = served.kind === "file" ? served.body.toString() : "";
    expect(body.length).toBe(DESIGN_DRAFT_SOURCE_TAIL_CHARS);
    expect(body.endsWith("const last = 2;")).toBe(true);
    expect(body).not.toContain(TAG);
    expect(body).not.toContain("rendered");

    const short = serveDesignViewRequest(
      { projectRoots: [root] },
      request,
      { draft: true, source: true },
      () => [],
      () => null,
      () => "<body>so far"
    );
    expect(short.kind === "file" && short.body.toString()).toBe("<body>so far");
  });

  it("never cuts the source tail inside a surrogate pair", () => {
    const { root } = setup();
    const request = { sessionId: SESSION, relPath: "artifacts/new/new.html" };
    const source = `x${"\u{1f600}".repeat(DESIGN_DRAFT_SOURCE_TAIL_CHARS)}`;
    const served = serveDesignViewRequest(
      { projectRoots: [root] },
      request,
      { draft: true, source: true },
      () => [],
      () => null,
      () => source
    );
    const body = served.kind === "file" ? served.body.toString() : "";
    expect(body).not.toContain("\ufffd");
    expect(body.startsWith("\u{1f600}")).toBe(true);
  });

  it("answers 404 for the source of a page nothing is writing", () => {
    const { root } = setup();
    const missing = serveDesignViewRequest(
      { projectRoots: [root] },
      { sessionId: SESSION, relPath: "artifacts/landing/index.html" },
      { draft: true, source: true },
      () => [],
      () => null,
      () => null
    );
    expect(missing).toMatchObject({ kind: "error", status: 404 });
  });

  it("finds a draft's source through the store of the chat that is writing it", () => {
    const ref = "artifacts/new/new.html";
    const store = { getState: () => ({ sessionId: "s" }) };
    const draft = new DesignPageDraft({ chatRoot: "/chat", now: () => 1 });
    draft.observe("c1", "workspace_create", JSON.stringify({ path: ref, content: "<script>go(" }));
    bindDesignDraft(store, draft);
    const deps = { store } as unknown as Parameters<typeof designDraftSourceOf>[0];
    expect(designDraftSourceOf(deps, "s", ref)).toBe("<script>go(");
    expect(designDraftSourceOf(deps, "other", ref)).toBeNull();
    expect(designDraftSourceOf(deps, "s", "artifacts/x/x.html")).toBeNull();
  });

  it("finds a draft through the store of the chat that is writing it", () => {
    const ref = "artifacts/new/new.html";
    const writer = (id: string) => {
      const store = { getState: () => ({ sessionId: id }) };
      const draft = new DesignPageDraft({ chatRoot: "/chat", now: () => 1 });
      draft.observe(
        "c1",
        "workspace_create",
        JSON.stringify({ path: ref, content: `<body><p>${id}</p>` })
      );
      bindDesignDraft(store, draft);
      return store;
    };
    const focused = writer("focused");
    const live = writer("live");
    const deps = {
      store: focused,
      sessionDeps: (id: string) => (id === "live" ? { store: live } : null)
    } as unknown as Parameters<typeof designDraftHtmlOf>[0];
    expect(designDraftHtmlOf(deps, "focused", ref)).toContain("<p>focused</p>");
    expect(designDraftHtmlOf(deps, "live", ref)).toContain("<p>live</p>");
    expect(designDraftHtmlOf(deps, "missing", ref)).toBeNull();
    expect(designDraftHtmlOf(deps, "focused", "artifacts/other/other.html")).toBeNull();
  });
});

describe("a code session's mockup draft through the design view", () => {
  const ref = ".mokun/mockups/home/index.html";
  const setupCode = () => {
    const repo = makeTempDirSync("design-view-code-draft-");
    const store = { getState: () => ({ sessionId: "code" }) };
    const draft = new DesignPageDraft({ chatRoot: repo, surface: "code", now: () => 1 });
    draft.observe(
      "c1",
      "workspace_create",
      JSON.stringify({ path: ref, content: "<body><p>Hello draft</p>" })
    );
    bindDesignDraft(store, draft);
    const deps = { store } as unknown as Parameters<typeof designDraftHtmlOf>[0];
    return { repo, deps };
  };

  it("answers &draft=1 for the page's @fs route path, before the file exists", () => {
    const { repo, deps } = setupCode();
    const route = `@fs${path.join(repo, ref).split(path.sep).join("/")}`;
    const response = serveDesignViewRequest(
      { projectRoots: [] },
      { sessionId: "code", relPath: route },
      { draft: true },
      () => [],
      (page) => designDraftHtmlOf(deps, "code", page)
    );
    expect(response.kind).toBe("file");
    expect(response.kind === "file" && response.body.toString("utf8")).toContain("Hello draft");
    expect(designDraftSourceOf(deps, "code", route)).toContain("Hello draft");
  });

  it("names no draft for other pages of the repository or other files outside it", () => {
    const { repo, deps } = setupCode();
    const fsRoute = (abs: string) => `@fs${abs.split(path.sep).join("/")}`;
    expect(designDraftHtmlOf(deps, "code", fsRoute(path.join(repo, "src", "x.html")))).toBeNull();
    expect(
      designDraftHtmlOf(deps, "code", fsRoute(path.join(repo, "..", "other", ref)))
    ).toBeNull();
    expect(designDraftHtmlOf(deps, "code", ref)).toContain("Hello draft");
  });
});

describe("a design page's own fonts through the design view", () => {
  it("serves the font a copied design-system stylesheet names, as a font a sandboxed page may load", () => {
    const root = makeTempDirSync("design-view-fonts-");
    const chat = path.join(root, "chats", SESSION);
    const files = path.join(root, "design-system");
    fs.mkdirSync(path.join(files, "fonts"), { recursive: true });
    fs.mkdirSync(chat, { recursive: true });
    fs.writeFileSync(
      path.join(root, ".mokun-chat-project.json"),
      JSON.stringify({ id: "p", design: { outputType: "website" } })
    );
    fs.writeFileSync(path.join(root, "DESIGN.md"), "# Zorbel");
    fs.writeFileSync(
      path.join(files, "tokens.css"),
      '@font-face{font-family:"Zorbel Sans";src:url("fonts/zorbel.woff2") format("woff2"),url(fonts/zorbel.woff) format("woff")}:root{--font-display:"Zorbel Sans",serif}'
    );
    fs.writeFileSync(path.join(files, "fonts", "zorbel.woff2"), "woff2-bytes");
    fs.writeFileSync(path.join(files, "fonts", "zorbel.woff"), "woff-bytes");
    const page = path.join(chat, "artifacts", "landing", "index.html");
    const html =
      '<html><head><link rel="stylesheet" href="design-system/tokens.css"></head><body></body></html>';
    fs.mkdirSync(path.dirname(page), { recursive: true });
    fs.writeFileSync(page, html);
    syncDesignSystemPageAssets(chat, page, html);

    const serve = (relPath: string) =>
      serveDesignViewRequest(
        { projectRoots: [root] },
        { sessionId: SESSION, relPath },
        {},
        () => []
      );
    const sheet = serve("artifacts/landing/design-system/tokens.css");
    const css = sheet.kind === "file" ? sheet.body.toString() : "";
    const urls = [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map((match) => match[1]!);
    expect(urls).toEqual(["fonts/zorbel.woff2", "fonts/zorbel.woff"]);
    const expected = { "fonts/zorbel.woff2": "font/woff2", "fonts/zorbel.woff": "font/woff" };
    for (const url of urls as Array<keyof typeof expected>) {
      const font = serve(`artifacts/landing/design-system/${url}`);
      expect(font).toMatchObject({ kind: "file", mimeType: expected[url] });
      if (font.kind !== "file") continue;
      const headers = artifactFileHeaders(font.mimeType, font.body.length, { designView: true });
      expect(headers["Access-Control-Allow-Origin"]).toBe("*");
      expect(headers["Cache-Control"]).toBe("no-store");
    }
  });
});
