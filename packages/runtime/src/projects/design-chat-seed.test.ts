import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { readLineage } from "../tools/artifact/artifact-lineage.js";
import { resetDesignPackCacheForTests } from "../design/design-pack.js";
import { seedDesignFromTemplate, seedDesignFromWorkspacePage } from "./design-chat-seed.js";

const SESSION = "35d76c35-ca04-4e06-b60e-e89c676d9476";

afterEach(() => resetDesignPackCacheForTests());

function write(file: string, content: string | Buffer): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

const PAGE = `<!doctype html><title>Pitch night</title>
<script src="vendor/a.js"></script>
<script src="vendor/clip/lib/b.js?v=2"></script>
<script src="vendor/missing.js"></script>
<script src="vendor/../../escape.js"></script>
<link href="vendor/own.css" rel="stylesheet">
<img src="assets/x.png">`;

function fixturePack(templates?: unknown[]): { pack: string; skillRoot: string } {
  const pack = makeTempDirSync("design-pack-seed-");
  const skillRoot = path.join(pack, "skills", "design-deck");
  write(
    path.join(pack, "index.json"),
    JSON.stringify({
      outputTypes: { deck: { skill: "design-deck" } },
      templates: templates ?? [
        {
          id: "pitch",
          outputType: "deck",
          skill: "design-deck",
          guide: "templates/pitch/GUIDE.md",
          example: "templates/pitch/example.html"
        },
        { id: "bare", outputType: "deck", skill: "design-deck", guide: "templates/bare/GUIDE.md" }
      ]
    })
  );
  const folder = path.join(skillRoot, "templates", "pitch");
  write(path.join(folder, "example.html"), PAGE);
  write(path.join(folder, "GUIDE.md"), "# guide");
  write(path.join(folder, "assets", "x.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255]));
  write(path.join(folder, "vendor", "own.css"), "body{}");
  write(path.join(skillRoot, "references", "vendor", "a.js"), "a();");
  write(path.join(skillRoot, "clip", "lib", "b.js"), "b();");
  write(path.join(pack, "escape.js"), "must not travel");
  return { pack, skillRoot };
}

function seed(pack: string, templateId = "pitch") {
  const designRoot = makeTempDirSync("design-root-");
  const result = seedDesignFromTemplate({
    templateId,
    designRoot,
    designSessionId: SESSION,
    packDir: pack
  });
  return { result, artifacts: path.join(designRoot, "chats", SESSION, "artifacts") };
}

describe("seedDesignFromTemplate", () => {
  it("makes the example the first chat's page, with its assets and shared scripts beside it", () => {
    const { pack } = fixturePack();
    const { result, artifacts } = seed(pack);

    expect(result).toEqual({ title: "Pitch night", ref: "artifacts/pitch/pitch.html" });
    const folder = path.join(artifacts, "pitch");
    expect(readFileSync(path.join(folder, "pitch.html"), "utf8")).toBe(PAGE);
    expect([...readdirSync(folder)].sort()).toEqual(["assets", "pitch.html", "vendor"]);
    expect(readFileSync(path.join(folder, "assets", "x.png"))).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255])
    );
    expect(readFileSync(path.join(folder, "vendor", "a.js"), "utf8")).toBe("a();");
    expect(readFileSync(path.join(folder, "vendor", "clip", "lib", "b.js"), "utf8")).toBe("b();");
    // Already beside the page, so it is the template's own file.
    expect(readFileSync(path.join(folder, "vendor", "own.css"), "utf8")).toBe("body{}");
    expect(existsSync(path.join(folder, "vendor", "missing.js"))).toBe(false);
    expect(existsSync(path.join(folder, "GUIDE.md"))).toBe(false);
    expect(existsSync(path.join(artifacts, "escape.js"))).toBe(false);
    expect(existsSync(path.join(folder, "..", "..", "escape.js"))).toBe(false);
  });

  it("does not follow a vendor link that leaves the skill package", () => {
    const { pack, skillRoot } = fixturePack();
    const outside = makeTempDirSync("design-seed-outside-");
    write(path.join(outside, "stolen.js"), "stolen");
    symlinkSync(
      path.join(outside, "stolen.js"),
      path.join(skillRoot, "references", "vendor", "link.js")
    );
    write(
      path.join(skillRoot, "templates", "pitch", "example.html"),
      '<script src="vendor/link.js"></script>'
    );
    const { result, artifacts } = seed(pack);

    expect(result?.ref).toBe("artifacts/pitch/pitch.html");
    expect(existsSync(path.join(artifacts, "pitch", "vendor", "link.js"))).toBe(false);
  });

  it("seeds nothing for an unknown template, one without an example, or without a pack", () => {
    const { pack } = fixturePack();
    for (const id of ["ghost", "bare"]) {
      const { result, artifacts } = seed(pack, id);
      expect(result).toBeNull();
      expect(existsSync(artifacts)).toBe(false);
    }
    const designRoot = makeTempDirSync("design-root-");
    expect(
      seedDesignFromTemplate({
        templateId: "pitch",
        designRoot,
        designSessionId: SESSION,
        packDir: null
      })
    ).toBeNull();
  });

  it("leaves nothing behind when the template folder has no page", () => {
    const { pack, skillRoot } = fixturePack();
    write(path.join(skillRoot, "templates", "empty", "data.json"), "{}");
    write(
      path.join(pack, "index.json"),
      JSON.stringify({
        outputTypes: { deck: { skill: "design-deck" } },
        templates: [
          {
            id: "empty",
            outputType: "deck",
            skill: "design-deck",
            example: "templates/empty/example.html"
          }
        ]
      })
    );
    const { result, artifacts } = seed(pack, "empty");

    expect(result).toBeNull();
    expect(existsSync(path.join(artifacts, "empty"))).toBe(false);
  });

  describe("with a design system", () => {
    const LAYERED = `<!doctype html><html><head><title>Pitch night</title>
<style>@layer defaults { :root { --accent: #c96442; } } a { color: var(--accent); }</style>
</head><body><a>x</a></body></html>`;

    function systemRoot(files: Record<string, string>): string {
      const root = makeTempDirSync("design-seed-system-");
      write(path.join(root, "DESIGN.md"), "# Quartz");
      for (const [name, content] of Object.entries(files)) {
        write(path.join(root, "design-system", name), content);
      }
      return root;
    }

    function seedWith(root: string, pack: string) {
      return seedDesignFromTemplate({
        templateId: "pitch",
        designRoot: root,
        designSessionId: SESSION,
        packDir: pack,
        systemRoot: root
      });
    }

    it("links the system's stylesheet before the first style and puts its files beside the page", () => {
      const { pack, skillRoot } = fixturePack();
      write(path.join(skillRoot, "templates", "pitch", "example.html"), LAYERED);
      const root = systemRoot({
        "tokens.css":
          '@font-face{font-family:"Quartz";src:url("fonts/q.woff2")}:root{--accent:#123456}',
        "fonts/q.woff2": "font-bytes"
      });

      expect(seedWith(root, pack)?.ref).toBe("artifacts/pitch/pitch.html");
      const folder = path.join(root, "chats", SESSION, "artifacts", "pitch");
      const html = readFileSync(path.join(folder, "pitch.html"), "utf8");
      const link = '<link rel="stylesheet" href="design-system/tokens.css">';
      expect(html.indexOf(link)).toBeGreaterThan(html.indexOf("<head>"));
      expect(html.indexOf(link)).toBeLessThan(html.indexOf("<style>"));
      expect(readFileSync(path.join(folder, "design-system", "tokens.css"), "utf8")).toContain(
        "#123456"
      );
      expect(existsSync(path.join(folder, "design-system", "fonts", "q.woff2"))).toBe(true);
    });

    it("leaves the page alone for a system without a stylesheet or a medium that cannot link one", () => {
      const { pack, skillRoot } = fixturePack();
      write(path.join(skillRoot, "templates", "pitch", "example.html"), LAYERED);
      const bare = systemRoot({ "tokens.json": "{}" });
      seedWith(bare, pack);
      const page = path.join(bare, "chats", SESSION, "artifacts", "pitch", "pitch.html");
      expect(readFileSync(page, "utf8")).toBe(LAYERED);
      expect(existsSync(path.join(path.dirname(page), "design-system"))).toBe(false);

      const mail = fixturePack([
        {
          id: "pitch",
          outputType: "html_email",
          skill: "design-deck",
          example: "templates/pitch/example.html"
        }
      ]);
      write(path.join(mail.skillRoot, "templates", "pitch", "example.html"), LAYERED);
      const styled = systemRoot({ "tokens.css": ":root{--accent:#123456}" });
      seedWith(styled, mail.pack);
      const mailPage = path.join(styled, "chats", SESSION, "artifacts", "pitch", "pitch.html");
      expect(readFileSync(mailPage, "utf8")).toBe(LAYERED);
    });
  });
});

