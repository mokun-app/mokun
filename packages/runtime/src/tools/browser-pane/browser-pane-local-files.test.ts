import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import {
  BrowserPaneLocalFiles,
  localFilePathOf,
  resolvePaneTarget,
  userLocalFileTarget
} from "./browser-pane-local-files.js";
import { resolveServedFile } from "../workspace/workspace-static-server.js";
import { grantedLocalFileResolver } from "../definitions/handlers/workbench-tool-handlers.js";

async function site(): Promise<{ root: string; outside: string }> {
  const base = await makeTempDir("mokun-pane-files-");
  const root = path.join(base, "site");
  const outside = path.join(base, "outside");
  await mkdir(path.join(root, "media"), { recursive: true });
  await mkdir(outside, { recursive: true });
  await writeFile(path.join(root, "page.html"), '<img src="media/a.png" alt="a"><h1>Hi</h1>');
  await writeFile(path.join(root, "media", "a.png"), "png");
  await writeFile(path.join(root, ".env"), "SECRET=1");
  await writeFile(path.join(outside, "id_rsa"), "key");
  await symlink(path.join(outside, "id_rsa"), path.join(root, "link"));
  return { root, outside };
}

describe("browser pane local files", () => {
  const servers: BrowserPaneLocalFiles[] = [];
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((files) => files.close()));
  });

  it("reads file:// URLs and absolute paths as local files, web URLs not", () => {
    expect(localFilePathOf("file:///tmp/a%20b.html")).toBe("/tmp/a b.html");
    expect(localFilePathOf("/tmp/x.html")).toBe("/tmp/x.html");
    expect(localFilePathOf("https://example.com/x")).toBeNull();
    expect(localFilePathOf("//example.com/x")).toBeNull();
  });

  it("serves only inside the root: no hidden segments, no symlink escape", async () => {
    const { root } = await site();
    expect(await resolveServedFile(root, "/media/a.png")).toBe(
      path.join(await import("node:fs/promises").then((fs) => fs.realpath(root)), "media", "a.png")
    );
    expect(await resolveServedFile(root, "/.env")).toBeNull();
    expect(await resolveServedFile(root, "/../outside/id_rsa")).toBeNull();
    expect(await resolveServedFile(root, "/%2e%2e/outside/id_rsa")).toBeNull();
    expect(await resolveServedFile(root, "/link")).toBeNull();
  });

  it("serves a page with its resources and shows the file:// address", async () => {
    const { root } = await site();
    const files = new BrowserPaneLocalFiles();
    servers.push(files);
    const url = await files.urlFor({ path: path.join(root, "page.html"), root });
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/page\.html$/);
    expect(await (await fetch(url)).text()).toContain("<h1>Hi</h1>");
    expect((await fetch(new URL("media/a.png", url))).status).toBe(200);
    expect((await fetch(new URL("/.env", url))).status).toBe(404);
    expect(files.displayUrl(url)).toBe(`file://${path.join(root, "page.html")}`);
    expect(files.displayUrl("https://example.com/")).toBe("https://example.com/");
  });

  it("lets the agent open only files in the workspace or a granted folder", async () => {
    const { root, outside } = await site();
    const resolve = grantedLocalFileResolver(root, []);
    expect(resolve(path.join(root, "page.html"))).toEqual({
      path: path.join(root, "page.html"),
      root: path.resolve(root)
    });
    expect(resolve(path.join(outside, "id_rsa"))).toBeNull();
    expect(resolve(path.join(root, "missing.html"))).toBeNull();
  });

  it("lets the user open any existing file, with resources from its folder", async () => {
    const { outside } = await site();
    expect(await userLocalFileTarget(path.join(outside, "id_rsa"))).toEqual({
      path: path.join(outside, "id_rsa"),
      root: outside
    });
    expect(await userLocalFileTarget(outside)).toBeNull();
  });
});

describe("resolvePaneTarget and credential files", () => {
  it("refuses an agent file: URL naming a credential file", async () => {
    const localFiles = new BrowserPaneLocalFiles();
    const resolver = (requested: string) => ({ path: requested, root: path.dirname(requested) });
    const result = await resolvePaneTarget(
      "file:///work/proj/id_rsa",
      "agent",
      resolver,
      localFiles
    );
    expect(result.ok).toBe(false);
    await localFiles.close();
  });
});
