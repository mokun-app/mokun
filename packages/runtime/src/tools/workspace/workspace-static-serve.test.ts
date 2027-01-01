import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { writeFile, rm, mkdir } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  detectHtmlEntry,
  isServedSource,
  resolveStaticPageRoot,
  resolveWorkspaceHtmlPath,
  tryWorkspaceHtmlPathFromFileUrl
} from "./workspace-static-serve.js";
import {
  isLoopbackHostHeader,
  loopbackRequestRefusal,
  resolveServedFile,
  startStaticServer
} from "./workspace-static-server.js";
import { makeTempDir, makeTempDirSync } from "@mokun/core/test-support";

describe("resolveWorkspaceHtmlPath / detectHtmlEntry", () => {
  let root = "";

  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
    root = "";
  });

  async function withIndex(): Promise<string> {
    root = await makeTempDir("mokun-html-");
    await writeFile(path.join(root, "index.html"), "<html><body></body></html>\n", "utf8");
    return root;
  }

  it("accepts workspace-absolute html paths as relative entries", async () => {
    const ws = await withIndex();
    const abs = path.join(ws, "index.html");
    expect(resolveWorkspaceHtmlPath(ws, abs)).toBe("index.html");
    const entry = await detectHtmlEntry(ws, abs);
    expect(entry).toEqual({ htmlPath: "index.html", serveDir: ws });
  });

  it("accepts relative html paths", async () => {
    const ws = await withIndex();
    expect(resolveWorkspaceHtmlPath(ws, "index.html")).toBe("index.html");
    expect(resolveWorkspaceHtmlPath(ws, "./index.html")).toBe("index.html");
  });

  it("accepts file:// URLs under the workspace", async () => {
    const ws = await withIndex();
    const url = `file://${path.join(ws, "index.html")}`;
    expect(resolveWorkspaceHtmlPath(ws, url)).toBe("index.html");
  });

  it("rejects paths outside the workspace", async () => {
    const ws = await withIndex();
    expect(resolveWorkspaceHtmlPath(ws, "/tmp/not-in-workspace.html")).toBeNull();
    expect(await detectHtmlEntry(ws, "/tmp/not-in-workspace.html")).toBeNull();
  });

  it("resolves artifacts/ html under a chat session root as given", async () => {
    root = path.join(await makeTempDir("mokun-html-chat-"), "chats", "sess-html");
    const rel = path.join("artifacts", "demo", "index.html");
    await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await writeFile(path.join(root, rel), "<html><body></body></html>\n", "utf8");
    expect(resolveWorkspaceHtmlPath(root, "artifacts/demo/index.html")).toBe(
      "artifacts/demo/index.html"
    );
    const entry = await detectHtmlEntry(root, "artifacts/demo/index.html");
    expect(entry?.htmlPath).toBe("artifacts/demo/index.html");
  });
});

describe("detectHtmlEntry — generic discovery", () => {
  let root = "";

  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
    root = "";
  });

  it("prefers fixed candidates over nested folders", async () => {
    root = makeTempDirSync("mokun-html-entry-");
    writeFileSync(path.join(root, "index.html"), "<html></html>");
    mkdirSync(path.join(root, "game"));
    writeFileSync(path.join(root, "game", "index.html"), "<html></html>");
    const entry = await detectHtmlEntry(root);
    expect(entry?.htmlPath).toBe("index.html");
  });

  it("finds a one-level */index.html without hard-coding project names", async () => {
    root = makeTempDirSync("mokun-html-entry-");
    mkdirSync(path.join(root, "my-app"));
    writeFileSync(path.join(root, "my-app", "index.html"), "<html></html>");
    const entry = await detectHtmlEntry(root);
    expect(entry?.htmlPath).toBe("my-app/index.html");
  });

  it("skips node_modules and other non-project dirs", async () => {
    root = makeTempDirSync("mokun-html-entry-");
    mkdirSync(path.join(root, "node_modules", "pkg"), { recursive: true });
    writeFileSync(path.join(root, "node_modules", "pkg", "index.html"), "<html></html>");
    expect(await detectHtmlEntry(root)).toBeNull();
  });
});

