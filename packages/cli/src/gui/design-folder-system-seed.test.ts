import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

import { createChatProject, updateChatProject } from "./chat-project-admin.js";
import { createDesignFolder } from "./design-folders.js";

const dirs: string[] = [];

function tempDir(): string {
  const dir = makeTempDirSync("mokun-design-seed-");
  dirs.push(dir);
  return dir;
}

function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

const EXAMPLE = `<!doctype html><html><head><title>Launch</title>
<style>@layer defaults { :root { --accent: #c96442; } } a { color: var(--accent); }</style>
</head><body><a>go</a></body></html>`;

/** A pack with one website template and two systems that differ in their accent. */
function stagePack(): string {
  const dir = tempDir();
  write(
    path.join(dir, "index.json"),
    JSON.stringify({
      outputTypes: { website: { skill: "design-website" } },
      templates: [
        {
          id: "launch",
          outputType: "website",
          skill: "design-website",
          guide: "templates/launch/GUIDE.md",
          example: "templates/launch/example.html"
        }
      ],
      designSystems: [{ id: "quartz" }, { id: "basalt" }]
    })
  );
  write(path.join(dir, "skills", "design-website", "templates", "launch", "example.html"), EXAMPLE);
  write(path.join(dir, "skills", "design-website", "templates", "launch", "GUIDE.md"), "# g");
  for (const [id, accent] of [
    ["quartz", "#123456"],
    ["basalt", "#654321"]
  ] as const) {
    write(path.join(dir, "design-systems", id, "DESIGN.md"), `# ${id}\n`);
    write(path.join(dir, "design-systems", id, "tokens.css"), `:root{--accent:${accent}}`);
  }
  return dir;
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function seededPage(root: string, sessionId: string): string {
  return path.join(root, "chats", sessionId, "artifacts", "launch");
}

describe("a template seeded into a design with a system", () => {
  it("links the system the design ends up with, a folder's included", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const folder = createDesignFolder(configDir, { name: "Brand", designSystem: "quartz" }).folder!;

    const design = createChatProject(configDir, {
      name: "Landing",
      design: { outputType: "website", template: "launch", folderId: folder.id }
    });
    const record = JSON.parse(
      readFileSync(path.join(design.workspaceRoot, ".mokun-chat-project.json"), "utf8")
    ) as { seedSessionId: string };
    const page = seededPage(design.workspaceRoot, record.seedSessionId);

    expect(readFileSync(path.join(page, "launch.html"), "utf8")).toContain(
      '<link rel="stylesheet" href="design-system/tokens.css">\n<style>'
    );
    expect(readFileSync(path.join(page, "design-system", "tokens.css"), "utf8")).toContain(
      "#123456"
    );
  });

  it("gives the seeded page the new system's files when the design picks another", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", stagePack());
    const configDir = tempDir();
    const design = createChatProject(configDir, {
      name: "Landing",
      design: { outputType: "website", template: "launch", designSystem: "quartz" }
    });
    const record = JSON.parse(
      readFileSync(path.join(design.workspaceRoot, ".mokun-chat-project.json"), "utf8")
    ) as { seedSessionId: string };
    const copy = path.join(
      seededPage(design.workspaceRoot, record.seedSessionId),
      "design-system",
      "tokens.css"
    );
    expect(existsSync(copy)).toBe(true);

    updateChatProject(configDir, {
      id: design.id,
      design: { outputType: "website", designSystem: "basalt" }
    });

    expect(readFileSync(copy, "utf8")).toContain("#654321");
  });
});
