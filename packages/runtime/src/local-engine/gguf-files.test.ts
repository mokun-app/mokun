import { describe, expect, it } from "vitest";

import { hubRepoOf, weightsNameOf } from "../models/weights-name.js";
import { localModelId, readGgufRepository, type GgufFile } from "./gguf-files.js";

const files = (...paths: string[]): GgufFile[] => paths.map((path, i) => ({ path, size: i + 1 }));
const labels = (repo: string, ...paths: string[]) =>
  readGgufRepository(repo, files(...paths)).versions.map((version) => version.label);

describe("readGgufRepository", () => {
  it("reads one folder per version with split files and helpers in between", () => {
    const repo = readGgufRepository(
      "acme/Quill-30B-GGUF",
      files(
        "README.md",
        "UD-Q4_K_XL/Quill-30B-UD-Q4_K_XL-00001-of-00002.gguf",
        "UD-Q4_K_XL/Quill-30B-UD-Q4_K_XL-00002-of-00002.gguf",
        "BF16/Quill-30B-BF16-00002-of-00002.gguf",
        "BF16/Quill-30B-BF16-00001-of-00002.gguf",
        "MTP/mtp-Quill-30B-Q8_0.gguf",
        "MTP/dflash-Quill-30B-Q4_K_M.gguf",
        "engram/Quill-30B-engram-Q8_0.gguf_file",
        "imatrix.gguf_file",
        "mmproj-F32.gguf",
        "mmproj-F16.gguf"
      )
    );
    expect(repo.versions).toMatchObject([
      { label: "UD-Q4_K_XL", quant: "Q4_K_XL", bits: 4, size: 5 },
      { label: "BF16", quant: "BF16", bits: 16, size: 9 }
    ]);
    expect(repo.versions[1]!.files.map((file) => file.path)).toEqual([
      "BF16/Quill-30B-BF16-00001-of-00002.gguf",
      "BF16/Quill-30B-BF16-00002-of-00002.gguf"
    ]);
    expect(repo.projectors[0]!.path).toBe("mmproj-F16.gguf");
    expect(repo.drafts).toHaveLength(2);
  });

  it("reads versions side by side, whatever the maker puts before the quantization", () => {
    expect(
      labels(
        "acme/Quill-30B-GGUF",
        "Quill-30B-GSQ-RCO-IQ2_S.gguf",
        "Quill-30B-UD-Q4_K_XL.gguf",
        "Quill-30B-Q4_K_XL.gguf",
        "Quill-30B-NVFP4.gguf",
        "quill-30b-q8_0.gguf"
      )
    ).toEqual(["GSQ-RCO-IQ2_S", "UD-Q4_K_XL", "Q4_K_XL", "NVFP4", "q8_0"]);
  });

  it("tells the same file name in two folders apart", () => {
    expect(
      labels(
        "acme/Quill-v3-GGUF",
        "Quill-v3-UD-Q4_K_M.gguf",
        "v1/Quill-UD-Q4_K_M.gguf",
        "Quill-v3-Q8_0/Quill-v3-Q8_0.gguf",
        "gguf/Quill-v3-Q6_K.gguf"
      )
    ).toEqual(["UD-Q4_K_M", "v1-UD-Q4_K_M", "Q8_0", "Q6_K"]);
  });

  it("offers no version with a missing part", () => {
    expect(
      labels(
        "acme/Quill-GGUF",
        "Quill-Q4_K_M-00001-of-00002.gguf",
        "Quill-Q8_0-00001-of-00002.gguf",
        "Quill-Q8_0-00002-of-00002.gguf"
      )
    ).toEqual(["Q8_0"]);
  });

  it("does not take adapters, tables or drafts for versions", () => {
    expect(
      labels(
        "acme/Quill-GGUF",
        "Quill-Q4_K_M.gguf",
        "Quill-LoRA-r2-F16.gguf",
        "ngram/Quill-ngram-Q8_0.gguf",
        "Quill-DSpark.gguf",
        "dflash-Quill-Q4_K_M.gguf"
      )
    ).toEqual(["Q4_K_M"]);
  });

  it("keeps a model that carries its draft in its name", () => {
    expect(labels("acme/Quill-MAX-MTP-GGUF", "Quill-MAX-MTP-Q4_K_M.gguf")).toEqual(["Q4_K_M"]);
  });

  it("takes the only file of a repository even without a quantization in its name", () => {
    expect(labels("acme/quill-6gb", "quill-6gb.gguf")).toEqual([""]);
  });

  it("names versions so that their published record is found", () => {
    const id = localModelId("acme/Quill-30B-GGUF", "UD-Q4_K_XL");
    expect(id).toBe("acme/Quill-30B-GGUF:UD-Q4_K_XL");
    expect(hubRepoOf(id)).toBe("acme/Quill-30B-GGUF");
    expect(weightsNameOf(id)).toBe("quill-30b");
  });
});