describe("resolveStaticPageRoot", () => {
  it("serves a granted page (project library) from its grant root", () => {
    const project = makeTempDirSync("mokun-page-root-");
    const session = path.join(project, "chats", "sess-1");
    const library = path.join(project, "library");
    mkdirSync(path.join(library, "dash"), { recursive: true });
    mkdirSync(session, { recursive: true });
    const page = path.join(library, "dash", "dash.html");
    writeFileSync(page, "<html></html>");

    expect(resolveStaticPageRoot(session, page, [library])).toEqual({
      root: library,
      htmlPath: "dash/dash.html",
      displayPath: page
    });
    expect(resolveStaticPageRoot(session, `file://${page}`, [library]).htmlPath).toBe(
      "dash/dash.html"
    );
  });

  it("keeps workspace pages and ungranted absolutes on the workspace root", () => {
    const root = makeTempDirSync("mokun-page-root-ws-");
    expect(resolveStaticPageRoot(root, "artifacts/x/x.html", ["/tmp/lib"])).toEqual({
      root,
      htmlPath: "artifacts/x/x.html"
    });
    expect(resolveStaticPageRoot(root, "/etc/x.html", []).root).toBe(root);
    expect(resolveStaticPageRoot(root, undefined, [])).toEqual({ root });
  });
});

describe("startStaticServer (in process)", () => {
  it("is ready when it resolves, serves the root and refuses hidden or outside paths", async () => {
    const base = await makeTempDir("mokun-static-");
    const root = path.join(base, "site");
    await mkdir(path.join(root, "assets"), { recursive: true });
    await writeFile(path.join(root, "index.html"), "<h1>ok</h1>");
    await writeFile(path.join(root, "assets", "app.js"), "console.log(1)");
    await writeFile(path.join(root, ".env"), "SECRET=1");
    await writeFile(path.join(base, "outside.txt"), "no");
    const server = await startStaticServer(root);
    try {
      const page = await fetch(`${server.origin}/`);
      expect(page.status).toBe(200);
      expect(page.headers.get("content-type")).toContain("text/html");
      expect(await page.text()).toBe("<h1>ok</h1>");
      const script = await fetch(`${server.origin}/assets/app.js`);
      expect(script.headers.get("content-type")).toContain("javascript");
      expect((await fetch(`${server.origin}/.env`)).status).toBe(404);
      expect((await fetch(`${server.origin}/%2e%2e/outside.txt`)).status).toBe(404);
      expect((await fetch(`${server.origin}/index.html`, { method: "POST" })).status).toBe(405);
    } finally {
      await server.close();
    }
    await expect(fetch(`${server.origin}/`)).rejects.toThrow();
  });

  it("names exactly the files a GET delivered", async () => {
    const root = await makeTempDir("mokun-static-served-");
    await writeFile(path.join(root, "index.html"), "<h1>ok</h1>");
    await writeFile(path.join(root, "app.js"), "1");
    await writeFile(path.join(root, "unused.css"), "a{}");
    await writeFile(path.join(root, ".env"), "SECRET=1");
    const served: string[] = [];
    const server = await startStaticServer(root, (file) => served.push(path.basename(file)));
    try {
      await fetch(`${server.origin}/index.html`);
      await fetch(`${server.origin}/app.js`, { method: "HEAD" });
      await fetch(`${server.origin}/gone.js`);
      await fetch(`${server.origin}/.env`);
      expect(served).toEqual(["index.html"]);
    } finally {
      await server.close();
    }
  });
});

