import { writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { markCommentsCarriedOut, reopenUndoneComments } from "./artifact-comments-carried.js";
import { readArtifactComments, updateArtifactComments } from "./artifact-comments.js";

const BEFORE = `<!DOCTYPE html><html><body><h1>Harbour club</h1><p>Open daily</p></body></html>`;
const AFTER = BEFORE.replace("Harbour club", "Harbour");
const SELECTOR = "body > h1";

function pageWithSentPin() {
  const root = makeTempDirSync("carried-");
  const page = path.join(root, "index.html");
  writeFileSync(page, BEFORE);
  const added = updateArtifactComments(page, 0, [
    {
      op: "add",
      anchor: {
        selector: SELECTOR,
        label: "h1",
        rect: { x: 0, y: 0, width: 10, height: 10 },
        viewport: { width: 100, height: 100 }
      },
      text: "Shorter, please"
    }
  ]);
  if (!added.ok) throw new Error("not added");
  const id = added.file.comments[0]!.id;
  updateArtifactComments(page, added.file.revision, [{ op: "mark_sent", ids: [id] }]);
  return { root, page };
}

function carry(root: string, page: string, selectors: string[]) {
  writeFileSync(page, AFTER);
  markCommentsCarriedOut({
    workspaceRoot: root,
    writes: [{ path: "index.html" }],
    selections: [{ pageAbs: page, selectors }],
    readPreImage: () => BEFORE
  });
}

const pin = (page: string) => readArtifactComments(page).comments[0]!;

describe("comments carried out by a turn", () => {
  it("resolves the sent pin once the turn wrote its page", () => {
    const { root, page } = pageWithSentPin();
    carry(root, page, [SELECTOR]);
    expect(pin(page).resolved).toBe(true);
  });

  it("leaves a pin whose element the turn was not handed", () => {
    const { root, page } = pageWithSentPin();
    carry(root, page, ["body > p"]);
    expect(pin(page).resolved).toBeUndefined();
  });

  it("reopens the pin when the change is undone", () => {
    const { root, page } = pageWithSentPin();
    carry(root, page, [SELECTOR]);
    reopenUndoneComments(page);
    expect(pin(page).resolved).toBe(true);
    writeFileSync(page, BEFORE);
    reopenUndoneComments(page);
    expect(pin(page).resolved).toBeUndefined();
    expect(pin(page).sentAt).toBeDefined();
  });

  it("keeps a state the user set over the undo watch", () => {
    const { root, page } = pageWithSentPin();
    carry(root, page, [SELECTOR]);
    const file = readArtifactComments(page);
    updateArtifactComments(page, file.revision, [
      { op: "update", id: file.comments[0]!.id, resolved: true }
    ]);
    writeFileSync(page, BEFORE);
    reopenUndoneComments(page);
    expect(pin(page).resolved).toBe(true);
  });
});
