import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { buildAttachmentEvidenceDirective } from "../attachment-evidence-directive.js";
import { prepareTurnAttachments } from "./send-composer-attachments.js";
import type { DocumentAttachmentContext } from "./composer-resume.js";
import type { ImageAttachment } from "../../image/types.js";
import type { SendComposerHost } from "./send-composer-host.js";
import { hostStub } from "../orchestrator/host-stub-test-support.js";

function hostFor(workspaceRoot: string): SendComposerHost {
  return hostStub<SendComposerHost>({
    store: { getState: () => ({ activeModel: "vision-model", messages: [] }) },
    deps: {
      workspaceRoot,
      selectionStore: { getModelForRole: async () => ({ modelId: "vision-model" }) },
      gateway: {}
    }
  });
}

function photo(workspaceRoot: string): ImageAttachment {
  const originalPath = path.join(workspaceRoot, "uploads", "photo-1-1.jpg");
  writeFileSync(originalPath, Buffer.from([0xff, 0xd8, 0xff]));
  return {
    id: "img-1",
    sessionId: "s1",
    originalPath,
    tempPath: originalPath,
    mimeType: "image/jpeg",
    extension: ".jpg",
    sizeBytes: 3,
    width: 800,
    height: 600,
    createdAt: 1
  };
}

function report(workspaceRoot: string): DocumentAttachmentContext {
  const originalPath = path.join(workspaceRoot, "uploads", "q3-report.pdf");
  writeFileSync(originalPath, "%PDF");
  return {
    id: "doc-1",
    filename: "q3-report.pdf",
    originalPath,
    chars: 40,
    text: "Revenue grew 12 percent in the third quarter.",
    units: [{ index: 1, text: "Revenue grew 12 percent in the third quarter." }]
  } as DocumentAttachmentContext;
}

function workspace(): string {
  const root = makeTempDirSync("mokun-turn-attachments-");
  mkdirSync(path.join(root, "uploads"), { recursive: true });
  return root;
}

describe("prepareTurnAttachments citation labels", () => {
  it("labels documents for citation but not pictures, so a photo turn is not told to cite", async () => {
    const root = workspace();
    const prepared = await prepareTurnAttachments(hostFor(root), {
      state: { sessionId: "s1", messages: [] } as never,
      isResume: false,
      imageAttachments: [photo(root)],
      documentAttachments: [],
      failures: []
    });
    expect(prepared.citationSources).toEqual([]);
    expect(prepared.evidenceTargets.every((target) => target.sourceLabel === undefined)).toBe(true);
    const directive = buildAttachmentEvidenceDirective(prepared.evidenceTargets, {
      offeredTools: new Set(),
      failures: []
    });
    expect(directive ?? "").not.toMatch(/\[A1\]/);
  });

  it("keeps the document's label beside a picture", async () => {
    const root = workspace();
    const prepared = await prepareTurnAttachments(hostFor(root), {
      state: { sessionId: "s1", messages: [] } as never,
      isResume: false,
      imageAttachments: [photo(root)],
      documentAttachments: [report(root)],
      failures: []
    });
    expect(prepared.citationSources.map((source) => [source.label, source.filename])).toEqual([
      ["A1", "q3-report.pdf"]
    ]);
    const labelled = prepared.evidenceTargets.filter((target) => target.sourceLabel);
    expect(labelled.map((target) => target.filename)).toEqual(["q3-report.pdf"]);
  });
});
