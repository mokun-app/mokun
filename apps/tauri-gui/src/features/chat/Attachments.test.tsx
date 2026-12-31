// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Attachments, attachmentDraftIcon, readFileBase64 } from "./Attachments.js";

describe("Attachments", () => {
  it("reads files as base64 without the data-url prefix", async () => {
    const base64 = await readFileBase64(new File(["bytes"], "photo.png", { type: "image/png" }));
    expect(base64).toBe(btoa("bytes"));
  });

  it("renders uploading, limited and error chips with retry and removal", () => {
    const onRemove = vi.fn();
    const onRetry = vi.fn();
    render(
      <Attachments
        mode="dark"
        drafts={[
          { clientId: "d1", label: "a.png", status: "uploading", previewUrl: "blob:a" },
          {
            clientId: "d2",
            label: "b.pdf",
            status: "error",
            error: "too large",
            retryable: true
          },
          {
            clientId: "d3",
            label: "scan.pdf",
            status: "ready",
            ipcId: "doc-1",
            summary: {
              id: "doc-1",
              label: "scan.pdf",
              kind: "document",
              status: "limited",
              limitation: { code: "partial", message: "Only 10 pages were read" }
            }
          },
          { clientId: "d4", label: "photos", status: "error", error: "Folders can't be attached" }
        ]}
        onRetry={onRetry}
        onRemove={onRemove}
      />
    );
    expect(screen.getByText("Uploading…")).toBeDefined();
    expect(screen.getAllByRole("alert")[0]?.textContent).toContain("too large");
    expect(screen.getByLabelText("Limited: Only 10 pages were read")).toBeDefined();
    expect(document.querySelector('img[src="blob:a"]')).not.toBeNull();
    fireEvent.click(screen.getByLabelText("Retry b.pdf"));
    expect(onRetry).toHaveBeenCalledWith("d2");
    // Non-retryable errors (folder, native source) only offer removal.
    expect(screen.queryByLabelText("Retry photos")).toBeNull();
    fireEvent.click(screen.getByLabelText("Remove a.png"));
    expect(onRemove).toHaveBeenCalledWith("d1");
  });

  it("opens the text a draft was made from", async () => {
    const text = new File(["12 passed"], "Terminal, 1 line", { type: "text/plain" });
    text.text = async () => "12 passed";
    render(
      <Attachments
        mode="light"
        drafts={[{ clientId: "t1", label: text.name, status: "ready", text }]}
        onRetry={() => {}}
        onRemove={() => {}}
      />
    );
    fireEvent.click(screen.getByLabelText("Preview Terminal, 1 line"));
    expect((await screen.findByRole("dialog")).textContent).toContain("12 passed");
  });

  it("picks glyphs from the runtime classification", () => {
    const base = { clientId: "c", label: "x", status: "ready" as const };
    expect(
      attachmentDraftIcon({
        ...base,
        summary: { id: "1", label: "a", kind: "image", status: "ready" }
      })
    ).toBe("image");
    expect(
      attachmentDraftIcon({
        ...base,
        summary: {
          id: "1",
          label: "a.csv",
          kind: "document",
          mediaClass: "tabular",
          status: "ready"
        }
      })
    ).toBe("table");
    expect(
      attachmentDraftIcon({
        ...base,
        summary: {
          id: "1",
          label: "a.pdf",
          kind: "document",
          mediaClass: "document",
          status: "ready"
        }
      })
    ).toBe("file-text");
    expect(attachmentDraftIcon({ ...base, status: "uploading" })).toBe("paperclip");
  });
});
