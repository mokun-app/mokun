import { describe, expect, it } from "vitest";
import { mkdir, writeFile, readFile, access } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import {
  VANILLA_WEB_STUBS,
  isBootstrapStubContent,
  isBootstrapStubFile,
  removeOrphanBootstrapStylesheetIfStub
} from "./scaffold-fingerprint.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("scaffold-fingerprint", () => {
  it("matches canonical vanilla stub bytes", () => {
    expect(isBootstrapStubContent("js/main.js", VANILLA_WEB_STUBS["js/main.js"]!)).toBe(true);
    expect(
      isBootstrapStubContent("js/main.js", "const root = document.getElementById('app');\n")
    ).toBe(false);
  });

  it("recognizes on-disk bootstrap stubs and rejects real content", async () => {
    const root = await makeTempDir("mokun-stub-");
    await mkdir(path.join(root, "js"), { recursive: true });
    await writeFile(path.join(root, "js/main.js"), VANILLA_WEB_STUBS["js/main.js"]!, "utf8");
    expect(await isBootstrapStubFile(root, "js/main.js")).toBe(true);

    await writeFile(path.join(root, "js/main.js"), "export function boot() {}\n", "utf8");
    expect(await isBootstrapStubFile(root, "js/main.js")).toBe(false);
  });

  it("removes orphan styles.css only while it is still a stub", async () => {
    const root = await makeTempDir("mokun-orphan-css-");
    await mkdir(path.join(root, "css"), { recursive: true });
    await writeFile(
      path.join(root, "css/styles.css"),
      VANILLA_WEB_STUBS["css/styles.css"]!,
      "utf8"
    );
    expect(await removeOrphanBootstrapStylesheetIfStub(root)).toBe("css/styles.css");
    await expect(access(path.join(root, "css/styles.css"), constants.F_OK)).rejects.toThrow();

    await writeFile(path.join(root, "css/styles.css"), "body { color: red; }\n", "utf8");
    expect(await removeOrphanBootstrapStylesheetIfStub(root)).toBeNull();
    expect(await readFile(path.join(root, "css/styles.css"), "utf8")).toContain("color: red");
  });
});
