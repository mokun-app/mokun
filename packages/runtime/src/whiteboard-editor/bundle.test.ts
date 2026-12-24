import { describe, expect, it } from "vitest";

import { WHITEBOARD_EDITOR_BUNDLE } from "../whiteboard/whiteboard-editor-bundle.generated.js";
import { buildPdf } from "./pdf.js";

describe("whiteboard editor bundle", () => {
  it("is fresh — rebuild with `npm run whiteboard:bundle` after editing the editor", async () => {
    const script = new URL("../../../../scripts/build-whiteboard-editor.mjs", import.meta.url).href;
    const { buildWhiteboardEditorBundle } = (await import(script)) as {
      buildWhiteboardEditorBundle(): Promise<string>;
    };
    const fresh = await buildWhiteboardEditorBundle();
    expect(
      fresh === WHITEBOARD_EDITOR_BUNDLE,
      "whiteboard-editor-bundle.generated.ts is stale: run npm run whiteboard:bundle"
    ).toBe(true);
  }, 60_000);
});

describe("pdf writer", () => {
  it("writes a readable PDF with one page per image", async () => {
    // Smallest valid baseline JPEG (1×1 white).
    const jpeg = Uint8Array.from(
      atob(
        "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=="
      ),
      (char) => char.charCodeAt(0)
    );
    const pdf = buildPdf(
      [
        { jpeg, width: 1, height: 1, pageWidth: 400, pageHeight: 300 },
        { jpeg, width: 1, height: 1, pageWidth: 300, pageHeight: 400 }
      ],
      "Retro (v2)"
    );
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const document = await pdfjs.getDocument({ data: pdf, useSystemFonts: false }).promise;
    expect(document.numPages).toBe(2);
    const page = await document.getPage(2);
    expect(page.view).toEqual([0, 0, 300, 400]);
    const meta = await document.getMetadata();
    expect((meta.info as { Title?: string }).Title).toBe("Retro (v2)");
  });
});
