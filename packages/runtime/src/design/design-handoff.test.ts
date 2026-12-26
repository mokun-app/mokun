import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { readLineage } from "../tools/artifact/artifact-lineage.js";
import { chatSessionRoot } from "../workspace/chat-session-layout.js";
import { handoffTargetProblem, writeDesignHandoff } from "./design-handoff.js";

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

describe("writeDesignHandoff", () => {
  it("gathers the design system and each design's newest pages into the code folder", () => {
    const root = makeTempDirSync("mokun-handoff-");
    const target = makeTempDirSync("mokun-handoff-code-");
    write(path.join(root, "DESIGN.md"), "# Acme");
    write(path.join(root, "design-system", "tokens.css"), ":root{}");
    const chat = chatSessionRoot(root, "sess-a");
    write(path.join(chat, "artifacts", "landing", "a.html"), "<p>A</p>");
    write(path.join(chat, "artifacts", "landing", "b.html"), "<p>B</p>");
    write(path.join(chat, "artifacts", "landing", ".mokun", "specs", "a.html.comments.json"), "{}");
    write(path.join(chat, "artifacts", "loose.html"), "<p>L</p>");
    write(path.join(chat, "artifacts", "ホーム画面", "index.html"), "<p>H</p>");

    const handoff = writeDesignHandoff({ projectRoot: root, projectName: "Fitness", target });
    const expected = path.join(target, ".mokun", "design-handoff", "Fitness");
    expect(handoff).toMatchObject({ dir: expected, target, designs: 3 });
    // The prompt names the folder inside the code workspace, never an outside path.
    expect(handoff?.prompt).toContain("`.mokun/design-handoff/Fitness/`");
    expect(handoff?.prompt).toContain("DESIGN.md");
    expect(handoff?.prompt).not.toContain(root);
    expect(existsSync(path.join(root, "handoff"))).toBe(false);
    const dir = handoff!.dir;
    expect(readFileSync(path.join(dir, "DESIGN.md"), "utf8")).toBe("# Acme");
    expect(existsSync(path.join(dir, "design-system", "tokens.css"))).toBe(true);
    expect(existsSync(path.join(dir, "pages", "landing", "b.html"))).toBe(true);
    expect(readdirSync(path.join(dir, "pages", "landing", ".mokun"))).toEqual(["lineage.json"]);
    expect(existsSync(path.join(dir, "pages", "loose", "loose.html"))).toBe(true);
    // A folder named in any script keeps its name.
    expect(existsSync(path.join(dir, "pages", "ホーム画面", "index.html"))).toBe(true);
    const doc = readFileSync(path.join(dir, "HANDOFF.md"), "utf8");
    expect(doc).toContain("# Hand-off: Fitness");
    expect(doc).toContain("`pages/landing/` — `a.html`, `b.html`");

    // A second hand-off replaces the first.
    write(path.join(dir, "stale.txt"), "x");
    writeDesignHandoff({ projectRoot: root, projectName: "Fitness", target });
    expect(existsSync(path.join(dir, "stale.txt"))).toBe(false);
  });

  it("writes nothing into the code folder that names this machine or a chat", () => {
    const root = makeTempDirSync("mokun-handoff-private-");
    const target = makeTempDirSync("mokun-handoff-code-");
    write(path.join(root, "DESIGN.md"), "# Acme");
    const chat = chatSessionRoot(root, "sess-private");
    write(path.join(chat, "artifacts", "landing", "a.html"), "<p>A</p>");

    const dir = writeDesignHandoff({ projectRoot: root, projectName: "Fitness", target })!.dir;

    const written = readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => readFileSync(path.join(entry.parentPath, entry.name), "utf8"))
      .join("\n");
    for (const secret of ["sess-private", target, chat]) expect(written).not.toContain(secret);
    const copy = path.join(dir, "pages", "landing");
    expect(readLineage(copy)).toMatchObject({
      source: { kind: "design", projectId: path.basename(root), ref: "artifacts/landing" },
      base: { hash: expect.stringMatching(/^[0-9a-f]{64}$/) },
      target: { kind: "code", ref: ".mokun/design-handoff/Fitness/pages/landing" }
    });
  });

  it("answers null for a design without pages", () => {
    const empty = makeTempDirSync("mokun-handoff-empty-");
    expect(writeDesignHandoff({ projectRoot: empty, projectName: "X", target: empty })).toBeNull();
  });

  it("leaves DESIGN.md out of the prompt without a design system", () => {
    const root = makeTempDirSync("mokun-handoff-nosys-");
    write(path.join(chatSessionRoot(root, "s"), "artifacts", "a", "index.html"), "<p>A</p>");
    const target = makeTempDirSync("mokun-handoff-code-");
    const handoff = writeDesignHandoff({ projectRoot: root, projectName: "a/b", target });
    expect(handoff?.dir).toBe(path.join(target, ".mokun", "design-handoff", "a-b"));
    expect(handoff?.prompt).not.toContain("DESIGN.md");
  });

  it("accepts only an existing absolute folder as the target", () => {
    const dir = makeTempDirSync("mokun-handoff-target-");
    const file = path.join(dir, "f.txt");
    writeFileSync(file, "x");
    expect(handoffTargetProblem(dir)).toBeNull();
    expect(handoffTargetProblem(undefined)).toBe("choose_code_folder");
    expect(handoffTargetProblem("relative/dir")).toBe("choose_code_folder");
    expect(handoffTargetProblem(path.join(dir, "missing"))).toBe("code_folder_missing");
    expect(handoffTargetProblem(file)).toBe("code_folder_not_a_folder");
  });

  it("refuses Mokun's own data folders and a linked .mokun as the target", () => {
    const config = makeTempDirSync("mokun-handoff-config-");
    const projects = path.join(config, "Chat Projects", "Projects", "acme-1a2b3c");
    mkdirSync(projects, { recursive: true });
    expect(handoffTargetProblem(config, config)).toBe("code_folder_reserved");
    expect(handoffTargetProblem(projects, config)).toBe("code_folder_reserved");
    const code = makeTempDirSync("mokun-handoff-code-");
    expect(handoffTargetProblem(code, config)).toBeNull();

    const elsewhere = makeTempDirSync("mokun-handoff-elsewhere-");
    symlinkSync(elsewhere, path.join(code, ".mokun"));
    expect(handoffTargetProblem(code, config)).toBe("code_folder_reserved");
  });

  it("carries the local files a loose page references, at the paths it uses", () => {
    const root = makeTempDirSync("mokun-handoff-loose-");
    const target = makeTempDirSync("mokun-handoff-code-");
    const artifacts = path.join(chatSessionRoot(root, "sess-a"), "artifacts");
    write(
      path.join(artifacts, "home.html"),
      '<link rel="stylesheet" href="design-system/tokens.css"><img src="img/100%.png">'
    );
    write(
      path.join(artifacts, "design-system", "tokens.css"),
      "@font-face{src:url(fonts/a.woff2)}"
    );
    write(path.join(artifacts, "design-system", "fonts", "a.woff2"), "font");
    write(path.join(artifacts, "img", "100%.png"), "png");
    write(path.join(artifacts, "other.html"), "<p>other page, not referenced</p>");

    const handoff = writeDesignHandoff({ projectRoot: root, projectName: "Shop", target });
    const page = path.join(handoff!.dir, "pages", "home");
    expect(existsSync(path.join(page, "home.html"))).toBe(true);
    expect(existsSync(path.join(page, "design-system", "tokens.css"))).toBe(true);
    expect(existsSync(path.join(page, "design-system", "fonts", "a.woff2"))).toBe(true);
    expect(existsSync(path.join(page, "img", "100%.png"))).toBe(true);
    expect(existsSync(path.join(page, "other.html"))).toBe(false);
  });

  it("keeps two projects of the same name apart and filters .mokun inside the design only", () => {
    const target = makeTempDirSync("mokun-handoff-code-");
    const hidden = makeTempDirSync("mokun-handoff-hidden-");
    const first = path.join(hidden, ".mokun", "acme-111");
    const second = path.join(hidden, ".mokun", "acme-222");
    for (const root of [first, second]) {
      write(path.join(chatSessionRoot(root, "s"), "artifacts", "landing", "index.html"), root);
    }
    const one = writeDesignHandoff({ projectRoot: first, projectName: "Acme", target })!;
    const two = writeDesignHandoff({ projectRoot: second, projectName: "Acme", target })!;
    expect(one.dir).toBe(path.join(target, ".mokun", "design-handoff", "Acme"));
    expect(two.dir).toBe(path.join(target, ".mokun", "design-handoff", "Acme-acme-222"));
    expect(readFileSync(path.join(one.dir, "pages", "landing", "index.html"), "utf8")).toBe(first);
    // The same project replaces its own hand-off.
    expect(writeDesignHandoff({ projectRoot: first, projectName: "Acme", target })!.dir).toBe(
      one.dir
    );
  });
});
