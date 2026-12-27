import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

import { strFromU8, unzipSync } from "fflate";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { northwindTemplate } from "../design/fixtures/office/northwind-template.js";
import { disposeAllWarmBrowsers } from "../tools/browser-verify/warm-session.js";
import { noteTextHeader, serveArtifactExport } from "./artifact-export-route.js";
import { soundNotePhrases } from "../tools/artifact/artifact-export-note-text.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

afterAll(async () => {
  await disposeAllWarmBrowsers();
});

const SESSION = "11111111-2222-4333-8444-555555555555";

describe("the export note header", () => {
  it("carries the sentences of the caller's language as ASCII", () => {
    const header = noteTextHeader(soundNotePhrases(["failed"]), "de")["X-Mokun-Export-Note-Text"]!;
    expect(header).toMatch(/^[\x21-\x7e]+$/);
    expect(decodeURIComponent(header)).toBe(
      "Das Video hat keinen Ton: Der Ton der Seite konnte nicht erzeugt werden."
    );
    expect(noteTextHeader([], "de")).toEqual({});
    expect(noteTextHeader(undefined, "de")).toEqual({});
  });
});

describe("serveArtifactExport", () => {
  let root: string;
  let server: Server;
  let base: string;

  const write = (rel: string, content: string | Buffer) => {
    const abs = path.join(root, "chats", SESSION, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  };

  beforeEach(async () => {
    root = realpathSync(makeTempDirSync("artifact-export-route-"));
    server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      void serveArtifactExport(
        { resolveChatProjectRoots: () => [root] },
        url.pathname,
        Object.fromEntries(url.searchParams),
        res
      );
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    base = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  });

  afterEach(() => {
    server.close();
  });

  const zipOf = async (ref: string) => {
    const res = await fetch(`${base}/api/artifacts/${SESSION}/${ref}?export=zip`);
    return {
      res,
      files: res.status === 200 ? unzipSync(new Uint8Array(await res.arrayBuffer())) : {}
    };
  };

  it("zips a page that sits directly in artifacts/ with the local files it references", async () => {
    write(
      "artifacts/landing.html",
      `<link rel="stylesheet" href="css/site.css"><script src="app.js"></script>
       <img src="img/logo.png"><img src="https://cdn.example/x.png"><div style="background:url('img/bg.png')"></div>`
    );
    write(
      "artifacts/css/site.css",
      '@font-face{src:url(../fonts/a.woff2)} body{background:url("../img/bg.png")}'
    );
    write("artifacts/app.js", "console.log(1)");
    write("artifacts/img/logo.png", "png");
    write("artifacts/img/bg.png", "bg");
    write("artifacts/fonts/a.woff2", "font");
    write("artifacts/other-page.html", "<h1>not referenced</h1>");
    write("artifacts/.secret", "hidden");
    const { res, files } = await zipOf("artifacts/landing.html");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toContain('filename="landing.zip"');
    expect(Object.keys(files).sort()).toEqual([
      "landing/app.js",
      "landing/css/site.css",
      "landing/fonts/a.woff2",
      "landing/img/bg.png",
      "landing/img/logo.png",
      "landing/landing.html"
    ]);
  });

  it("keeps references that leave the chat area or point at hidden files out of the archive", async () => {
    write(
      "artifacts/page.html",
      `<img src="../../../outside.png"><img src=".hidden/a.png"><img src="/etc/hosts">`
    );
    writeFileSync(path.join(root, "outside.png"), "x");
    write("artifacts/.hidden/a.png", "x");
    const { res, files } = await zipOf("artifacts/page.html");
    expect(res.status).toBe(200);
    expect(Object.keys(files)).toEqual(["page/page.html"]);
  });

  it("zips a page in its artifact folder as the folder", async () => {
    write("artifacts/site/index.html", "<h1>x</h1>");
    write("artifacts/site/style.css", "a{}");
    const { res, files } = await zipOf("artifacts/site/index.html");
    expect(res.status).toBe(200);
    expect(Object.keys(files).sort()).toEqual(["site/index.html", "site/style.css"]);
  });

  it("carries an inert policy and nosniff on downloads and JSON answers", async () => {
    write("artifacts/p.html", "<h1>x</h1>");
    const { res } = await zipOf("artifacts/p.html");
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const html = await fetch(`${base}/api/artifacts/${SESSION}/artifacts/p.html?export=html`);
    expect(html.status).toBe(200);
    expect(html.headers.get("content-disposition")).toContain("attachment");
    expect(html.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    const missing = await fetch(`${base}/api/artifacts/${SESSION}/artifacts/none.html?export=zip`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
  });

  it("exports a page of the session's preview roots from its own folder, stills only", async () => {
    const workspace = realpathSync(makeTempDirSync("artifact-export-fs-"));
    const page = path.join(workspace, ".mokun", "mockups", "home.html");
    mkdirSync(path.dirname(page), { recursive: true });
    writeFileSync(page, "<title>Home</title><h1>x</h1>");
    writeFileSync(path.join(workspace, "secret.html"), "<h1>other</h1>");
    const scoped = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      void serveArtifactExport(
        {
          resolveChatProjectRoots: () => [],
          getPreviewRoots: () => [workspace],
          store: { getState: () => ({ sessionId: SESSION }) } as never
        },
        url.pathname,
        Object.fromEntries(url.searchParams),
        res
      );
    });
    await new Promise<void>((resolve) => scoped.listen(0, "127.0.0.1", resolve));
    const address = scoped.address();
    const origin = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
    const get = (abs: string, format: string) =>
      fetch(`${origin}/api/artifacts/${SESSION}/@fs${abs}?export=${format}`);
    try {
      const html = await get(page, "html");
      expect(html.status).toBe(200);
      expect(html.headers.get("content-disposition")).toContain("home");
      expect((await get(page, "zip")).status).toBe(400);
      expect((await get(page, "pptx")).status).toBe(400);
      expect((await get("/etc/hosts.html", "html")).status).toBe(404);
      expect(
        (await get(path.join(workspace, ".mokun", "x", "..", "..", "..", "x.html"), "html")).status
      ).toBe(404);
    } finally {
      scoped.close();
    }
  });

  it("refuses a non-HTML file", async () => {
    write("artifacts/data.csv", "a,b");
    const { res } = await zipOf("artifacts/data.csv");
    expect(res.status).toBe(415);
  });

  describe.skipIf(!chromiumAvailable())("pptx of a project with an Office template", () => {
    const DECK = `<!doctype html><body style="margin:0"><div data-deck>
      <section data-slide data-layout="Title Slide" style="height:1080px;background:#fdf6e3">
        <div data-layout-part style="position:absolute;left:0;top:0;width:300px;height:80px;background:#0b2545"></div>
        <h1 style="position:absolute;left:160px;top:200px;margin:0;font:700 72px Arial">Harbor</h1>
      </section>
      <section data-slide style="height:1080px"><h1 style="margin:0;font:700 72px Arial">Appendix</h1></section>
    </div></body>`;

    const exportPptx = async () => {
      write("artifacts/deck/index.html", DECK);
      const res = await fetch(
        `${base}/api/artifacts/${SESSION}/artifacts/deck/index.html?export=pptx`
      );
      return { res, files: unzipSync(new Uint8Array(await res.arrayBuffer())) };
    };

    it("builds on the template and reports it in the note", async () => {
      const dir = path.join(root, "design-system");
      mkdirSync(path.join(dir, "template"), { recursive: true });
      writeFileSync(path.join(dir, "template", "Northwind Sample.potx"), northwindTemplate());
      writeFileSync(
        path.join(dir, "office-template.json"),
        JSON.stringify({
          source: "template/Northwind Sample.potx",
          slideSize: { widthEmu: 12_192_000, heightEmu: 6_858_000 },
          layouts: [{ name: "Title Slide" }, { name: "Blank" }]
        })
      );
      const { res, files } = await exportPptx();
      expect(res.status).toBe(200);
      expect(res.headers.get("x-mokun-export-note")).toBe(
        "template=Northwind%20Sample.potx;template-layout-fallbacks=2"
      );
      expect(files["ppt/media/logo.png"]).toBeDefined();
      expect(strFromU8(files["ppt/slides/slide1.xml"]!)).toContain("Harbor");
      expect(strFromU8(files["ppt/slides/slide1.xml"]!)).not.toContain("<p:bg>");
    }, 120_000);

    it("stays a plain editable deck without one", async () => {
      const { res, files } = await exportPptx();
      expect(res.status).toBe(200);
      expect(res.headers.get("x-mokun-export-note")).toBeNull();
      expect(files["ppt/media/logo.png"]).toBeUndefined();
    }, 120_000);
  });
});
