import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { fingerprintAt, reanchorComments } from "./artifact-comment-anchors.js";
import { readArtifactComments, updateArtifactComments } from "./artifact-comments.js";
import { artifactCommentsSend } from "./artifact-comments-send.js";

const ORIGINAL = `<html><body><main><h1>Plans</h1><p>Pick a plan</p><button>Start free trial</button></main></body></html>`;
const EDITED = `<html><body><main><h1>Plans</h1><p class="lead">New intro</p><p>Pick a plan</p><button>Start free trial</button></main></body></html>`;

const anchorFor = (selector: string, label: string) => ({
  selector,
  label,
  rect: { x: 0, y: 0, width: 10, height: 10 },
  viewport: { width: 100, height: 100 }
});

function pageWith(html: string): string {
  const dir = makeTempDirSync("mokun-pin-anchors-");
  const abs = path.join(dir, "artifacts", "plans", "index.html");
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, html);
  return abs;
}

describe("comment pin anchors", () => {
  it("describes the picked element by its tag and text", () => {
    expect(fingerprintAt(ORIGINAL, "body > main > p")).toEqual({ tag: "p", text: "Pick a plan" });
    expect(fingerprintAt(ORIGINAL, "body > main > h9")).toBeNull();
  });

  it("follows a pin to its element when an edit shifts the positions", () => {
    const abs = pageWith(ORIGINAL);
    const added = updateArtifactComments(abs, 0, [
      { op: "add", anchor: anchorFor("body > main > p", "p · Pick a plan"), text: "bigger" }
    ]);
    expect(added.ok).toBe(true);
    // The agent adds a paragraph above: the pinned one is now the second.
    writeFileSync(abs, EDITED);
    const [pin] = readArtifactComments(abs).comments;
    expect(pin!.anchor.selector).toBe("body > main > p:nth-of-type(2)");
    expect(pin!.detached).toBeUndefined();
    const message = artifactCommentsSend(
      { ref: "artifacts/plans/index.html", abs },
      readArtifactComments(abs)
    );
    const markdown = message!.pins[0]!.markdown;
    expect(markdown).toContain("- Element: `<p>` “Pick a plan”");
    expect(markdown).toContain("- CSS selector: `body > main > p:nth-of-type(2)`");
  });

  it("marks a pin whose element is gone as detached instead of pointing at its neighbour", () => {
    const abs = pageWith(ORIGINAL);
    updateArtifactComments(abs, 0, [
      { op: "add", anchor: anchorFor("body > main > button", "button"), text: "rounder" }
    ]);
    writeFileSync(
      abs,
      ORIGINAL.replace("<button>Start free trial</button>", "<button>Buy</button>")
    );
    const file = readArtifactComments(abs);
    expect(file.comments[0]!.detached).toBe(true);
    expect(file.comments[0]!.anchor.selector).toBe("body > main > button");
    const message = artifactCommentsSend({ ref: "artifacts/plans/index.html", abs }, file);
    expect(message?.pins[0]).toMatchObject({ detached: true, selector: "body > main > button" });
    expect(message?.pins[0]!.markdown).toContain(
      "no longer on the page; it was `<button>` “Start free trial”"
    );
    expect(message?.pins[0]!.markdown).not.toContain("- CSS selector");
  });

  it("keeps a pin whose text excerpt is cut right after a space on its element", () => {
    // 79 characters and a space, so the fingerprint cut lands after the space.
    const card = `<p>${"Daily total ".repeat(6)}${"x".repeat(7)} and more text after the cut</p>`;
    const abs = pageWith(`<html><body><main>${card}</main></body></html>`);
    updateArtifactComments(abs, 0, [
      { op: "add", anchor: anchorFor("body > main > p", "p"), text: "larger" }
    ]);
    const [pin] = readArtifactComments(abs).comments;
    expect(pin!.anchor.fingerprint!.text.endsWith(" ")).toBe(false);
    expect(pin!.detached).toBeUndefined();
  });

  it("leaves pins without a fingerprint (script-built pages) untouched", () => {
    const comment = {
      id: "cm-1",
      anchor: anchorFor("#app > div", "div"),
      text: "x",
      author: "user" as const,
      createdAt: "2026-01-01T00:00:00.000Z"
    };
    expect(reanchorComments("<html></html>", [comment])).toEqual([comment]);
  });
});
