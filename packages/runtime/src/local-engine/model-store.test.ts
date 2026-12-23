import { mkdir, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { ggufBytes } from "./gguf-test-support.js";
import { modelRoots, ownModelsDir, otherAppsRoots, type ModelRoot } from "./model-roots.js";
import { installedModels } from "./model-store.js";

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
    expect((await installedModels(roots)).map(({ root }) => root)).toEqual(["own", "lmstudio"]);
    expect(await installedModels(roots, "acme/Wren-2B-GGUF")).toHaveLength(1);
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
  });
});
