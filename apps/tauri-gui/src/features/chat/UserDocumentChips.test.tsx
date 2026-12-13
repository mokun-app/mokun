// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { UserDocumentChips } from "./UserDocumentChips.js";

describe("UserDocumentChips", () => {
  it("renders sent image attachments beside documents", () => {
    render(
      <UserDocumentChips
        mode="light"
        documents={[{ id: "d1", filename: "report.pdf", chars: 2400 }]}
        images={["/data/attachments/s1/screenshot.png", "C:\\data\\photo.jpg"]}
        leadingSpacer={80}
      />
    );
    expect(screen.getByText("screenshot.png")).toBeDefined();
    expect(screen.getByText("photo.jpg")).toBeDefined();
    expect(screen.getAllByText("Attached image")).toHaveLength(2);
    expect(screen.getByText("report.pdf")).toBeDefined();
  });

  it("renders nothing without attachments", () => {
    const { container } = render(
      <UserDocumentChips mode="light" documents={[]} images={[]} leadingSpacer={80} />
    );
    expect(container.firstChild).toBeNull();
  });
});