describe.skipIf(process.platform !== "linux")("startStaticServer aborted client", () => {
  it("closes the file it was streaming when the client goes away", async () => {
    const root = await makeTempDir("mokun-static-abort-");
    const big = path.join(root, "big.bin");
    await writeFile(big, Buffer.alloc(64 * 1024 * 1024, 1));
    const { readdirSync, readlinkSync } = await import("node:fs");
    const openOnBig = () =>
      readdirSync("/proc/self/fd").filter((fd) => {
        try {
          return readlinkSync(`/proc/self/fd/${fd}`) === big;
        } catch {
          return false;
        }
      }).length;
    const server = await startStaticServer(root);
    try {
      await new Promise<void>((resolve, reject) => {
        const req = request(`${server.origin}/big.bin`, (res) => {
          res.once("data", () => {
            req.destroy();
            resolve();
          });
        });
        req.on("error", () => undefined);
        req.on("close", () => undefined);
        req.end();
        setTimeout(() => reject(new Error("no data")), 10_000).unref();
      });
      const deadline = Date.now() + 5_000;
      while (openOnBig() > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
      expect(openOnBig()).toBe(0);
    } finally {
      await server.close();
    }
  });
});

describe("startStaticServer Host check", () => {
  function statusWithHost(port: number, host: string): Promise<number> {
    return new Promise((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path: "/", headers: { host } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on("error", reject);
      req.end();
    });
  }

  it("refuses a request whose Host names anything but this loopback server (DNS rebinding)", async () => {
    const root = path.join(await makeTempDir("mokun-static-host-"), "site");
    await mkdir(root, { recursive: true });
    await writeFile(path.join(root, "index.html"), "<h1>ok</h1>");
    const server = await startStaticServer(root);
    try {
      expect(await statusWithHost(server.port, `127.0.0.1:${server.port}`)).toBe(200);
      expect(await statusWithHost(server.port, `localhost:${server.port}`)).toBe(200);
      expect(await statusWithHost(server.port, `rebind.example.com:${server.port}`)).toBe(403);
      expect(await statusWithHost(server.port, "127.0.0.1")).toBe(403);
      expect(await statusWithHost(server.port, `127.0.0.1:${server.port + 1}`)).toBe(403);
    } finally {
      await server.close();
    }
  });

  it("accepts the three loopback spellings and nothing else", () => {
    expect(isLoopbackHostHeader("[::1]:4100", 4100)).toBe(true);
    expect(isLoopbackHostHeader("LOCALHOST:4100", 4100)).toBe(true);
    expect(isLoopbackHostHeader(undefined, 4100)).toBe(false);
    expect(isLoopbackHostHeader("evil.example.com:4100", 4100)).toBe(false);
    expect(isLoopbackHostHeader("localhost.example.com:4100", 4100)).toBe(false);
  });
});

describe("resolveServedFile directory index", () => {
  it("serves an index.html inside the root and refuses one that links outside it", async () => {
    const base = makeTempDirSync("mokun-serve-index-");
    const root = path.join(base, "site");
    mkdirSync(path.join(root, "ok"), { recursive: true });
    mkdirSync(path.join(root, "leak"), { recursive: true });
    writeFileSync(path.join(root, "ok", "index.html"), "<p>ok</p>");
    writeFileSync(path.join(base, "secret.html"), "<p>secret</p>");
    symlinkSync(path.join(base, "secret.html"), path.join(root, "leak", "index.html"));
    const served = await resolveServedFile(root, "/ok/");
    expect(served?.endsWith(path.join("ok", "index.html"))).toBe(true);
    expect(await resolveServedFile(root, "/leak/")).toBeNull();
  });
});

describe("resolveServedFile and credential files", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function site(files: Record<string, string>): string {
    const root = makeTempDirSync("mokun-serve-cred-");
    dirs.push(root);
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      writeFileSync(path.join(root, rel), text);
    }
    return root;
  }

  it("refuses a plain-named link to a hidden credential file", async () => {
    const root = site({ ".env": "TOKEN=abc" });
    symlinkSync(".env", path.join(root, "notes.txt"));
    expect(await resolveServedFile(root, "/notes.txt")).toBeNull();
  });

  it("refuses credential files that are not hidden", async () => {
    const root = site({ id_rsa: "k", "credentials.json": "{}", "cert.pem": "c", "ok.txt": "ok" });
    for (const name of ["/id_rsa", "/credentials.json", "/cert.pem"]) {
      expect(await resolveServedFile(root, name), name).toBeNull();
    }
    expect(await resolveServedFile(root, "/ok.txt")).not.toBeNull();
  });

  it("refuses a link into a key store folder and keeps templates open", async () => {
    const root = site({ "keys/.ssh/a": "k", "credentials.example.json": "{}" });
    symlinkSync("keys/.ssh/a", path.join(root, "a.txt"));
    expect(await resolveServedFile(root, "/a.txt")).toBeNull();
    expect(await resolveServedFile(root, "/credentials.example.json")).not.toBeNull();
  });

  it("serves a pnpm-shaped link into a hidden store but not a link to .env or a key", async () => {
    const root = site({
      "node_modules/.pnpm/react@1/node_modules/react/index.js": "x",
      ".env": "T=1",
      ".git/config": "[remote]",
      "keys/.ssh/id_rsa": "k"
    });
    symlinkSync(".git/config", path.join(root, "git.txt"));
    symlinkSync(".pnpm/react@1/node_modules/react", path.join(root, "node_modules", "react"));
    symlinkSync("keys/.ssh/id_rsa", path.join(root, "k.txt"));
    symlinkSync(".env", path.join(root, "notes.txt"));
    expect(await resolveServedFile(root, "/node_modules/react/index.js")).not.toBeNull();
    expect(
      await resolveServedFile(root, "/node_modules/.pnpm/react@1/node_modules/react/index.js")
    ).toBeNull();
    expect(await resolveServedFile(root, "/notes.txt")).toBeNull();
    expect(await resolveServedFile(root, "/k.txt")).toBeNull();
    expect(await resolveServedFile(root, "/git.txt")).toBeNull();
  });

  it("names a credential refusal in the response and keeps a missing file a plain 404", async () => {
    const root = site({ "credentials.json": "{}" });
    const server = await startStaticServer(root);
    try {
      const refused = await fetch(`${server.origin}/credentials.json`);
      expect(refused.status).toBe(404);
      expect(await refused.text()).toContain("credential");
      const missing = await fetch(`${server.origin}/nope.txt`);
      expect(missing.status).toBe(404);
      expect(await missing.text()).toBe("Not found");
    } finally {
      await server.close();
    }
  });
});