describe("seedDesignFromWorkspacePage", () => {
  function workspace(): { root: string; designRoot: string; artifacts: string } {
    const root = makeTempDirSync("design-seed-workspace-");
    const designRoot = makeTempDirSync("design-root-");
    return { root, designRoot, artifacts: path.join(designRoot, "chats", SESSION, "artifacts") };
  }
  const seedPage = (ws: { root: string; designRoot: string }, page: string) =>
    seedDesignFromWorkspacePage({
      workspaceRoot: ws.root,
      page,
      designProjectId: "design-1",
      designRoot: ws.designRoot,
      designSessionId: SESSION
    });

  it("copies the page with the local files it references, named after its folder", () => {
    const ws = workspace();
    write(
      path.join(ws.root, ".mokun", "mockups", "cart", "index.html"),
      '<title>Cart</title><link rel="stylesheet" href="css/cart.css"><img src="../../../secret.png">'
    );
    write(path.join(ws.root, ".mokun", "mockups", "cart", "css", "cart.css"), "body{}");
    write(path.join(ws.root, ".mokun", "mockups", "cart", "notes.txt"), "not referenced");
    write(path.join(ws.root, "secret.png"), "outside the page's folder");

    expect(seedPage(ws, ".mokun/mockups/cart/index.html")).toEqual({
      title: "Cart",
      ref: "artifacts/cart/index.html",
      source: {
        kind: "workspace",
        path: ws.root,
        ref: ".mokun/mockups/cart/index.html",
        title: "Cart"
      }
    });
    const folder = path.join(ws.artifacts, "cart");
    expect([...readdirSync(folder)].sort()).toEqual([".mokun", "css", "index.html"]);
    expect(readLineage(folder)).toMatchObject({
      source: { kind: "workspace", path: ws.root },
      target: { kind: "design", projectId: "design-1", ref: "artifacts/cart" }
    });
    expect(readFileSync(path.join(folder, "css", "cart.css"), "utf8")).toBe("body{}");
  });

  it("names a page that is not an index after the page", () => {
    const ws = workspace();
    write(path.join(ws.root, "docs", "pricing.html"), "<h1>Plans</h1>");

    expect(seedPage(ws, "docs/pricing.html")).toMatchObject({
      ref: "artifacts/pricing/pricing.html"
    });
    expect(existsSync(path.join(ws.artifacts, "pricing", "pricing.html"))).toBe(true);
  });

  it("refuses what is not an HTML page that lies inside the workspace", () => {
    const ws = workspace();
    const outside = makeTempDirSync("design-seed-outside-");
    write(path.join(outside, "secret.html"), "<p>secret</p>");
    write(path.join(ws.root, "a.txt"), "x");
    symlinkSync(path.join(outside, "secret.html"), path.join(ws.root, "link.html"));
    symlinkSync(outside, path.join(ws.root, "dir"));

    for (const page of [
      "a.txt",
      "ghost.html",
      "../secret.html",
      path.join(outside, "secret.html"),
      "link.html",
      "dir/secret.html",
      "dir"
    ]) {
      expect(() => seedPage(ws, page), page).toThrow();
    }
    expect(existsSync(ws.artifacts)).toBe(false);
  });
});
