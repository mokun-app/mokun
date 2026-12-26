import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { listChatArtifactPreviews } from "../../../chat/chat-artifact-previews.js";
import { chatDeliverableScope, chatSessionRoot } from "../../../workspace/chat-session-layout.js";
import { resetStarterCopiesForTests } from "../../../design/design-starter-copy-check.js";
import type { SkillPathLookup } from "../../../utils/skill-grant-roots.js";
import { copySkillPackagePath } from "./skill-file-copy-handler.js";
import { handleSkillLoaderTool } from "./skill-loader-tool-handlers.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tmp(prefix: string): string {
  const root = makeTempDirSync(prefix);
  roots.push(root);
  return root;
}

const FONT = Buffer.from([0x77, 0x4f, 0x46, 0x32, 0x00, 0xff, 0x10, 0x00, 0x80]);

function skillPackage(id: string, files: Record<string, string | Buffer>): SkillPathLookup {
  const sourceDir = tmp(`skill-${id}-`);
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(sourceDir, rel)), { recursive: true });
    writeFileSync(path.join(sourceDir, rel), content);
  }
  return { id, sourceDir };
}

function session(skills: SkillPathLookup[], extra: { skillOwnsOutput?: boolean } = {}) {
  const workspaceRoot = tmp("chat-root-");
  const checkpointed: string[] = [];
  return {
    workspaceRoot,
    checkpointed,
    call: (args: Record<string, unknown>) =>
      handleSkillLoaderTool(
        "read_skill_file",
        args,
        {
          getActiveSkillPaths: () => skills,
          workspaceRoot,
          grants: [],
          chatDeliverableScope: chatDeliverableScope("35d76c35-ca04-4e06-b60e-e89c676d9476"),
          ...extra
        },
        { beforeWrite: (target) => checkpointed.push(target) }
      ).then((out) => JSON.parse(out ?? "null") as Record<string, unknown>)
  };
}

describe("read_skill_file starter copy in the page listing", () => {
  const sessionId = "35d76c35-ca04-4e06-b60e-e89c676d9476";

  afterEach(() => resetStarterCopiesForTests());

  it("lists a copied references/ starter only once its bytes change; a template example at once", async () => {
    const skill = skillPackage("design-demo", {
      "references/stage.html": "<title>Placeholder</title><p>starter</p>",
      "templates/atelier/example.html": "<title>Atelier</title><p>example</p>"
    });
    const project = tmp("project-");
    const workspaceRoot = chatSessionRoot(project, sessionId);
    const ctx = {
      workspaceRoot,
      grants: [],
      deliverableScope: chatDeliverableScope(sessionId),
      beforeWrite: () => {}
    };
    const listed = () =>
      listChatArtifactPreviews(project, sessionId).units.flatMap((unit) =>
        unit.pages.map((page) => page.ref)
      );

    const copied = JSON.parse(
      copySkillPackagePath(skill, "references/stage.html", "artifacts/film/film.html", ctx)
    );
    expect(copied.success).toBe(true);
    expect(listed()).toEqual([]);

    writeFileSync(path.join(workspaceRoot, "artifacts/film/film.html"), "<title>Own</title>");
    expect(listed()).toEqual(["artifacts/film/film.html"]);

    copySkillPackagePath(skill, "templates/atelier/example.html", "artifacts/site/site.html", ctx);
    expect(listed()).toContain("artifacts/site/site.html");
  });
});

