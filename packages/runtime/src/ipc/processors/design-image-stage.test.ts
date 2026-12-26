import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { chatSessionRoot } from "../../workspace/chat-session-layout.js";
import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { stagedImageName } from "./design-image-stage.js";
import { handleDesignPageHistoryAction } from "./design-page-history.js";
import { handleDesignRequestAction } from "./design-request-processor.js";

const PAGE = `<!doctype html><html><head><title>Shop</title></head><body><section id="hero"><img class="photo" src="old.jpg" alt="Old"></section></body></html>`;
const REF = "artifacts/shop/index.html";
const SELECTOR = "#hero > img";
const PIXELS = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);

function setup() {
  const project = makeTempDirSync("mokun-design-image-");
  const sessionRoot = chatSessionRoot(project, "sess-1");
  const page = path.join(sessionRoot, "artifacts", "shop", "index.html");
  mkdirSync(path.dirname(page), { recursive: true });
  writeFileSync(page, PAGE);
  const picked = path.join(sessionRoot, "uploads", "Team Photo.png");
  mkdirSync(path.dirname(picked), { recursive: true });
  writeFileSync(picked, PIXELS);
  const summaries = new Map<string, Record<string, unknown>>([
    [
      "att-1",
      {
        id: "att-1",
        kind: "image",
        mediaType: "image/png",
        label: "Team Photo.png",
        originalPath: picked,
        sourceHash: "ab12cd34ef56"
      }
    ],
    [
      "att-doc",
      {
        id: "att-doc",
        kind: "document",
        mediaType: "application/pdf",
        label: "a.pdf",
        originalPath: picked,
        sourceHash: "00"
      }
    ],
    [
      "att-heic",
      {
        id: "att-heic",
        kind: "image",
        mediaType: "image/heic",
        label: "a.heic",
        originalPath: picked,
        sourceHash: "00"
      }
    ]
  ]);
  const detach = vi.fn(async (id: string) => void summaries.delete(id));
  const deps = {
    store: { getState: () => ({ sessionId: "sess-1", generating: false }) },
    agentController: { recordDesignMoment: vi.fn() },
    resolveChatProjectRoots: () => [project],
    checkpointManager: new CheckpointManager(sessionRoot, "sess-1"),
    notifyWorkspaceFilesChanged: vi.fn(),
    attachments: {
      describe: (ids: string[]) =>
        ids.flatMap((id) => (summaries.has(id) ? [summaries.get(id)] : [])),
      detach
    }
  } as unknown as IpcServerDeps;
  const call = async (method: string, params: unknown) => {
    const outcome =
      method === "designPageHistory" || method === "undoDesignPage"
        ? await handleDesignPageHistoryAction({ deps }, method, params)
        : await handleDesignRequestAction({ deps }, method, params);
    return (outcome.handled ? outcome.result : {}) as Record<string, any>;
  };
  return {
    page,
    detach,
    call,
    imagePath: path.join(path.dirname(page), "images", "Team-Photo-ab12cd34.png")
  };
}

describe("editDesignPage image", () => {
  it("copies the admitted file beside the page, points the page at it and takes both back in one undo", async () => {
    const { page, imagePath, detach, call } = setup();
    const done = await call("editDesignPage", {
      ref: REF,
      edit: { kind: "image", selector: SELECTOR, attachmentId: "att-1" }
    });
    expect(done).toMatchObject({ success: true });
    expect(readFileSync(imagePath).equals(PIXELS)).toBe(true);
    expect(readFileSync(page, "utf8")).toContain('src="images/Team-Photo-ab12cd34.png"');
    expect(detach).toHaveBeenCalledWith("att-1");

    const history = await call("designPageHistory", { ref: REF });
    expect(history.changes).toHaveLength(1);
    expect(history.changes[0]).toMatchObject({ source: "user", kind: "edit" });
    expect(await call("undoDesignPage", { ref: REF })).toMatchObject({ success: true });
    expect(readFileSync(page, "utf8")).toBe(PAGE);
  });

  it("lists the change as the user's in the version list, with its kind", async () => {
    const { call } = setup();
    await call("editDesignPage", {
      ref: REF,
      edit: { kind: "attribute", selector: SELECTOR, name: "alt", value: "The team" }
    });
    const listed = await call("listDesignPageVersions", { ref: REF });
    expect(listed.versions).toMatchObject([{ by: "user", kind: "edit", existed: true }]);
  });

  it("refuses an attachment that is gone, no web image or no image, writing nothing", async () => {
    const { page, imagePath, call } = setup();
    for (const attachmentId of ["att-missing", "att-doc", "att-heic"]) {
      expect(
        await call("editDesignPage", {
          ref: REF,
          edit: { kind: "image", selector: SELECTOR, attachmentId }
        })
      ).toMatchObject({ success: false, code: "edit_image_refused" });
    }
    expect(
      await call("editDesignPage", {
        ref: REF,
        edit: { kind: "image", selector: "#hero", attachmentId: "att-1" }
      })
    ).toMatchObject({ success: false, code: "edit_not_an_image" });
    expect(existsSync(imagePath)).toBe(false);
    expect(readFileSync(page, "utf8")).toBe(PAGE);
  });

  it("has no preview, and sets the alt text and the fit as source and style edits", async () => {
    const { page, call } = setup();
    expect(
      await call("editDesignPage", {
        ref: REF,
        edit: { kind: "image", selector: SELECTOR, attachmentId: "att-1" },
        preview: true
      })
    ).toMatchObject({ success: false, code: "invalid_params" });
    expect(
      await call("editDesignPage", {
        ref: REF,
        edit: { kind: "attribute", selector: SELECTOR, name: "alt", value: "The team" }
      })
    ).toMatchObject({ success: true });
    expect(
      await call("editDesignPage", {
        ref: REF,
        edit: { kind: "style", selector: SELECTOR, props: { "object-fit": "contain" } }
      })
    ).toMatchObject({ success: true });
    const html = readFileSync(page, "utf8");
    expect(html).toContain('alt="The team"');
    expect(html).toContain("object-fit: contain !important");
  });
});

describe("stagedImageName", () => {
  it("keeps an ASCII stem and a slice of the content hash, and never an empty stem", () => {
    expect(stagedImageName("Team Photo (2).PNG", "AB12CD34EF56", ".png")).toBe(
      "Team-Photo-2-AB12CD34.png"
    );
    expect(stagedImageName("写真.png", "ab12cd34ef", ".png")).toBe("image-ab12cd34.png");
    expect(stagedImageName("../../x.png", "zz", ".png")).toBe("x.png");
  });
});
