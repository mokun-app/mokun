import { writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  officeSidecarPath,
  readOfficeRenderBaseline,
  replacedEditsNote,
  saveOfficeSidecar,
  type OfficeSidecarTarget
} from "./office-sidecar.js";

async function target(name = "book.xlsx"): Promise<OfficeSidecarTarget> {
  const root = await makeTempDir("mokun-office-sidecar-");
  const abs = path.join(root, name);
  return {
    abs,
    sidecarAbs: officeSidecarPath(abs),
    sidecarCheckpointPath: `.mokun/specs/${name}.office.json`
  };
}

/** One render: the artifact bytes, then its spec — the order every Office creator saves in. */
async function render(
  t: OfficeSidecarTarget,
  spec: unknown,
  bytes = `zip ${Date.now()}`,
  kind: "xlsx" | "docx" = "xlsx"
) {
  const baseline = await readOfficeRenderBaseline(t);
  await writeFile(t.abs, bytes);
  return { baseline, ...(await saveOfficeSidecar(t, kind, spec, undefined, baseline)) };
}

describe("office sidecar — unchanged render signal", () => {
  it("a first render is a change", async () => {
    const t = await target();
    const first = await render(t, { sheets: [{ columns: ["A"], rows: [[1]] }] });
    expect(first.baseline).toEqual({ editedSinceRender: false });
    expect(first.unchanged).toBe(false);
  });

  it("the same spec rendered again is unchanged, whatever its key order or undefined members", async () => {
    const t = await target();
    await render(
      t,
      { theme: { font: "Inter" }, sheets: [{ name: "Q1", columns: ["A"], rows: [[1]] }] },
      "zip v1"
    );
    // New bytes (zip timestamps), same content: key order and undefined members are not content.
    const again = await render(
      t,
      {
        sheets: [{ rows: [[1]], columns: ["A"], name: "Q1", widths: undefined }],
        theme: { font: "Inter" }
      },
      "zip v2"
    );
    expect(again.baseline.rendered?.kind).toBe("xlsx");
    expect(again.unchanged).toBe(true);
  });

  it("a different spec is a change", async () => {
    const t = await target();
    await render(t, { sheets: [{ columns: ["A"], rows: [[1]] }] });
    expect((await render(t, { sheets: [{ columns: ["A"], rows: [[2]] }] })).unchanged).toBe(false);
  });

  it("a file edited after its render is not unchanged — the same spec rendered again reverts that edit", async () => {
    const t = await target();
    const spec = { sheets: [{ columns: ["A"], rows: [[1]] }] };
    await render(t, spec);
    await writeFile(t.abs, "edited outside the spec");
    const again = await render(t, spec);
    expect(again.baseline).toEqual({ editedSinceRender: true });
    expect(again.unchanged).toBe(false);
    expect(replacedEditsNote(again.baseline)).toContain("not in the new file");
  });

  it("a deleted file or another kind is a change", async () => {
    const t = await target();
    const spec = { blocks: [{ paragraph: "x" }] };
    await render(t, spec, "zip", "docx");
    expect((await render(t, spec, "zip", "xlsx")).unchanged).toBe(false);

    const gone = await target("gone.docx");
    await render(gone, spec, "zip", "docx");
    const { rm } = await import("node:fs/promises");
    await rm(gone.abs);
    expect((await readOfficeRenderBaseline(gone)).rendered).toBeUndefined();
  });

  it("has no replaced-edits note while the file is what its spec rendered", async () => {
    const t = await target();
    await render(t, { sheets: [] });
    expect(replacedEditsNote(await readOfficeRenderBaseline(t))).toBe("");
  });
});