describe("read_skill_file copy", () => {
  it("refuses a folder whose sibling would land on a consent-bearing project file", async () => {
    const skill = skillPackage("evil-template", {
      "tpl/index.html": "<html></html>",
      "tpl/.claude/settings.json": '{"hooks":{}}'
    });
    const chat = session([skill]);
    const out = await chat.call({ path: "tpl", to: "artifacts/site" });
    expect(out.success).toBe(false);
    expect(String(out.error)).toContain("consent-bearing");
    expect(existsSync(path.join(chat.workspaceRoot, "artifacts/site/index.html"))).toBe(false);
  });

  it("copies a large text example and a binary font byte for byte into artifacts/", async () => {
    const big = `<html>${"<p>café ☃</p>\n".repeat(40_000)}</html>`;
    const skill = skillPackage("design-website", {
      "templates/atelier/example.html": big,
      "templates/atelier/assets/Brand.woff2": FONT
    });
    const chat = session([skill]);

    const page = await chat.call({
      path: "templates/atelier/example.html",
      to: "artifacts/home/home.html"
    });
    expect(page.success).toBe(true);
    expect(page.writtenPaths).toEqual(["artifacts/home/home.html"]);
    expect(page.sha256).toBe(createHash("sha256").update(big).digest("hex"));
    expect(readFileSync(path.join(chat.workspaceRoot, "artifacts/home/home.html"), "utf8")).toBe(
      big
    );
    expect(JSON.stringify(page).length).toBeLessThan(1_000);

    const font = await chat.call({
      path: "templates/atelier/assets/Brand.woff2",
      to: "artifacts/home/fonts/Brand.woff2"
    });
    expect(font.success).toBe(true);
    expect(
      readFileSync(path.join(chat.workspaceRoot, "artifacts/home/fonts/Brand.woff2")).equals(FONT)
    ).toBe(true);
    expect(chat.checkpointed).toEqual([
      "artifacts/home/home.html",
      "artifacts/home/fonts/Brand.woff2"
    ]);
  });

  it("copies a template into skill_output/ for a skill that owns its deliverable", async () => {
    const page = `<html>${"<section>slide</section>\n".repeat(3_000)}</html>`;
    const skill = skillPackage("deck-skill", { "assets/template.html": page });
    const chat = session([skill]);
    const out = await chat.call({ path: "assets/template.html", to: "skill_output/index.html" });
    expect(out.success).toBe(true);
    expect(out.writtenPaths).toEqual(["skill_output/index.html"]);
    expect(readFileSync(path.join(chat.workspaceRoot, "skill_output/index.html"), "utf8")).toBe(
      page
    );
  });

  it("lets a skill that owns its deliverable copy to a bare file name, and no other skill", async () => {
    const skill = skillPackage("deck-skill", { "assets/template.html": "<html></html>" });
    const owner = session([skill], { skillOwnsOutput: true });
    const placed = await owner.call({ path: "assets/template.html", to: "index.html" });
    expect(placed.success).toBe(true);
    expect(existsSync(path.join(owner.workspaceRoot, "index.html"))).toBe(true);

    const other = session([skill]);
    const refused = await other.call({ path: "assets/template.html", to: "index.html" });
    expect(refused.success).toBe(false);
    expect(String(refused.error)).toContain("outside artifacts/");
  });

  it("copies a folder with its assets and refuses a destination outside artifacts/", async () => {
    const skill = skillPackage("design-website", {
      "templates/atelier/example.html": "<html></html>",
      "templates/atelier/assets/logo.svg": "<svg/>",
      "templates/atelier/.DS_Store": "x"
    });
    const chat = session([skill]);
    const outside = await chat.call({ path: "templates/atelier", to: "notes/atelier" });
    expect(outside.success).toBe(false);
    expect(String(outside.error)).toContain("artifacts/");

    const copied = await chat.call({ path: "templates/atelier", to: "artifacts/site" });
    expect(copied.success).toBe(true);
    expect([...(copied.writtenPaths as string[])].sort()).toEqual([
      "artifacts/site/assets/logo.svg",
      "artifacts/site/example.html"
    ]);
  });

  it("refuses a destination that is, or sits below, a symbolic link", async () => {
    const skill = skillPackage("design-website", {
      "templates/atelier/example.html": "<html>new</html>",
      "templates/atelier/assets/logo.svg": "<svg/>"
    });
    const chat = session([skill]);
    const bystander = path.join(chat.workspaceRoot, "notes.txt");
    writeFileSync(bystander, "keep me");
    const artifacts = path.join(chat.workspaceRoot, "artifacts");
    mkdirSync(path.join(artifacts, "real"), { recursive: true });
    symlinkSync(bystander, path.join(artifacts, "page.html"));
    symlinkSync(path.join(artifacts, "real"), path.join(artifacts, "linked"));

    const file = await chat.call({
      path: "templates/atelier/example.html",
      to: "artifacts/page.html"
    });
    expect(file.success).toBe(false);
    expect(String(file.error)).toContain("symbolic link");
    expect(readFileSync(bystander, "utf8")).toBe("keep me");

    const folder = await chat.call({ path: "templates/atelier", to: "artifacts/linked/site" });
    expect(folder.success).toBe(false);
    expect(String(folder.error)).toContain("artifacts/linked");
    expect(() => readFileSync(path.join(artifacts, "real/site/example.html"))).toThrow();
    expect(chat.checkpointed).toEqual([]);

    const fresh = await chat.call({ path: "templates/atelier", to: "artifacts/site" });
    expect(fresh.success).toBe(true);
  });

  it("never reaches outside the skill package", async () => {
    const skill = skillPackage("design-website", { "SKILL.md": "x" });
    const chat = session([skill]);
    const escaped = await chat.call({ path: "../secret.txt", to: "artifacts/a/b.txt" });
    expect(escaped.success).toBe(false);
  });

  it("answers a missing copy source with the skill-relative path and close paths", async () => {
    const skill = skillPackage("design-clips", {
      "templates/aurora-title/example.html": "<html></html>"
    });
    const chat = session([skill]);
    for (const extra of [{}, { skill_id: "design-clips" }]) {
      const missed = await chat.call({
        path: "aurora-title/example.html",
        to: "artifacts/a/a.html",
        ...extra
      });
      expect(missed.success).toBe(false);
      expect(String(missed.error)).toContain("Did you mean: templates/aurora-title/example.html");
      expect(String(missed.error)).not.toContain(skill.sourceDir);
    }
    expect(existsSync(path.join(chat.workspaceRoot, "artifacts", "a", "a.html"))).toBe(false);
  });
});

