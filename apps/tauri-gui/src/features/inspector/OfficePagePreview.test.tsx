// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { OfficePagePreview } from "./OfficePagePreview.js";
import { isOfficePreviewKind, readOfficePreview } from "../../domain/office-preview.js";

afterEach(cleanup);

describe("OfficePagePreview", () => {
  it("shows the pages the runtime rendered, with page count and renderer", async () => {
    const render$ = vi.fn().mockResolvedValue(
      readOfficePreview({
        success: true,
        pages: 8,
        engine: "libreoffice",
        images: [
          { page: 1, pngBase64: "iVBORw0KGgo=" },
          { page: 2, pngBase64: "iVBORw0KGgo=" }
        ]
      })
    );
    render(<OfficePagePreview mode="light" path="Deck.pptx" render={render$} />);
    expect(await screen.findByAltText("Page 1")).toBeDefined();
    expect(screen.getByAltText("Page 2").getAttribute("src")).toBe(
      "data:image/png;base64,iVBORw0KGgo="
    );
    expect(screen.getByText("8 pages · LibreOffice — first 2 shown")).toBeDefined();
    expect(render$).toHaveBeenCalledWith("Deck.pptx");
  });

  it("says why there is no preview", async () => {
    const render$ = vi.fn().mockResolvedValue(
      readOfficePreview({
        success: false,
        error: "No renderer for this file here (tried: LibreOffice (not installed))."
      })
    );
    render(<OfficePagePreview mode="light" path="Brief.docx" render={render$} />);
    expect(await screen.findByText(/No renderer for this file here/)).toBeDefined();
  });

  it("previews Office kinds only", () => {
    expect(isOfficePreviewKind("presentation")).toBe(true);
    expect(isOfficePreviewKind("image")).toBe(false);
  });
});
