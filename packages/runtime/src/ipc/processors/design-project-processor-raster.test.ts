import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import type { IpcServerDeps } from "../ipc-server-deps.js";

vi.mock("../../projects/design-cover.js", () => ({
  designProjectCover: vi.fn(async () => {
    throw new Error("raster crashed");
  })
}));
vi.mock("../../design/design-catalog-preview.js", () => ({
  designCatalogPreview: vi.fn(async () => {
    throw new Error("raster crashed");
  })
}));

const { handleDesignProjectAction } = await import("./design-project-processor.js");
const { designCatalogPreview } = await import("../../design/design-catalog-preview.js");

describe("design-project-processor: raster failures", () => {
  const context = (root: string) => ({
    deps: { resolveChatProjectRootById: () => root } as unknown as IpcServerDeps,
    broadcastSessionListUpdated: () => {}
  });

  it("answers a crashed cover render with a typed failure", async () => {
    const outcome = await handleDesignProjectAction(
      context(makeTempDirSync("mokun-cover-throw-")),
      "getDesignProjectCover",
      { id: "p1" }
    );
    expect(outcome).toMatchObject({
      handled: true,
      result: { success: false, code: "render_failed", cover: null }
    });
  });

  it("answers a crashed preview render with a typed failure", async () => {
    const outcome = await handleDesignProjectAction(
      context(makeTempDirSync("mokun-preview-throw-")),
      "getDesignCatalogPreview",
      { kind: "template", id: "landing" }
    );
    expect(outcome).toMatchObject({
      handled: true,
      result: { success: false, code: "render_failed", jpeg: null }
    });
  });

  it("hands the system a template tile is drawn in to the preview owner", async () => {
    vi.mocked(designCatalogPreview).mockResolvedValueOnce("anBlZw==");
    const outcome = await handleDesignProjectAction(
      context(makeTempDirSync("mokun-preview-system-")),
      "getDesignCatalogPreview",
      { kind: "template", id: "landing", system: " carbon ", locale: "de" }
    );
    expect(outcome).toMatchObject({ handled: true, result: { success: true, jpeg: "anBlZw==" } });
    expect(designCatalogPreview).toHaveBeenLastCalledWith(
      { kind: "template", id: "landing", locale: "de", system: "carbon" },
      {}
    );
  });
});
