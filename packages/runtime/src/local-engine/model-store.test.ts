import { existsSync } from "node:fs";
import { mkdir, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { ggufBytes } from "./gguf-test-support.js";
import { modelRoots, ownModelsDir, otherAppsRoots, type ModelRoot } from "./model-roots.js";
import { holdsHome } from "./model-layout.js";
import { installedModels } from "./model-store.js";
import { removeModel } from "./remove-model.js";

const MODEL = ggufBytes({
  "general.architecture": "llama",
  "general.type": "model",
  "llama.context_length": 32_768
});

let home: string;
const put = async (file: string, bytes: Uint8Array | string = MODEL) => {
  const full = path.join(home, file);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes);
  return full;
};
const own = (): ModelRoot => ({ kind: "own", dir: path.join(home, "models") });

beforeEach(async () => {
  home = await makeTempDir("local-models-");
});

describe("installedModels", () => {
  it("lists every version with the file that lets it see", async () => {
    await put("models/acme/Finch-4B-GGUF/Finch-4B-Q4_K_M.gguf");
    await put("models/acme/Finch-4B-GGUF/Finch-4B-Q8_0.gguf");
    await put("models/acme/Finch-4B-GGUF/mmproj-F16.gguf");
    const models = await installedModels([own()]);
    expect(models.map(({ id }) => id)).toEqual([
      "acme/Finch-4B-GGUF:Q4_K_M",
      "acme/Finch-4B-GGUF:Q8_0"
    ]);
    expect(models[0]!.projector?.file).toMatch(/mmproj-F16\.gguf$/);
    expect(models[0]!.header.contextTokens).toBe(32_768);
  });

  it("leaves out unfinished downloads, damaged files and adapters", async () => {
    await put("models/acme/Finch-4B-GGUF/Finch-4B-Q4_K_M.gguf.part");
    await put("models/acme/Finch-4B-GGUF/Finch-4B-Q5_K_M.gguf", "not a model");
    await put(
      "models/acme/Finch-4B-GGUF/Finch-4B-Q6_K.gguf",
      ggufBytes({ "general.architecture": "llama", "general.type": "adapter" })
    );
    expect(await installedModels([own()])).toEqual([]);
  });

  it("is empty while the drive with the models is not connected", async () => {
    expect(await installedModels([{ kind: "own", dir: path.join(home, "gone") }])).toEqual([]);
  });

  it("reads Hugging Face's cache at the commit in use", async () => {
    const blob = await put("hub/models--acme--Finch-4B-GGUF/blobs/abc");
    const snapshots = path.join(home, "hub/models--acme--Finch-4B-GGUF/snapshots");
    await mkdir(path.join(snapshots, "c1"), { recursive: true });
    await symlink(blob, path.join(snapshots, "c1", "Finch-4B-Q4_K_M.gguf"));
    await symlink(blob, path.join(snapshots, "c1", "Finch-4B-Q8_0.gguf"));
    await put("hub/models--acme--Finch-4B-GGUF/refs/main", "c1");
    const root: ModelRoot = { kind: "huggingface", dir: path.join(home, "hub") };
    expect((await installedModels([root])).map(({ id }) => id)).toEqual([
      "acme/Finch-4B-GGUF:Q4_K_M",
      "acme/Finch-4B-GGUF:Q8_0"
    ]);
    await rm(blob);
    expect(await installedModels([root])).toEqual([]);
  });

  it("counts a model Mokun has too as Mokun's", async () => {
    await put("models/acme/Finch-4B-GGUF/Finch-4B-Q4_K_M.gguf");
    await put("lms/acme/Finch-4B-GGUF/Finch-4B-Q4_K_M.gguf");
    await put("lms/acme/Wren-2B-GGUF/Wren-2B-Q4_K_M.gguf");
    const roots: ModelRoot[] = [own(), { kind: "lmstudio", dir: path.join(home, "lms") }];
    expect((await installedModels(roots)).map(({ root }) => root.kind)).toEqual([
      "own",
      "lmstudio"
    ]);
    expect(await installedModels(roots, "acme/Wren-2B-GGUF")).toHaveLength(1);
  });
});