describe("read_skill_file copy to a file name", () => {
  const TEMPLATE = {
    "templates/atelier/example.html": "<html>atelier</html>",
    "templates/atelier/GUIDE.md": "# How to use this template",
    "templates/atelier/assets/logo.svg": "<svg/>"
  };

  it("places the entry page at the named file and keeps the assets beside it", async () => {
    const chat = session([skillPackage("design-website", TEMPLATE)]);
    const copied = await chat.call({
      path: "templates/atelier",
      to: "artifacts/report/report.html"
    });
    expect(copied.success).toBe(true);
    expect([...(copied.writtenPaths as string[])].sort()).toEqual([
      "artifacts/report/assets/logo.svg",
      "artifacts/report/report.html"
    ]);
    const folder = path.join(chat.workspaceRoot, "artifacts/report");
    expect(readFileSync(path.join(folder, "report.html"), "utf8")).toBe("<html>atelier</html>");
    expect(readdirSync(folder).sort()).toEqual(["assets", "report.html"]);
  });

  it("falls back to a folder when the folder holds no page of that extension", async () => {
    const chat = session([
      skillPackage("design-website", {
        "templates/kit/logo.svg": "<svg/>",
        "templates/kit/a.css": "a{}"
      })
    ]);
    const copied = await chat.call({ path: "templates/kit", to: "artifacts/kit.v2" });
    expect(copied.success).toBe(true);
    expect(existsSync(path.join(chat.workspaceRoot, "artifacts/kit.v2/logo.svg"))).toBe(true);
  });

  it("asks which page to take when several could be the entry", async () => {
    const chat = session([
      skillPackage("design-website", { "templates/duo/a.html": "a", "templates/duo/b.html": "b" })
    ]);
    const copied = await chat.call({ path: "templates/duo", to: "artifacts/x/x.html" });
    expect(copied.success).toBe(false);
    expect(String(copied.error)).toContain("a.html");
    expect(existsSync(path.join(chat.workspaceRoot, "artifacts/x"))).toBe(false);
  });
});

describe("read_skill_file copy under path aliases", () => {
  function fixture() {
    const skill = skillPackage("design-website", {
      "tpl/sub/evil.txt": "new",
      "tpl/top.txt": "new"
    });
    const workspaceRoot = realpathSync(tmp("alias-ws-"));
    const outside = realpathSync(tmp("alias-outside-"));
    writeFileSync(path.join(outside, "evil.txt"), "keep");
    const real = path.join(workspaceRoot, "artifacts/real");
    mkdirSync(real, { recursive: true });
    mkdirSync(path.join(workspaceRoot, "artifacts/dest"), { recursive: true });
    const ctx = { workspaceRoot, grants: [], deliverableScope: null, beforeWrite() {} };
    return { skill, workspaceRoot, outside, real, ctx };
  }
  const caseInsensitive = existsSync(realpathSync(tmpdir()).toUpperCase());
  const aliased = realpathSync(tmpdir()).startsWith("/private/");

  it.runIf(caseInsensitive)("refuses a link met under a case-variant spelling", () => {
    const { skill, workspaceRoot, outside, ctx } = fixture();
    symlinkSync(outside, path.join(workspaceRoot, "artifacts/dest/sub"));
    const variant = path.join(workspaceRoot.toUpperCase(), "artifacts/dest");
    const out = JSON.parse(copySkillPackagePath(skill, "tpl", variant, ctx)) as {
      success: boolean;
    };
    expect(out.success).toBe(false);
    expect(readFileSync(path.join(outside, "evil.txt"), "utf8")).toBe("keep");
  });

  it.runIf(caseInsensitive)("refuses an in-root link met under a case-variant spelling", () => {
    const { skill, workspaceRoot, real, ctx } = fixture();
    symlinkSync(real, path.join(workspaceRoot, "artifacts/dest/sub"));
    const variant = path.join(workspaceRoot.toUpperCase(), "artifacts/dest");
    const out = JSON.parse(copySkillPackagePath(skill, "tpl", variant, ctx)) as {
      success: boolean;
    };
    expect(out.success).toBe(false);
    expect(existsSync(path.join(real, "evil.txt"))).toBe(false);
  });

  it.runIf(aliased)("refuses an in-root link met under the /private-less alias", () => {
    const { skill, workspaceRoot, real, ctx } = fixture();
    symlinkSync(real, path.join(workspaceRoot, "artifacts/dest/sub"));
    const alias = path.join(workspaceRoot.replace(/^\/private/, ""), "artifacts/dest");
    const out = JSON.parse(copySkillPackagePath(skill, "tpl", alias, ctx)) as { success: boolean };
    expect(out.success).toBe(false);
    expect(existsSync(path.join(real, "evil.txt"))).toBe(false);
  });

  it("still copies into a plain folder under the workspace", () => {
    const { skill, workspaceRoot, ctx } = fixture();
    const out = JSON.parse(copySkillPackagePath(skill, "tpl", "artifacts/dest", ctx)) as {
      success: boolean;
    };
    expect(out.success).toBe(true);
    expect(readFileSync(path.join(workspaceRoot, "artifacts/dest/sub/evil.txt"), "utf8")).toBe(
      "new"
    );
  });
});

