import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  artifactFileHeaders,
  artifactFileScopeFor,
  artifactFsPath,
  resolveArtifactFile,
  parseArtifactRequestPath,
  serveArtifactRequest,
  type ArtifactFileResponse
} from "./artifact-files.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const SESSION = "11111111-2222-3333-4444-555555555555";

describe("parseArtifactRequestPath", () => {
  it("parses a listing request (no rel path)", () => {
    expect(parseArtifactRequestPath(`/api/artifacts/${SESSION}`)).toEqual({
      sessionId: SESSION,
      relPath: null
    });
    expect(parseArtifactRequestPath(`/api/artifacts/${SESSION}/`)).toEqual({
      sessionId: SESSION,
      relPath: null
    });
  });

  it("parses a file request with url-encoded segments", () => {
    expect(
      parseArtifactRequestPath(`/api/artifacts/${SESSION}/artifacts/My%20Report.html`)
    ).toEqual({ sessionId: SESSION, relPath: "artifacts/My Report.html" });
  });

  it("rejects traversal, encoded traversal, and malformed segments", () => {
    expect(parseArtifactRequestPath(`/api/artifacts/${SESSION}/artifacts/../secret`)).toBeNull();
    expect(
      parseArtifactRequestPath(`/api/artifacts/${SESSION}/artifacts/%2e%2e/secret`)
    ).toBeNull();
    expect(parseArtifactRequestPath(`/api/artifacts/${SESSION}/artifacts/a%5Cb.html`)).toBeNull();
    expect(parseArtifactRequestPath(`/api/artifacts/${SESSION}/artifacts//x.html`)).toBeNull();
  });

  it("rejects invalid session ids", () => {
    expect(parseArtifactRequestPath("/api/artifacts/..%2Fetc/artifacts/x")).toBeNull();
    expect(parseArtifactRequestPath("/api/artifacts/")).toBeNull();
  });
});