describe("a folder of the user's", () => {
  const added = (): ModelRoot => ({ kind: "folder", dir: path.join(home, "box") });
  const idsIn = async (...roots: ModelRoot[]) => (await installedModels(roots)).map(({ id }) => id);

  it("may hold the files themselves", async () => {
    await put("box/Finch-4B-Q4_K_M.gguf");
    await put("box/Finch-4B-Q8_0.gguf");
    await put("box/Wren-2B-it-heretic-Q4_K_M-00001-of-00002.gguf");
    await put("box/Wren-2B-it-heretic-Q4_K_M-00002-of-00002.gguf");
    await put("box/Wren-2B-it-mmproj-F16.gguf");
    await put("box/mmproj-F16.gguf");
    await put("box/dflash-Finch-4B-Q4_K_M.gguf");
    const models = await installedModels([added()]);
    expect(models.map(({ id, projector }) => [id, projector?.path])).toEqual([
      ["Finch-4B:Q4_K_M", undefined],
      ["Finch-4B:Q8_0", undefined],
      ["Wren-2B-it-heretic:Q4_K_M", "Wren-2B-it-mmproj-F16.gguf"]
    ]);
    expect(await installedModels([added()], "Finch-4B")).toHaveLength(2);
  });

  it("may hold a folder per model, per version or per maker", async () => {
    await put("box/finch/Finch-4B-Q4_K_M.gguf");
    await put("box/finch/mmproj-F16.gguf");
    await put("box/Heron-90B-GGUF/UD-Q4_K_XL/Heron-90B-UD-Q4_K_XL.gguf");
    await put("box/acme/Wren-2B-GGUF/Wren-2B-Q4_K_M.gguf");
    await put("box/deep/er/than/any/one/Lark-1B-Q4_K_M.gguf");
    const models = await installedModels([added()]);
    expect(models.map(({ id }) => id)).toEqual([
      "acme/Wren-2B-GGUF:Q4_K_M",
      "Finch-4B:Q4_K_M",
      "Heron-90B-GGUF:UD-Q4_K_XL"
    ]);
    expect(models[1]!.projector?.path).toBe("mmproj-F16.gguf");
    expect(await installedModels([added()], "acme/Wren-2B-GGUF")).toHaveLength(1);
  });

  it("tells a repository named like a version from a folder per version", async () => {
    await put("box/acme/Finch-4B-F16/Finch-4B-F16.gguf");
    await put("box/acme/Wren-2B-GGUF/Wren-2B-Q4_K_M.gguf");
    await put("box/Lark-1B/Lark-1B-Q4_K_M/Lark-1B-Q4_K_M.gguf");
    await put("box/Heron-90B/Q8_0/weights-Q8_0.gguf");
    const ids = await idsIn(added());
    expect(ids).toContain("acme/Wren-2B-GGUF:Q4_K_M");
    expect(ids.some((id) => id.startsWith("acme/Finch-4B-F16"))).toBe(true);
    expect(ids).toContain("Lark-1B:Q4_K_M");
    expect(ids.some((id) => id.startsWith("Heron-90B:"))).toBe(true);
  });

  it("keeps the side file two loose models share until the last one goes", async () => {
    await put("models/Finch-4B-Q4_K_M.gguf");
    await put("models/Finch-4B-it-Q4_K_M.gguf");
    const eyes = await put("models/Finch-4B-mmproj-F16.gguf");
    const [one, two] = await installedModels([own()]);
    await removeModel(one!, [two!]);
    expect(existsSync(eyes)).toBe(true);
    await removeModel(two!, []);
    expect(existsSync(eyes)).toBe(false);
  });

  it("may be a copy of Hugging Face's cache", async () => {
    await put("box/models--acme--Finch-4B-GGUF/snapshots/c1/Finch-4B-Q4_K_M.gguf");
    expect(await idsIn(added())).toEqual(["acme/Finch-4B-GGUF:Q4_K_M"]);
  });

  it("lists a file once, however many folders lead to it", async () => {
    await put("box/acme/Finch-4B-GGUF/Finch-4B-Q4_K_M.gguf");
    const within: ModelRoot = { kind: "folder", dir: path.join(home, "box", "acme") };
    expect(await idsIn(added(), within)).toEqual(["acme/Finch-4B-GGUF:Q4_K_M"]);
  });

  it("is not searched when it holds everything of the user", async () => {
    expect(holdsHome("/", "/home/alice")).toBe(true);
    expect(holdsHome("/home/alice", "/home/alice")).toBe(true);
    expect(holdsHome("/home/alice/models", "/home/alice")).toBe(false);
    expect(holdsHome("/mnt/data", "/home/alice")).toBe(false);
    await mkdir(path.join(home, "box"));
    await symlink("/", path.join(home, "box", "everything"));
    expect(await idsIn(added())).toEqual([]);
  });

  it("is never emptied by Mokun, and a loose model of its own goes alone", async () => {
    const theirs = await put("box/Finch-4B-Q4_K_M.gguf");
    const [model] = await installedModels([added()]);
    await expect(removeModel(model!, [])).rejects.toThrow("own folder");
    expect(existsSync(theirs)).toBe(true);
    await put("models/Finch-4B-Q4_K_M.gguf");
    const [loose] = await installedModels([own()]);
    await removeModel(loose!, []);
    expect(existsSync(loose!.file)).toBe(false);
    expect(existsSync(path.join(home, "models"))).toBe(true);
  });
});

describe("model folders", () => {
  it("finds LM Studio's folder where the user moved it", async () => {
    const base = path.join(home, "apps", "lm-studio");
    const downloads = path.join(home, "big-drive");
    await mkdir(downloads);
    await put(".lmstudio-home-pointer", base);
    await put("apps/lm-studio/settings.json", JSON.stringify({ downloadsFolder: downloads }));
    expect(otherAppsRoots(home, {})).toEqual([{ kind: "lmstudio", dir: downloads }]);
  });

  it("uses only Mokun's own folder unless the user says otherwise", async () => {
    await mkdir(path.join(home, ".lmstudio", "models"), { recursive: true });
    expect(modelRoots({}, home)).toEqual([{ kind: "own", dir: ownModelsDir({}, home) }]);
    expect(modelRoots({ useOtherAppsModels: true }, home)).toHaveLength(2);
  });

  it("still lists what is in the standard folder after another one was chosen", () => {
    expect(modelRoots({ modelsDir: "/chosen" }, home)).toEqual([
      { kind: "own", dir: "/chosen" },
      { kind: "own", dir: ownModelsDir({}, home) }
    ]);
    expect(modelRoots({ modelsDir: "/a", moreModelDirs: ["/a", "/b"] }, home).slice(2)).toEqual([
      { kind: "folder", dir: "/b" }
    ]);
  });
});