describe("loopback request guard", () => {
  it("turns away cross-site and same-site fetches, admits typed, same-origin and header-less ones", () => {
    const host = "127.0.0.1:4100";
    expect(loopbackRequestRefusal({ host, "sec-fetch-site": "cross-site" }, 4100)).toBe("site");
    expect(loopbackRequestRefusal({ host, "sec-fetch-site": "same-site" }, 4100)).toBe("site");
    expect(loopbackRequestRefusal({ host, "sec-fetch-site": "none" }, 4100)).toBeNull();
    expect(loopbackRequestRefusal({ host, "sec-fetch-site": "same-origin" }, 4100)).toBeNull();
    expect(loopbackRequestRefusal({ host }, 4100)).toBeNull();
    expect(loopbackRequestRefusal({ host: "evil.example:4100" }, 4100)).toBe("host");
  });

  it("answers a cross-site fetch 403, sets CORP, and hides a closed link target as a plain 404", async () => {
    const root = makeTempDirSync("mokun-serve-guard-");
    writeFileSync(path.join(root, "ok.js"), "var x=1");
    mkdirSync(path.join(root, "keys"));
    writeFileSync(path.join(root, "keys", "id_rsa"), "secret");
    symlinkSync("keys/id_rsa", path.join(root, "k.txt"));
    const server = await startStaticServer(root);
    try {
      const cross = await fetch(`${server.origin}/ok.js`, {
        headers: { "sec-fetch-site": "cross-site" }
      });
      expect(cross.status).toBe(403);
      const ok = await fetch(`${server.origin}/ok.js`, {
        headers: { "sec-fetch-site": "same-origin" }
      });
      expect(ok.status).toBe(200);
      expect(ok.headers.get("cross-origin-resource-policy")).toBe("same-origin");
      const link = await fetch(`${server.origin}/k.txt`);
      expect(link.status).toBe(404);
      expect(await link.text()).toBe("Not found");
    } finally {
      await server.close();
    }
  });
});

