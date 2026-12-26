/**
 * What crosses the page's border against real Chromium: files the page
 * downloads, files the agent uploads, the agent's answer to a page dialog, an
 * HTTP Basic sign-in only the user gives, and the page printed as a PDF. The
 * pages and files are invented.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { link, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { handleBrowserPaneTool } from "../definitions/handlers/browser-pane-tool-handlers.js";
import { grantedLocalFileResolver } from "../definitions/handlers/workbench-tool-handlers.js";
import { BrowserPaneHost } from "./browser-pane-host.js";

vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const PAGE = `<title>Desk</title>
<a id="plain" href="/report.txt" download>Get report</a>
<a id="again" href="/report.txt" download>Get report again</a>
<a id="export" href="/export">Export</a>
<input id="direct" type="file" multiple>
<input id="hidden-upload" type="file" style="display:none">
<button id="choose" onclick="document.getElementById('hidden-upload').click()">Choose file</button>
<output id="names"></output>
<button id="ask" onclick="document.title = confirm('Delete the draft?') ? 'deleted' : 'kept'">Delete</button>
<button id="name" onclick="document.title = 'hi ' + prompt('Your name?', 'anon')">Name</button>
<script>
for (const id of ["direct", "hidden-upload"]) {
  document.getElementById(id).addEventListener("change", (e) => {
    document.getElementById("names").textContent = [...e.target.files].map((f) => f.name).join(",");
  });
}
</script>`;

let host: BrowserPaneHost | null = null;
const servers: Server[] = [];

afterEach(async () => {
  await host?.dispose();
  host = null;
  await Promise.all(
    servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve())))
  );
});

async function listen(server: Server): Promise<string> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

interface Setup {
  base: string;
  root: string;
  downloads: string;
  deps: { workspaceRoot: string; resolveLocalFile: ReturnType<typeof grantedLocalFileResolver> };
}

async function open(): Promise<Setup> {
  const root = await makeTempDir("mokun-handoff-");
  const downloads = path.join(root, "uploads");
  const base = await listen(
    createServer((req, res) => {
      if (req.url === "/export") {
        res.writeHead(200, {
          "content-type": "text/csv",
          "content-disposition": 'attachment; filename="../../export.csv"'
        });
        res.end("a,b\n1,2\n");
        return;
      }
      if (req.url === "/report.txt") {
        res.writeHead(200, {
          "content-type": "application/octet-stream",
          "content-disposition": 'attachment; filename="report.txt"'
        });
        res.end("quarterly numbers");
        return;
      }
      res.writeHead(200, { "content-type": "text/html" });
      res.end(PAGE);
    })
  );
  host = new BrowserPaneHost({
    resolveHost: async () => ["93.184.216.34"],
    downloadFolder: () => ({ dir: downloads, base: root })
  });
  expect((await host.navigate(`${base}/`, "agent")).ok).toBe(true);
  return {
    base,
    root,
    downloads,
    deps: { workspaceRoot: root, resolveLocalFile: grantedLocalFileResolver(root, []) }
  };
}

async function call(setup: Setup, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const raw = await handleBrowserPaneTool("browser", args, host!, setup.deps);
  return JSON.parse((raw ?? "{}").split("\n", 1)[0]!) as Record<string, unknown>;
}

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("page border (Chromium)", () => {
  it("saves a download into the chat folder, names it in the answer and never replaces a file", async () => {
    if (!(await loadPlaywrightModule())) return;
    const setup = await open();
    const first = await call(setup, { action: "click", target: { selector: "#plain" } });
    expect(first.downloads).toEqual([
      { name: "report.txt", path: path.join("uploads", "report.txt"), state: "done" }
    ]);
    expect(await readFile(path.join(setup.downloads, "report.txt"), "utf8")).toBe(
      "quarterly numbers"
    );
    const second = await call(setup, { action: "click", target: { selector: "#again" } });
    expect(second.downloads).toEqual([
      { name: "report (2).txt", path: path.join("uploads", "report (2).txt"), state: "done" }
    ]);
    const navigated = await call(setup, { action: "click", target: { selector: "#export" } });
    // Whatever name the page suggests, the file stays one plain file inside the folder.
    const [saved] = navigated.downloads as Array<{ name: string; path: string; state: string }>;
    expect(saved).toMatchObject({ state: "done", name: expect.stringMatching(/export\.csv$/) });
    expect(path.dirname(saved!.path)).toBe("uploads");
    expect(await readFile(path.join(setup.root, saved!.path), "utf8")).toBe("a,b\n1,2\n");
    expect(navigated.url).toBe(setup.base + "/");
    const listed = await call(setup, { action: "downloads" });
    expect(listed.count).toBe(3);
    expect(host!.state()?.downloads?.map((entry) => entry.state)).toEqual(["done", "done", "done"]);
    expect(host!.state()?.downloads?.[0]?.path).toBe(path.join(setup.downloads, "report.txt"));
  }, 40_000);

  it("uploads to a file input and to an open file chooser, and refuses what must not leave", async () => {
    if (!(await loadPlaywrightModule())) return;
    const setup = await open();
    await writeFile(path.join(setup.root, "notes.txt"), "plain notes");
    await writeFile(path.join(setup.root, "second.txt"), "more");
    const direct = await call(setup, {
      action: "upload",
      target: { selector: "#direct" },
      files: ["notes.txt", "second.txt"]
    });
    expect(direct.success).toBe(true);
    expect(await host!.agent.readText()).toMatchObject({
      text: expect.stringContaining("notes.txt,second.txt")
    });

    const noChooser = await call(setup, { action: "upload", files: ["notes.txt"] });
    expect(noChooser.success).toBe(false);
    expect(noChooser.error).toMatch(/No file chooser is open/);
    await call(setup, { action: "click", target: { selector: "#choose" } });
    expect(host!.state()?.prompt?.kind).toBe("file");
    const viaChooser = await call(setup, { action: "upload", files: ["notes.txt"] });
    expect(viaChooser.success).toBe(true);
    expect(await host!.agent.readText()).toMatchObject({
      text: expect.stringContaining("notes.txt")
    });

    await writeFile(path.join(setup.root, ".env"), "TOKEN=abc");
    await mkdir(path.join(setup.root, ".ssh"));
    await writeFile(path.join(setup.root, ".ssh", "id_ed25519"), "key");
    for (const refused of [".env", ".ssh/id_ed25519", "deploy.pem"]) {
      await writeFile(path.join(setup.root, "deploy.pem"), "cert");
      const answer = await call(setup, {
        action: "upload",
        target: { selector: "#direct" },
        files: [refused]
      });
      expect(answer.success).toBe(false);
      expect(answer.error).toMatch(/holds credentials/);
    }
    await link(path.join(setup.root, "notes.txt"), path.join(setup.root, "notes-copy.txt"));
    const linked = await call(setup, {
      action: "upload",
      target: { selector: "#direct" },
      files: ["notes-copy.txt"]
    });
    expect(linked.error).toMatch(/several hard links/);
    const outside = await call(setup, {
      action: "upload",
      target: { selector: "#direct" },
      files: ["/etc/hosts"]
    });
    expect(outside.error).toMatch(/not a file in the workspace/);
    await writeFile(path.join(setup.root, "big.bin"), Buffer.alloc(10 * 1024 * 1024 + 1));
    const big = await call(setup, {
      action: "upload",
      target: { selector: "#direct" },
      files: ["big.bin"]
    });
    expect(big.error).toMatch(/at most 10 MB/);
  }, 60_000);

  it("answers a page dialog for the agent and holds every other action until then", async () => {
    if (!(await loadPlaywrightModule())) return;
    const setup = await open();
    const asked = await call(setup, { action: "click", target: { selector: "#ask" } });
    expect(asked.waitingOnUser).toMatch(/confirm dialog.*Delete the draft\?/);
    const held = await call(setup, { action: "read_text" });
    expect(held.success).toBe(false);
    expect(held.url).toContain("127.0.0.1");
    expect(await call(setup, { action: "dialog" })).toMatchObject({ success: false });
    const answered = await call(setup, { action: "dialog", value: "dismiss" });
    expect(answered.success).toBe(true);
    expect(answered.title).toBe("kept");
    expect(await call(setup, { action: "dialog", value: "accept" })).toMatchObject({
      success: false,
      error: "No page dialog is open."
    });

    await call(setup, { action: "click", target: { selector: "#name" } });
    const named = await call(setup, { action: "dialog", value: "accept", text: "Mira" });
    expect(named.title).toBe("hi Mira");
  }, 40_000);

  it("prints the page as a PDF into the screenshot directory", async () => {
    if (!(await loadPlaywrightModule())) return;
    const setup = await open();
    const printed = await call(setup, { action: "pdf" });
    expect(printed.success).toBe(true);
    const file = path.join(setup.root, String(printed.pdf_path));
    expect(printed.pdf_path).toMatch(/^\.mokun[\\/]verify-screenshots[\\/]verify-\d+\.pdf$/);
    expect((await readFile(file)).subarray(0, 4).toString()).toBe("%PDF");
    expect((await stat(file)).mode & 0o777).toBe(0o600);

    await host!.interactions.emulate({ preset: "mobile" });
    const emulated = await call(setup, { action: "pdf" });
    expect(emulated.success).toBe(true);
  }, 40_000);

  it("asks the user to sign in to a Basic challenge and sends the credential to its origin only", async () => {
    if (!(await loadPlaywrightModule())) return;
    const seen: Array<{ url: string; auth: string | undefined }> = [];
    const other = await listen(
      createServer((req, res) => {
        seen.push({ url: `other${req.url}`, auth: req.headers.authorization });
        res.writeHead(200, { "access-control-allow-origin": "*", "content-type": "text/plain" });
        res.end("elsewhere");
      })
    );
    const base = await listen(
      createServer((req, res) => {
        seen.push({ url: req.url ?? "", auth: req.headers.authorization });
        const expected = `Basic ${Buffer.from("mira:s3cret-pw").toString("base64")}`;
        if (req.headers.authorization !== expected) {
          res.writeHead(401, { "www-authenticate": 'Basic realm="Staff area"' });
          res.end("denied");
          return;
        }
        if (req.url === "/api") {
          res.writeHead(200, { "content-type": "text/plain" });
          res.end("api-ok");
          return;
        }
        res.writeHead(200, { "content-type": "text/html" });
        res.end(
          `<title>inside</title><script>fetch("/api").then((r) => r.text()).then((t) => { document.title = t; });
          fetch(${JSON.stringify(other)} + "/probe").catch(() => {});</script>`
        );
      })
    );
    host = new BrowserPaneHost({ resolveHost: async () => ["93.184.216.34"] });
    const opened = await host.navigate(`${base}/`, "agent");
    expect(opened.ok).toBe(true);
    await vi.waitFor(() => expect(host!.state()?.prompt?.kind).toBe("auth"), { timeout: 10_000 });
    const prompt = host.state()!.prompt!;
    expect(prompt).toMatchObject({ kind: "auth", realm: "Staff area" });

    const setup: Setup = {
      base,
      root: "",
      downloads: "",
      deps: { workspaceRoot: "", resolveLocalFile: grantedLocalFileResolver("/", []) }
    };
    const byAgent = await call(setup, { action: "dialog", value: "accept" });
    expect(byAgent.success).toBe(false);
    expect(host.state()?.prompt?.kind).toBe("auth");

    const answered = await host.answerPrompt(prompt.id, {
      accept: true,
      username: "mira",
      password: "s3cret-pw"
    });
    expect(answered.ok).toBe(true);
    await vi.waitFor(async () => expect((await host!.agent.snapshot()).title).toBe("api-ok"), {
      timeout: 15_000
    });
    expect(JSON.stringify(host.state())).not.toContain("s3cret-pw");
    expect(
      seen.filter((entry) => entry.url.startsWith("other")).map((entry) => entry.auth)
    ).not.toContain(expect.stringContaining("Basic"));
    expect(seen.some((entry) => entry.url === "/" && entry.auth?.startsWith("Basic "))).toBe(true);

    await host.close();
    await host.navigate(`${base}/`, "agent");
    await vi.waitFor(() => expect(host!.state()?.prompt?.kind).toBe("auth"), { timeout: 10_000 });
  }, 60_000);
});
