import { describe, expect, it } from "vitest";
import { safeExportName } from "./canvas-processor.js";

describe("safeExportName", () => {
  it("keeps the letters and digits of every script in the file name", () => {
    expect(safeExportName("Brand Plan.png")).toBe("Brand Plan.png");
    expect(safeExportName("東京 計画.pdf")).toBe("東京 計画.pdf");
    expect(safeExportName("Планы на год.html")).toBe("Планы на год.html");
    expect(safeExportName("خطة العمل.json")).toBe("خطة العمل.json");
  });

  it("replaces characters a file system rejects and refuses other extensions", () => {
    expect(safeExportName("a:b*c.png")).toBe("a-b-c.png");
    expect(safeExportName("../../etc/東京.png")).toBe("東京.png");
    expect(safeExportName("notes.exe")).toBeNull();
    expect(safeExportName(".png")).toBeNull();
  });

  it("cuts a long name between graphemes", () => {
    expect(safeExportName(`${"日".repeat(200)}.png`)).toBe(`${"日".repeat(120)}.png`);
  });
});
