import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { chatSessionRoot } from "../workspace/chat-session-layout.js";
import { HANDOFF_DELTA_HEADING } from "./design-handoff-brief.js";
import { diffHandoffFiles, handoffFiles } from "./design-handoff-delta.js";
import { writeDesignHandoff } from "../projects/design-handoff.js";

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function project() {
  const root = makeTempDirSync("mokun-delta-project-");
  const target = makeTempDirSync("mokun-delta-code-");
  const artifacts = path.join(chatSessionRoot(root, "sess-a"), "artifacts");
  write(path.join(root, "DESIGN.md"), "# Shop");
  write(path.join(root, "design-system", "tokens.css"), ":root{--a:1}");
  write(path.join(artifacts, "home", "index.html"), "<p>home</p>");
  write(path.join(artifacts, "pricing", "index.html"), "<p>pricing</p>");
  return { root, target, artifacts };
}

const docOf = (dir: string) => readFileSync(path.join(dir, "HANDOFF.md"), "utf8");

describe("repeated hand-off", () => {
  it("states no delta on the first hand-off", () => {
    const { root, target } = project();
    const first = writeDesignHandoff({ projectRoot: root, projectName: "Shop", target })!;
    expect(first.sinceLast).toBeUndefined();
    expect(docOf(first.dir)).not.toContain(HANDOFF_DELTA_HEADING);
    expect(first.prompt).toContain("Implement the design hand-off");
  });

  it("lists added, changed and removed pages and design-system files", () => {
    const { root, target, artifacts } = project();
    writeDesignHandoff({ projectRoot: root, projectName: "Shop", target });

    write(path.join(artifacts, "home", "index.html"), "<p>home v2</p>");
    write(path.join(artifacts, "checkout", "index.html"), "<p>checkout</p>");
    rmSync(path.join(artifacts, "pricing"), { recursive: true });
    write(path.join(root, "design-system", "tokens.css"), ":root{--a:2}");
    write(path.join(root, "design-system", "fonts", "a.woff2"), "font");
    const second = writeDesignHandoff({ projectRoot: root, projectName: "Shop", target })!;

    expect(second.sinceLast).toEqual({ added: 2, changed: 2, removed: 1 });
    const doc = docOf(second.dir);
    expect(doc).toContain(`## ${HANDOFF_DELTA_HEADING}`);
    expect(doc).toContain("- Added: `pages/checkout/`");
    expect(doc).toContain("- Changed: `pages/home/index.html`");
    expect(doc).toContain("- Removed: `pages/pricing/`");
    expect(doc).toContain("- Added: `design-system/fonts/a.woff2`");
    expect(doc).toContain("- Changed: `design-system/tokens.css`");
    // The page list still describes the folder as it is now.
    expect(doc).toContain("`pages/checkout/` — `index.html`");
    expect(second.prompt).toContain("apply only those changes");
    expect(second.prompt).toContain(`"${HANDOFF_DELTA_HEADING}"`);
  });

  it("says when nothing changed, and a changed file inside a kept page folder is listed by file", () => {
    const { root, target, artifacts } = project();
    writeDesignHandoff({ projectRoot: root, projectName: "Shop", target });
    const same = writeDesignHandoff({ projectRoot: root, projectName: "Shop", target })!;
    expect(same.sinceLast).toEqual({ added: 0, changed: 0, removed: 0 });
    expect(docOf(same.dir)).toContain("No file changed.");

    write(path.join(artifacts, "home", "extra.html"), "<p>extra</p>");
    const next = writeDesignHandoff({ projectRoot: root, projectName: "Shop", target })!;
    expect(docOf(next.dir)).toContain("- Added: `pages/home/extra.html`");
  });

  it("does not take the pages' own lineage times for a change", () => {
    const { root, target } = project();
    const first = writeDesignHandoff({ projectRoot: root, projectName: "Shop", target })!;
    expect([...handoffFiles(first.dir).keys()].some((file) => file.includes(".mokun"))).toBe(false);
    expect([...handoffFiles(first.dir).keys()]).not.toContain("HANDOFF.md");
  });
});

describe("diffHandoffFiles", () => {
  it("sorts each kind and compares by content", () => {
    const delta = diffHandoffFiles(
      new Map([
        ["b", "1"],
        ["a", "1"],
        ["gone", "1"]
      ]),
      new Map([
        ["b", "2"],
        ["a", "1"],
        ["z", "1"],
        ["y", "1"]
      ])
    );
    expect(delta).toEqual({ added: ["y", "z"], changed: ["b"], removed: ["gone"] });
  });
});
