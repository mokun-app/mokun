import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { AttachmentAdmissionError } from "../../attachments/attachment-limits.js";
import type { AttachmentPort } from "../../attachments/attachment-types.js";
import { admitComposerReferences } from "./generation-attachments.js";

async function admitted(text: string) {
  const workspaceRoot = makeTempDirSync("composer-refs-");
  mkdirSync(path.join(workspaceRoot, "shots"));
  for (const name of ["shots/quay.png", "shots/low tide.png", "example.png"]) {
    writeFileSync(path.join(workspaceRoot, name), "");
  }
  const files: string[] = [];
  const attachments = {
    admit: async (input: { path: string }) => {
      files.push(path.basename(input.path));
      return { id: `att-${files.length}` };
    }
  } as unknown as AttachmentPort;
  const result = await admitComposerReferences({
    attachments,
    sessionId: "chat",
    workspaceRoot,
    text
  });
  expect(result.ids).toHaveLength(files.length);
  return { text: result.text, files };
}

describe("image references in a message", () => {
  it("attaches a workspace image named with @ or #, quoted when its name holds a space", async () => {
    expect(await admitted("compare @shots/quay.png and #shots/quay.png")).toEqual({
      text: "compare [Image: quay.png] and [Image: quay.png]",
      files: ["quay.png", "quay.png"]
    });
    expect(await admitted('see @"shots/low tide.png" now')).toEqual({
      text: "see [Image: low tide.png] now",
      files: ["low tide.png"]
    });
  });

  it("leaves other files, addresses and paths outside the folder as typed", async () => {
    for (const text of ["read @src/app.ts", "ask mia@example.png", "@../secret.png"]) {
      expect(await admitted(text)).toEqual({ text, files: [] });
    }
  });

  it("keeps the words when the image cannot be attached", async () => {
    const result = await admitComposerReferences({
      attachments: {
        admit: async () => {
          throw new AttachmentAdmissionError("attachment_too_large", "gone");
        }
      } as unknown as AttachmentPort,
      sessionId: "chat",
      workspaceRoot: makeTempDirSync("composer-refs-"),
      text: "see @gone.png"
    });
    expect(result).toEqual({ text: "see @gone.png", ids: [] });
  });
});
