import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { handleArtifactTool } from "./artifact-tool-handlers.js";

const SESSION = "35d76c35-ca04-4e06-b60e-e89c676d9476";
// A phone mockup: emoji in a chat bubble, no theme toggle, no localStorage.
const PAGE =
  '<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>App</title></head>' +
  '<body><div class="bubble">Sounds good 👍</div></body></html>';

function chatRoot(design: unknown): string {
  const project = makeTempDirSync("mokun-design-page-");
  const root = path.join(project, "chats", SESSION);
  mkdirSync(root, { recursive: true });
  writeFileSync(path.join(project, ".mokun-chat-project.json"), JSON.stringify({ design }));
  return root;
}

async function create(root: string, content = PAGE): Promise<Record<string, unknown>> {
  return write("create_artifact", root, content);
}

async function write(
  tool: "create_artifact" | "update_artifact",
  root: string,
  content: string
): Promise<Record<string, unknown>> {
  const raw = await handleArtifactTool(tool, root, { path: "artifacts/app/app.html", content });
  return JSON.parse(raw ?? "{}") as Record<string, unknown>;
}

async function validate(root: string): Promise<Record<string, unknown>> {
  const raw = await handleArtifactTool("validate_artifact", root, {
    path: "artifacts/app/app.html"
  });
  return JSON.parse(raw ?? "{}") as Record<string, unknown>;
}

function recordedMedium(root: string): unknown {
  const manifest = path.join(root, "artifacts/app/.mokun/app.html.artifact.json");
  return (JSON.parse(readFileSync(manifest, "utf8")) as { medium?: unknown }).medium;
}

const marked = (medium: string): string =>
  PAGE.replace("<html>", `<html data-mokun-medium="${medium}">`);

describe("design project pages", () => {
  it("are saved as written, without the app-page QA", async () => {
    const root = chatRoot({ outputType: "app_mockup" });
    const saved = await create(root);
    expect(saved.success).toBe(true);
    expect(saved.quality).toBeUndefined();
    expect(saved.needsFixes).toBe(false);
    expect(readFileSync(path.join(root, "artifacts/app/app.html"), "utf8")).toBe(PAGE);

    const validated = JSON.parse(
      (await handleArtifactTool("validate_artifact", root, { path: "artifacts/app/app.html" })) ??
        "{}"
    ) as Record<string, unknown>;
    expect(validated.valid).toBe(true);
    expect(validated.quality).toBeUndefined();
  });

  it("keep the app-page QA in a plain chat project", async () => {
    const saved = await create(chatRoot(null));
    expect(saved.quality).toBeDefined();
    expect(saved.needsFixes).toBe(true);
  });
});

describe("pages that declare their medium in a plain chat project", () => {
  it("are saved as written, without the app-page QA, and record the medium", async () => {
    const root = chatRoot(null);
    const saved = await create(root, marked("deck"));
    expect(saved.success).toBe(true);
    expect(saved.quality).toBeUndefined();
    expect(saved.needsFixes).toBe(false);
    expect(saved.autoFixes).toBeUndefined();
    expect(readFileSync(path.join(root, "artifacts/app/app.html"), "utf8")).toBe(marked("deck"));
    expect(recordedMedium(root)).toBe("deck");

    const validated = await validate(root);
    expect(validated.valid).toBe(true);
    expect(validated.quality).toBeUndefined();
    expect(String(validated.message)).toContain("no static QA");
  });

  it("get the app-page report, with their content kept, once the marker is absent or not a medium", async () => {
    for (const html of [PAGE, marked("banana"), marked("auto")]) {
      const root = chatRoot(null);
      const saved = await create(root, html);
      expect(saved.quality).toBeDefined();
      expect(saved.needsFixes).toBe(true);
      expect(readFileSync(path.join(root, "artifacts/app/app.html"), "utf8")).toContain("👍");
      expect(recordedMedium(root)).toBeUndefined();
    }
  });

  it("keep the recorded medium when a later write drops the marker", async () => {
    const root = chatRoot(null);
    await create(root, marked("deck"));
    const updated = await write("update_artifact", root, PAGE);
    expect(updated.quality).toBeUndefined();
    expect(readFileSync(path.join(root, "artifacts/app/app.html"), "utf8")).toBe(PAGE);
    expect(recordedMedium(root)).toBe("deck");
    expect((await validate(root)).quality).toBeUndefined();

    const reMarked = await write("update_artifact", root, marked("website"));
    expect(reMarked.quality).toBeUndefined();
    expect(recordedMedium(root)).toBe("deck");
  });

  it("do not record the Design project's output type", async () => {
    const root = chatRoot({ outputType: "deck" });
    await create(root);
    expect(recordedMedium(root)).toBeUndefined();
  });
});