describe("serveArtifactRequest", () => {
  let rootA: string;
  let rootB: string;

  const scopeDir = (root: string) => path.join(root, "chats", SESSION);

  beforeEach(() => {
    rootA = makeTempDirSync("artifact-a-");
    rootB = makeTempDirSync("artifact-b-");
  });

  afterEach(() => {
    fs.rmSync(rootA, { recursive: true, force: true });
    fs.rmSync(rootB, { recursive: true, force: true });
  });

  const write = (root: string, rel: string, content: string) => {
    const abs = path.join(scopeDir(root), rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    return abs;
  };

  const request = (relPath: string | null): ArtifactFileResponse =>
    serveArtifactRequest({ projectRoots: [rootA, rootB] }, { sessionId: SESSION, relPath });

  it("serves a file from the first root with the right mime type", () => {
    write(rootA, "artifacts/report.html", "<h1>hi</h1>");
    const result = request("artifacts/report.html");
    expect(result.kind).toBe("file");
    if (result.kind !== "file") return;
    expect(result.body.toString()).toBe("<h1>hi</h1>");
    expect(result.mimeType).toContain("text/html");
  });

  it("falls back to the second root (Mac-created deliverables)", () => {
    write(rootB, "skill_output/deck.md", "# deck");
    const result = request("skill_output/deck.md");
    expect(result.kind).toBe("file");
    if (result.kind !== "file") return;
    expect(result.body.toString()).toBe("# deck");
  });

  it("404s outside the deliverable dirs even for existing files", () => {
    write(rootA, "notes/secret.txt", "nope");
    expect(request("notes/secret.txt")).toMatchObject({ kind: "error", status: 404 });
  });

  it("rejects symlink escapes out of the scope dir", () => {
    const outside = path.join(rootA, "outside.txt");
    fs.writeFileSync(outside, "leak");
    const artifactsDir = path.join(scopeDir(rootA), "artifacts");
    fs.mkdirSync(artifactsDir, { recursive: true });
    fs.symlinkSync(outside, path.join(artifactsDir, "link.txt"));
    expect(request("artifacts/link.txt")).toMatchObject({ kind: "error", status: 404 });
  });

  it("413s oversized files", () => {
    write(rootA, "artifacts/big.txt", "x".repeat(64));
    const result = serveArtifactRequest(
      { projectRoots: [rootA] },
      { sessionId: SESSION, relPath: "artifacts/big.txt" },
      16
    );
    expect(result).toMatchObject({ kind: "error", status: 413 });
  });

  it("lists the union across roots, first root winning, skipping .mokun", () => {
    write(rootA, "artifacts/one.html", "A-one");
    write(rootA, "artifacts/.mokun/one.html.artifact.json", "{}");
    write(rootB, "artifacts/one.html", "B-one");
    write(rootB, "skill_output/nested/two.pdf", "pdf");
    const result = request(null);
    expect(result.kind).toBe("list");
    if (result.kind !== "list") return;
    const paths = result.entries.map((entry) => entry.path).sort();
    expect(paths).toEqual(["artifacts/one.html", "skill_output/nested/two.pdf"]);
    const one = result.entries.find((entry) => entry.path === "artifacts/one.html")!;
    expect(one.size).toBe("A-one".length);
  });

  it("serves scripts, fonts and media with their web types, not octet-stream", () => {
    const types: Record<string, string> = {
      "app.js": "text/javascript",
      "mod.mjs": "text/javascript",
      "tokens.css": "text/css",
      "font.woff2": "font/woff2",
      "font.woff": "font/woff",
      "font.ttf": "font/ttf",
      "font.otf": "font/otf",
      "logo.svg": "image/svg+xml",
      "hero.webp": "image/webp",
      "hero.avif": "image/avif",
      "clip.mp4": "video/mp4",
      "clip.webm": "video/webm",
      "data.json": "application/json",
      "lib.wasm": "application/wasm",
      "notes.md": "text/markdown",
      "deck.pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    };
    for (const [name, type] of Object.entries(types)) {
      write(rootA, `artifacts/site/${name}`, "x");
      const result = request(`artifacts/site/${name}`);
      expect(result.kind === "file" ? result.mimeType.split(";")[0] : result.kind, name).toBe(type);
    }
  });

  it("returns an empty list when the session has no deliverables", () => {
    expect(request(null)).toEqual({ kind: "list", entries: [] });
  });
});

describe("@fs/ files of the chat's folders", () => {
  let projectRoot: string;
  let folder: string;

  beforeEach(() => {
    projectRoot = makeTempDirSync("artifact-project-");
    folder = makeTempDirSync("artifact-folder-");
  });

  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
    fs.rmSync(folder, { recursive: true, force: true });
  });

  const fsRef = (abs: string) => `@fs${abs.split(path.sep).join("/")}`;

  it("names an absolute path, on Windows with its drive", () => {
    expect(artifactFsPath("@fs/Users/me/site/index.html", "darwin")).toBe(
      "/Users/me/site/index.html"
    );
    expect(artifactFsPath("@fs/C:/site/index.html", "win32")).toBe("C:\\site\\index.html");
    expect(artifactFsPath("@fs/site/index.html", "win32")).toBeNull();
    expect(artifactFsPath("artifacts/x.html", "darwin")).toBeNull();
    expect(artifactFsPath("@fs", "darwin")).toBeNull();
  });

  it("serves a granted working-folder file through the preview gate", () => {
    const page = path.join(folder, "site", "index.html");
    fs.mkdirSync(path.dirname(page), { recursive: true });
    fs.writeFileSync(page, "<h1>folder</h1>");
    const asked: string[] = [];
    const result = serveArtifactRequest(
      {
        projectRoots: [projectRoot],
        resolveGrantedFile: (abs) => {
          asked.push(abs);
          return abs.startsWith(folder) ? abs : null;
        }
      },
      { sessionId: SESSION, relPath: fsRef(page) }
    );
    expect(result).toMatchObject({ kind: "file" });
    expect(result.kind === "file" && result.body.toString()).toBe("<h1>folder</h1>");
    expect(asked).toEqual([page]);
  });

  it("refuses a file the gate does not grant, and @fs/ without a gate", () => {
    const outside = path.join(folder, "secret.html");
    fs.writeFileSync(outside, "x");
    const request = { sessionId: SESSION, relPath: fsRef(outside) };
    expect(
      serveArtifactRequest({ projectRoots: [projectRoot], resolveGrantedFile: () => null }, request)
    ).toMatchObject({ kind: "error", status: 404 });
    expect(serveArtifactRequest({ projectRoots: [projectRoot] }, request)).toMatchObject({
      kind: "error",
      status: 404
    });
  });

  it("reads a chat file named by its absolute path as a chat file", () => {
    const page = path.join(projectRoot, "chats", SESSION, "artifacts", "a.html");
    fs.mkdirSync(path.dirname(page), { recursive: true });
    fs.writeFileSync(page, "chat");
    const result = serveArtifactRequest(
      { projectRoots: [projectRoot], resolveGrantedFile: () => null },
      { sessionId: SESSION, relPath: fsRef(page) }
    );
    expect(result.kind === "file" && result.body.toString()).toBe("chat");
  });
});

