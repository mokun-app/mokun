import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { resolveTargetUrl } from "./verify-target.js";

describe("resolveTargetUrl", () => {
  it("names the target group when nothing was passed and no index.html exists", async () => {
    const root = await makeTempDir("mokun-verify-target-");

    const target = await resolveTargetUrl(root, {});

    expect(target.ok).toBe(false);
    expect(!target.ok && target.summary).toContain(
      "workspace_browser_verify requires `url` or `html_path`"
    );
  });

  it("still serves an auto-detected index.html when no target was passed", async () => {
    const root = await makeTempDir("mokun-verify-target-");
    await writeFile(path.join(root, "index.html"), "<!doctype html><title>Demo</title>", "utf8");

    const target = await resolveTargetUrl(root, {});

    try {
      expect(target).toMatchObject({ ok: true, htmlPath: "index.html" });
    } finally {
      if (target.ok) await target.ephemeralServer?.close();
    }
  });

  it("passes an explicit http URL through", async () => {
    const root = await makeTempDir("mokun-verify-target-");

    await expect(resolveTargetUrl(root, { url: "http://localhost:5173" })).resolves.toMatchObject({
      ok: true,
      url: "http://localhost:5173",
      ephemeralServer: null
    });
  });

  it("serves a workspace page passed as a bare path in `url`", async () => {
    const root = await makeTempDir("mokun-verify-target-");
    const page = path.join(root, "artifacts", "settings", "settings.html");
    await mkdir(path.dirname(page), { recursive: true });
    await writeFile(page, "<!doctype html><title>Einstellungen</title>", "utf8");

    for (const url of ["artifacts/settings/settings.html", page]) {
      const target = await resolveTargetUrl(root, { url });
      try {
        expect(target).toMatchObject({ ok: true, htmlPath: "artifacts/settings/settings.html" });
        expect(target.ok && target.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\//);
      } finally {
        if (target.ok) await target.ephemeralServer?.close();
      }
    }
  });

  it("records the files the static server answered, and none for a dev-server URL", async () => {
    const root = await makeTempDir("mokun-verify-target-");
    await writeFile(path.join(root, "a.html"), "<!doctype html><script src=a.js></script>");
    await writeFile(path.join(root, "a.js"), "1");
    await writeFile(path.join(root, "b.js"), "2");

    const target = await resolveTargetUrl(root, { htmlPath: "a.html" });
    try {
      if (!target.ok) throw new Error(target.summary);
      await fetch(target.url);
      await fetch(new URL("a.js", target.url));
      await fetch(new URL("missing.js", target.url));
      expect([...(target.servedFiles ?? [])].map((file) => path.basename(file)).sort()).toEqual([
        "a.html",
        "a.js"
      ]);
    } finally {
      if (target.ok) await target.ephemeralServer?.close();
    }

    const dev = await resolveTargetUrl(root, { url: "http://localhost:5173" });
    expect(dev.ok && dev.servedFiles).toBeFalsy();
  });
});
