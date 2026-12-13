import { describe, expect, it } from "vitest";
import { applyDocumentTheme } from "./document-theme.js";

function fakeRoot(): HTMLElement {
  return { dataset: {}, style: { colorScheme: "" } } as unknown as HTMLElement;
}

describe("applyDocumentTheme", () => {
  it("stamps data-theme and color-scheme on the root so portals resolve tokens", () => {
    const root = fakeRoot();
    applyDocumentTheme("dark", root);
    expect(root.dataset.theme).toBe("dark");
    expect(root.style.colorScheme).toBe("dark");
    applyDocumentTheme("light", root);
    expect(root.dataset.theme).toBe("light");
    expect(root.style.colorScheme).toBe("light");
  });

  it("is a no-op without a document", () => {
    expect(() => applyDocumentTheme("dark", null)).not.toThrow();
  });
});