describe("isServedSource", () => {
  let root = "";

  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
    root = "";
  });

  async function project(manifest: boolean, files: string[]): Promise<string> {
    root = await makeTempDir("mokun-served-");
    if (manifest) await writeFile(path.join(root, "package.json"), "{}\n", "utf8");
    for (const rel of files) {
      await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
      await writeFile(path.join(root, rel), "<html></html>\n", "utf8");
    }
    return root;
  }

  it("is a page of a project with a manifest that no entry discovery would find", async () => {
    const ws = await project(true, ["templates/app/page.html", "index.html", "web/index.html"]);
    expect(isServedSource(ws, "templates/app/page.html")).toBe(true);
    expect(isServedSource(ws, path.join(ws, "templates/app/page.html"))).toBe(true);
    expect(isServedSource(ws, "index.html")).toBe(false);
    expect(isServedSource(ws, "web/index.html")).toBe(false);
    expect(isServedSource(ws, "src/app.ts")).toBe(false);
  });

  it("is an entry that asks the project's own server for its files", async () => {
    const ws = await project(true, []);
    const page = '<script type="module" src="/main.js"></script>';
    await mkdir(path.join(ws, "web"));
    await writeFile(path.join(ws, "web/index.html"), page, "utf8");
    expect(isServedSource(ws, "web/index.html")).toBe(false);

    const scripts = JSON.stringify({ scripts: { dev: "bun --watch server/main.ts" } });
    await writeFile(path.join(ws, "package.json"), scripts, "utf8");
    expect(isServedSource(ws, "web/index.html")).toBe(true);
    expect(await detectHtmlEntry(ws)).toBeNull();

    await writeFile(path.join(ws, "web/main.js"), "export {};\n", "utf8");
    expect(isServedSource(ws, "web/index.html")).toBe(false);
    expect((await detectHtmlEntry(ws))?.htmlPath).toBe("web/index.html");
  });

  it("is never true without a manifest", async () => {
    const ws = await project(false, ["templates/app/page.html"]);
    expect(isServedSource(ws, "templates/app/page.html")).toBe(false);
  });

  it("still serves a file the caller names explicitly: only automatic checks skip it", async () => {
    const ws = await project(true, ["templates/app/page.html", "index.html"]);
    expect((await detectHtmlEntry(ws, "templates/app/page.html"))?.htmlPath).toBe(
      "templates/app/page.html"
    );
    expect((await detectHtmlEntry(ws, "index.html"))?.htmlPath).toBe("index.html");
    const plain = await project(false, ["docs/demo.html"]);
    expect((await detectHtmlEntry(plain, "docs/demo.html"))?.htmlPath).toBe("docs/demo.html");
  });
});

describe("malformed percent escapes", () => {
  it("answers 400 from the server and no path from a file URL, instead of throwing", async () => {
    const root = await makeTempDir("mokun-static-400-");
    const server = await startStaticServer(root);
    try {
      expect((await fetch(`${server.origin}/%E0%A4%A`)).status).toBe(400);
    } finally {
      await server.close();
    }
    expect(tryWorkspaceHtmlPathFromFileUrl(root, "file:///%E0%A4%A.html")).toBeNull();
  });
});