describe("artifactFileScopeFor", () => {
  const CHAT_A = "aaaaaaaa-2222-4333-8444-555555555555";
  const CHAT_B = "bbbbbbbb-2222-4333-8444-555555555555";
  const MADE_UP = "cccccccc-2222-4333-8444-555555555555";
  let project: string;
  let workspace: string;
  let folder: string;

  beforeEach(() => {
    project = fs.realpathSync(makeTempDirSync("artifact-scope-project-"));
    workspace = fs.realpathSync(makeTempDirSync("artifact-scope-workspace-"));
    folder = fs.realpathSync(makeTempDirSync("artifact-scope-folder-"));
  });

  afterEach(() => {
    for (const dir of [project, workspace, folder])
      fs.rmSync(dir, { recursive: true, force: true });
  });

  const write = (abs: string, content = "x") => {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    return abs;
  };
  const fsRef = (abs: string) => `@fs${abs.split(path.sep).join("/")}`;

  /** A chat runtime: A has the project root and a working folder, B only the project root. */
  const scopeOf = (sessionId: string) =>
    artifactFileScopeFor(
      {
        store: { getState: () => ({ sessionId: CHAT_A }) },
        resolveChatProjectRoots: () => [project, workspace],
        getPreviewRoots: (id?: string) =>
          id === CHAT_A ? [project, folder] : id === CHAT_B ? [project] : []
      } as unknown as Parameters<typeof artifactFileScopeFor>[0],
      sessionId
    );
  const resolves = (sessionId: string, abs: string): boolean => {
    try {
      resolveArtifactFile(scopeOf(sessionId), sessionId, fsRef(abs));
      return true;
    } catch {
      return false;
    }
  };

  it("previews the working folder of the chat that has it, nothing of the workspace root", () => {
    const page = write(path.join(folder, "site", "index.html"));
    const foreign = write(path.join(workspace, "notes", "other-project.html"));
    expect(resolves(CHAT_A, page)).toBe(true);
    expect(resolves(CHAT_B, page)).toBe(false);
    expect(resolves(CHAT_A, foreign)).toBe(false);
  });

  it("refuses dotfiles and hidden folders, also behind a symlink", () => {
    const env = write(path.join(folder, ".env"), "SECRET=1");
    const hidden = write(path.join(folder, ".git", "config"));
    const visible = write(path.join(folder, "site", "a.html"));
    fs.symlinkSync(env, path.join(folder, "site", "innocent.txt"));
    expect(resolves(CHAT_A, visible)).toBe(true);
    expect(resolves(CHAT_A, env)).toBe(false);
    expect(resolves(CHAT_A, hidden)).toBe(false);
    expect(resolves(CHAT_A, path.join(folder, "site", "innocent.txt"))).toBe(false);
  });

  it("keeps a chat out of another chat's folder of the same project", () => {
    const ownPage = write(path.join(project, "chats", CHAT_A, "artifacts", "own.html"));
    const otherPage = write(path.join(project, "chats", CHAT_B, "artifacts", "other.html"));
    const documents = write(path.join(project, "documents", "brief.pdf"));
    expect(resolves(CHAT_A, ownPage)).toBe(true);
    expect(resolves(CHAT_A, otherPage)).toBe(false);
    expect(resolves(CHAT_B, otherPage)).toBe(true);
    expect(resolves(CHAT_A, documents)).toBe(true);
  });

  it("keeps a chat out of another chat's folder when a granted folder contains the project", () => {
    const home = fs.realpathSync(makeTempDirSync("artifact-scope-home-"));
    try {
      const nested = path.join(home, "work", "proj");
      const otherPage = write(path.join(nested, "chats", CHAT_B, "artifacts", "other.html"));
      const ownPage = write(path.join(nested, "chats", CHAT_A, "artifacts", "own.html"));
      const sibling = write(path.join(home, "work", "notes", "a.html"));
      const scope = artifactFileScopeFor(
        {
          store: { getState: () => ({ sessionId: CHAT_A }) },
          resolveChatProjectRoots: () => [nested],
          getPreviewRoots: () => [home]
        } as unknown as Parameters<typeof artifactFileScopeFor>[0],
        CHAT_A
      );
      expect(scope.resolveGrantedFile?.(otherPage)).toBeNull();
      expect(scope.resolveGrantedFile?.(ownPage)).toBe(ownPage);
      expect(scope.resolveGrantedFile?.(sibling)).toBe(sibling);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it.runIf(fs.existsSync(fs.realpathSync(os.tmpdir()).toUpperCase()))(
    "reads the foreign-chat rule case-insensitively on a case-insensitive volume",
    () => {
      const otherPage = write(path.join(project, "chats", CHAT_B, "artifacts", "other.html"));
      const variant = path.join(project, "CHATS", CHAT_B.toUpperCase(), "artifacts", "other.html");
      expect(resolves(CHAT_A, variant)).toBe(false);
      expect(resolves(CHAT_A, otherPage)).toBe(false);
    }
  );

  it("gives a session nobody knows an empty scope", () => {
    const page = write(path.join(folder, "site", "index.html"));
    const scope = scopeOf(MADE_UP);
    expect(scope).toEqual({ projectRoots: [] });
    expect(resolves(MADE_UP, page)).toBe(false);
  });

  it("knows a focused chat without folders and a chat that already owns a folder", () => {
    const quiet = artifactFileScopeFor(
      {
        store: { getState: () => ({ sessionId: MADE_UP }) },
        resolveChatProjectRoots: () => [project],
        getPreviewRoots: () => []
      } as unknown as Parameters<typeof artifactFileScopeFor>[0],
      MADE_UP
    );
    expect(quiet.projectRoots).toEqual([project]);
    write(path.join(project, "chats", CHAT_B, "artifacts", "x.html"));
    const owner = artifactFileScopeFor(
      {
        store: { getState: () => ({ sessionId: CHAT_A }) },
        resolveChatProjectRoots: () => [project],
        getPreviewRoots: () => []
      } as unknown as Parameters<typeof artifactFileScopeFor>[0],
      CHAT_B
    );
    expect(owner.projectRoots).toEqual([project]);
  });
});

describe("a code session's .mokun/mockups subtree", () => {
  const CODE_SESSION = "dddddddd-2222-4333-8444-555555555555";
  let repo: string;
  let outside: string;

  beforeEach(() => {
    repo = fs.realpathSync(makeTempDirSync("artifact-mockups-repo-"));
    outside = fs.realpathSync(makeTempDirSync("artifact-mockups-out-"));
  });

  afterEach(() => {
    for (const dir of [repo, outside]) fs.rmSync(dir, { recursive: true, force: true });
  });

  const write = (abs: string, content = "x") => {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    return abs;
  };
  const mockup = (...rel: string[]) => path.join(repo, ".mokun", "mockups", ...rel);

  /** A code runtime: no chat project roots, the repo is the session's only preview root. */
  const scopeOf = () =>
    artifactFileScopeFor(
      {
        store: { getState: () => ({ sessionId: CODE_SESSION }) },
        getPreviewRoots: () => [repo]
      } as unknown as Parameters<typeof artifactFileScopeFor>[0],
      CODE_SESSION
    );
  const served = (abs: string): boolean => {
    const ref = `@fs${abs.split(path.sep).join("/")}`;
    const response = serveArtifactRequest(scopeOf(), { sessionId: CODE_SESSION, relPath: ref });
    return response.kind === "file";
  };

  it("serves a mockup page and its assets, nested folders included", () => {
    write(mockup("a", "index.html"), "<link rel=stylesheet href=styles.css>");
    write(mockup("a", "styles.css"), "body{}");
    write(mockup("a", "img", "logo.png"), "png");
    write(mockup("a", "pages", "two.html"), "<p>");
    for (const file of ["index.html", "styles.css", "img/logo.png", "pages/two.html"]) {
      expect(served(mockup("a", ...file.split("/"))), file).toBe(true);
    }
    expect(served(write(path.join(repo, "src", "app.css")))).toBe(true);
  });

  it("keeps every other hidden path closed", () => {
    for (const rel of [
      [".env"],
      [".git", "config"],
      [".mokun", "other.html"],
      [".mokun", "design-handoff", "x", "index.html"],
      [".mokun", "mockups.html"],
      [".mokun", "mockups-old", "index.html"],
      [".mokun", "settings.json"]
    ]) {
      expect(served(write(path.join(repo, ...rel))), rel.join("/")).toBe(false);
    }
  });

  it("refuses dot files and dot folders inside a mockup, and in a folder named like the subtree elsewhere", () => {
    write(mockup("a", "index.html"));
    for (const rel of [
      [".secret"],
      ["a", ".secret"],
      ["a", ".git", "config"],
      ["a", "assets", ".env"],
      [".hidden", "index.html"]
    ]) {
      expect(served(write(mockup(...rel))), rel.join("/")).toBe(false);
    }
    expect(served(write(path.join(repo, "docs", ".mokun", "mockups", "a", "index.html")))).toBe(
      false
    );
  });

  it("refuses a link that leaves the subtree, whatever it points at", () => {
    const leak = write(path.join(outside, "leak.html"));
    const env = write(path.join(repo, ".env"), "KEY=1");
    const handoff = write(path.join(repo, ".mokun", "design-handoff", "x", "index.html"));
    const visible = write(path.join(repo, "src", "app.css"));
    const siblingInside = write(mockup("b", "shared.css"));
    write(mockup("a", "index.html"));
    fs.symlinkSync(leak, mockup("a", "leak.html"));
    fs.symlinkSync(env, mockup("a", "env.txt"));
    fs.symlinkSync(handoff, mockup("a", "handoff.html"));
    fs.symlinkSync(visible, mockup("a", "app.css"));
    fs.symlinkSync(path.join(repo, ".git"), mockup("a", "gitdir"));
    fs.symlinkSync(siblingInside, mockup("a", "shared.css"));
    for (const name of ["leak.html", "env.txt", "handoff.html", "app.css"]) {
      expect(served(mockup("a", name)), name).toBe(false);
    }
    write(path.join(repo, ".git", "config"));
    expect(served(mockup("a", "gitdir", "config"))).toBe(false);
    expect(served(mockup("a", "shared.css"))).toBe(true);
  });

  it("refuses a mockups folder that is itself a link out", () => {
    write(path.join(outside, "a", "index.html"));
    fs.mkdirSync(path.join(repo, ".mokun"), { recursive: true });
    fs.symlinkSync(outside, mockup());
    expect(served(mockup("a", "index.html"))).toBe(false);
    fs.rmSync(mockup());
    fs.symlinkSync(path.join(repo, "src"), mockup());
    write(path.join(repo, "src", "a", "index.html"));
    expect(served(mockup("a", "index.html"))).toBe(false);
  });

  it("refuses traversal out of the subtree and case or spelling variants", () => {
    write(mockup("a", "index.html"));
    write(path.join(repo, ".env"), "KEY=1");
    write(path.join(repo, ".mokun", "other.html"));
    expect(served(path.join(mockup("a"), "..", "..", "other.html"))).toBe(false);
    expect(served(path.join(mockup("a"), "..", "..", "..", ".env"))).toBe(false);
    expect(served(path.join(mockup("a"), "..", "..", "..", "..", path.basename(outside)))).toBe(
      false
    );
    for (const variant of [
      ".Mokun/mockups",
      ".MOKUN/MOCKUPS",
      ".mokun/Mockups",
      ".mokun /mockups"
    ]) {
      const abs = path.join(repo, ...variant.split("/"), "a", "index.html");
      expect(scopeOf().resolveGrantedFile?.(abs) ?? null, variant).toBeNull();
    }
  });

  it("never lets a request spelling reach past the parser", () => {
    for (const rel of [
      "@fs/x/.mokun/./mockups/a/index.html",
      "@fs/x/.mokun/../.env",
      "@fs/x/.mokun%2Fmockups/a/index.html",
      "@fs/x/.mokun%5Cmockups/a/index.html",
      "@fs/x/.mokun/mockups/%2e%2e/%2e%2e/.env",
      "@fs/x/.mokun/mockups//a/index.html"
    ]) {
      expect(parseArtifactRequestPath(`/api/artifacts/${CODE_SESSION}/${rel}`), rel).toBeNull();
    }
  });
});

describe("artifactFileHeaders", () => {
  it("gives every type a policy so none is navigable bare", () => {
    for (const type of [
      "application/xml",
      "text/xml",
      "text/javascript",
      "text/css",
      "text/plain",
      "image/png",
      "application/octet-stream"
    ]) {
      const headers = artifactFileHeaders(type, 3);
      expect(headers["Content-Security-Policy"], type).toBe("default-src 'none'; sandbox");
      expect(headers["X-Content-Type-Options"], type).toBe("nosniff");
    }
    for (const page of ["text/html; charset=utf-8", "application/xhtml+xml", "image/svg+xml"]) {
      expect(artifactFileHeaders(page, 3)["Content-Security-Policy"], page).toContain(
        "connect-src 'none'"
      );
    }
  });

  it("puts the viewer CSP on pages and a wildcard CORS origin on assets only", () => {
    const page = artifactFileHeaders("text/html; charset=utf-8", 10);
    expect(page["Content-Security-Policy"]).toContain("connect-src 'none'");
    expect(page["Access-Control-Allow-Origin"]).toBeUndefined();
    const font = artifactFileHeaders("font/woff2", 10);
    expect(font["Access-Control-Allow-Origin"]).toBe("*");
    expect(font["Content-Security-Policy"]).toBe("default-src 'none'; sandbox");
    expect(font["Cache-Control"]).toBeUndefined();
    expect(artifactFileHeaders("text/html", 1, { designView: true })["Cache-Control"]).toBe(
      "no-store"
    );
  });
});
