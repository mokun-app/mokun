import { describe, expect, it } from "vitest";
import { fileFolder } from "./ChangesFileRow.js";

describe("fileFolder", () => {
  it("is empty for a file at the project root", () => {
    expect(fileFolder("README.md")).toBe("");
  });

  it("is the folder part of a nested path", () => {
    expect(fileFolder("src/app/main.ts")).toBe("src/app");
    expect(fileFolder("src\\app\\main.ts")).toBe("src\\app");
  });
});