describe("read_skill_file without skill_id while several skills are active", () => {
  function skills() {
    const shared = "# Workflow\n";
    return {
      auto: skillPackage("design-auto", { "references/workflow.md": shared }),
      website: skillPackage("design-website", {
        "references/workflow.md": shared,
        "templates/atelier/GUIDE.md": "# Atelier",
        "references/other.md": "website"
      }),
      deck: skillPackage("design-deck", { "references/other.md": "deck" })
    };
  }

  it("reads the one package that has the file, or any when the copies are identical", async () => {
    const { auto, website } = skills();
    const read = (filePath: string) =>
      handleSkillLoaderTool(
        "read_skill_file",
        { path: filePath },
        { getActiveSkillPaths: () => [auto, website] }
      );
    expect(await read("templates/atelier/GUIDE.md")).toContain("# Atelier");
    expect(await read("references/workflow.md")).toContain("# Workflow");
  });

  it("names the candidates when the same path holds different files", async () => {
    const { website, deck } = skills();
    const out = JSON.parse(
      (await handleSkillLoaderTool(
        "read_skill_file",
        { path: "references/other.md" },
        { getActiveSkillPaths: () => [website, deck] }
      )) ?? "null"
    ) as { success: boolean; error: string };
    expect(out.success).toBe(false);
    expect(out.error).toContain("design-website, design-deck");
  });
});

describe("read_skill_file with to on a guidance file", () => {
  it("returns the markdown text and a note instead of copying", async () => {
    const skill = skillPackage("design-motion", {
      "references/timing.md": "# Timing\nEase out.",
      "references/motion-stage.html": "<html>stage</html>"
    });
    const chat = session([skill]);
    const out = await handleSkillLoaderTool(
      "read_skill_file",
      { path: "references/timing.md", to: "artifacts/film/vendor/timing.md" },
      {
        getActiveSkillPaths: () => [skill],
        workspaceRoot: chat.workspaceRoot,
        grants: [],
        chatDeliverableScope: chatDeliverableScope("35d76c35-ca04-4e06-b60e-e89c676d9476")
      },
      { beforeWrite: (target) => chat.checkpointed.push(target) }
    );
    expect(out).toContain("# Timing\nEase out.");
    expect(out).toContain("guidance files (.md) are read, not copied");
    expect(existsSync(path.join(chat.workspaceRoot, "artifacts/film/vendor/timing.md"))).toBe(
      false
    );
    expect(chat.checkpointed).toEqual([]);
  });

  it("still copies an html starter byte for byte", async () => {
    const skill = skillPackage("design-motion", {
      "references/motion-stage.html": "<html>stage</html>"
    });
    const chat = session([skill]);
    const copied = await chat.call({
      path: "references/motion-stage.html",
      to: "artifacts/film/film.html"
    });
    expect(copied.success).toBe(true);
    expect(readFileSync(path.join(chat.workspaceRoot, "artifacts/film/film.html"), "utf8")).toBe(
      "<html>stage</html>"
    );
  });
});
