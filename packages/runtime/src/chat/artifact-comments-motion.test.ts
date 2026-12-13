import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  artifactCommentsPath,
  parseArtifactCommentOps,
  readArtifactComments,
  updateArtifactComments
} from "./artifact-comments.js";
import { artifactCommentsSend } from "./artifact-comments-send.js";

const anchor = {
  selector: "#title",
  label: "h1 · Harbor lights",
  rect: { x: 120, y: 80, width: 640, height: 96 },
  viewport: { width: 1280, height: 720 }
};

function page(): string {
  const dir = makeTempDirSync("mokun-motion-pins-");
  const abs = path.join(dir, "artifacts", "harbor", "film.html");
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(
    abs,
    '<html data-duration="12"><body><h1 id="title">Harbor lights</h1></body></html>'
  );
  return abs;
}

describe("comment pins on a motion page", () => {
  it("stores the moment a pin was placed at, returns it and tells the model", () => {
    const abs = page();
    const added = updateArtifactComments(abs, 0, [
      { op: "add", anchor, text: "slower fade-in", at: 3.2468, scene: "reveal" }
    ]);
    if (!added.ok) throw new Error("refused");
    expect(added.file.comments[0]).toMatchObject({ at: 3.247, scene: "reveal" });
    expect(readArtifactComments(abs).comments[0]).toMatchObject({ at: 3.247, scene: "reveal" });
    expect(JSON.parse(readFileSync(artifactCommentsPath(abs), "utf8")).comments[0]).toMatchObject({
      at: 3.247,
      scene: "reveal"
    });

    const message = artifactCommentsSend({ ref: "artifacts/harbor/film.html", abs }, added.file);
    expect(message?.text).toBe("slower fade-in");
    expect(message?.pins[0]?.markdown).toContain("- Film moment: at 3.25 s, scene reveal");
    expect(message?.pins[0]?.label).toBe("h1 · Harbor lights");
    // What plays then lives in keyframes or a script as often as in the element: no element scope.
    expect(message?.pins[0]?.scoped).toBe(false);
    expect(message?.pins[0]?.markdown).toContain("may be set outside this element");
    expect(message?.pins[0]?.markdown).not.toContain("Scope of an edit");
  });

  it("names the time alone when the pin falls before the first scene", () => {
    const abs = page();
    const added = updateArtifactComments(abs, 0, [
      { op: "add", anchor, text: "start later", at: 0.5 }
    ]);
    if (!added.ok) throw new Error("refused");
    expect(added.file.comments[0]).not.toHaveProperty("scene");
    expect(
      artifactCommentsSend({ ref: "film.html", abs }, added.file)?.pins[0]?.markdown
    ).toContain("- Film moment: at 0.5 s. ");
  });

  it("leaves every other comment as it was: no fields, no film wording", () => {
    const abs = page();
    const added = updateArtifactComments(abs, 0, [{ op: "add", anchor, text: "bigger" }]);
    if (!added.ok) throw new Error("refused");
    const [pin] = added.file.comments;
    expect(pin).not.toHaveProperty("at");
    expect(pin).not.toHaveProperty("scene");
    const send = artifactCommentsSend({ ref: "film.html", abs }, added.file)!;
    expect(send.pins[0]!.markdown).not.toContain("moment");
    expect(send.ids).toEqual([pin!.id]);
  });

  it("drops a moment that is not one: negative, not a number, or a scene without a time", () => {
    const abs = page();
    const added = updateArtifactComments(abs, 0, [
      { op: "add", anchor, text: "a", at: -1, scene: "hook" },
      { op: "add", anchor, text: "b", at: Number.NaN },
      { op: "add", anchor, text: "c", scene: "hook" }
    ]);
    if (!added.ok) throw new Error("refused");
    for (const pin of added.file.comments) {
      expect(pin).not.toHaveProperty("at");
      expect(pin).not.toHaveProperty("scene");
    }
  });

  it("reads the moment from the wire ops and ignores wrong types", () => {
    expect(
      parseArtifactCommentOps([
        { op: "add", anchor, text: "x", at: 4, scene: "hook" },
        { op: "add", anchor, text: "y", at: "4", scene: 7 }
      ])
    ).toEqual([
      { op: "add", anchor, text: "x", at: 4, scene: "hook" },
      { op: "add", anchor, text: "y" }
    ]);
  });
});
