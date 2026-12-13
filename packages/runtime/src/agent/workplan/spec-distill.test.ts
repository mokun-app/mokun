import { writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { readSpecGoal } from "./spec-distill.js";

describe("readSpecGoal", () => {
  it("reads the spec's own title in any language", async () => {
    const root = await makeTempDir("spec-goal-");
    await writeFile(
      path.join(root, "SPEC.md"),
      "<!-- draft -->\n\n# 在庫管理アプリ\n\n## 受け入れ条件\n- 商品を登録できる\n"
    );
    await writeFile(path.join(root, "notes.md"), "Lista de la compra compartida\n\n- leche\n");
    expect(await readSpecGoal(root, ["SPEC.md"])).toBe("在庫管理アプリ");
    expect(await readSpecGoal(root, ["notes.md"])).toBe("Lista de la compra compartida");
    expect(await readSpecGoal(root, ["missing.md", "notes.md"])).toBe(
      "Lista de la compra compartida"
    );
    expect(await readSpecGoal(root, ["missing.md"])).toBeUndefined();
  });
});
