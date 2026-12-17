import { describe, expect, it } from "vitest";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  VANILLA_WEB_STUBS,
  isBootstrapStubContent,
  isBootstrapStubFile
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
});
