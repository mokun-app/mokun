import { describe, expect, it } from "vitest";
import {
  emptyLibrary,
  otherAppsModel,
  ownModel,
  runningDownload,
  standardFolder
} from "../../test/fixtures/local-models.js";
import {
  diskSize,
  driveOf,
  failureText,
  folderFacts,
  folderName,
  licenseText,
  memorySize,
  modelFacts,
  pagesOf,
  placeText,
  progressText,
  qualityText,
  whereFoundText,
  whereKeptText,
  wordsPerSecond
} from "./local-model-text.js";

const plain = (text: string): string => text.replaceAll("\u00A0", " ");

describe("local model texts", () => {
  it("counts disks in thousands and memory in 1024s", () => {
    expect(plain(diskSize(4_400_000_000))).toBe("4.4 GB");
    expect(plain(diskSize(25_100_000_000))).toBe("25 GB");
    expect(plain(diskSize(640_000_000))).toBe("640 MB");
    expect(plain(memorySize(65_536))).toBe("64 GB");
  });

  it("rounds pages and speed to numbers one would say", () => {
    expect(pagesOf(131_072)).toBe(200);
    expect(pagesOf(8_192)).toBe(15);
    expect(wordsPerSecond(48)).toBe(35);
    expect(wordsPerSecond(2)).toBeNull();
  });

  it("orders the quality levels by bits", () => {
    expect([3, 4, 5.5, 6, 8, 16].map(qualityText)).toEqual([
      "Very compact",
      "Compact",
      "Balanced",
      "Close to original",
      "Original-like",
      "Original-like"
    ]);
  });

  it("writes a license as people do and leaves out a tag that names none", () => {
    expect(licenseText("apache-2.0")).toBe("Apache 2.0");
    expect(licenseText("mit")).toBe("MIT");
    expect(licenseText("other")).toBeNull();
    expect(licenseText(undefined)).toBeNull();
  });

  it("gives the time left only while the download runs", () => {
    expect(plain(progressText(runningDownload))).toBe("9.8 GB of 25 GB · about 6 min left");
    expect(plain(progressText({ ...runningDownload, secondsLeft: 30 }))).toBe(
      "9.8 GB of 25 GB · about 1 min left"
    );
    expect(plain(progressText({ ...runningDownload, phase: "paused" }))).toBe("9.8 GB of 25 GB");
  });

  it("says how much space is missing", () => {
    const full = { ...runningDownload, phase: "failed", failure: "disk-full" } as const;
    expect(plain(failureText({ ...full, missingBytes: 3_000_000_000 }))).toContain("3 GB");
    expect(failureText(full)).not.toContain("undefined");
  });

  it("names the app a model came from, never Mokun itself", () => {
    expect(plain(modelFacts(ownModel))).toBe("Q6 · 25 GB · 131k context");
    expect(plain(modelFacts(otherAppsModel))).toBe("Q4 · 54 GB · 32k context · LM Studio");
  });

  it("names one app's folder, and counts over several", () => {
    expect(whereFoundText([{ source: "lmstudio", models: 4 }])).toBe(
      "4 in LM Studio's folder, no second copy"
    );
    expect(
      whereFoundText([
        { source: "lmstudio", models: 4 },
        { source: "huggingface", models: 2 }
      ])
    ).toBe("6 models, no second copy");
  });

  it("finds the drive of a chosen folder on each system", () => {
    expect(driveOf("d:\\models")).toBe("D:");
    expect(driveOf("/media/dev/Archive/models")).toBe("Archive");
    expect(driveOf("/run/media/dev/Archive/models")).toBe("Archive");
    expect(driveOf("/mnt/data/models")).toBe("data");
    expect(driveOf("/home/dev/models")).toBeNull();
  });

  it("names the drive, and says when it is not connected", () => {
    const folder = { ...standardFolder, standard: false, path: "D:\\models" };
    expect(plain(placeText(folder))).toBe("Drive D:, 210 GB free");
    expect(placeText({ ...folder, connected: false })).toMatch(/not connected$/);
  });

  it("calls an added folder by its name and counts what is in it", () => {
    const added = { ...standardFolder, standard: false, path: "/mnt/data/gguf/", models: 4 };
    expect(folderName(added)).toBe("gguf");
    expect(folderName({ ...added, path: "D:\\models" })).toBe("models");
    expect(folderName(standardFolder)).toBe("Mokun models");
    expect(plain(folderFacts(added))).toBe("Drive data, 210 GB free · 4 models");
  });

  it("says where new models go, after what is wrong", () => {
    const away = { ...standardFolder, path: "/mnt/old", standard: false, downloads: false };
    const folders = [standardFolder, { ...away, connected: false }];
    expect(plain(whereKeptText({ ...emptyLibrary, folders }))).toMatch(
      /^New models go to Mokun models · .*210 GB free · 1 drive missing$/
    );
    expect(whereKeptText(emptyLibrary)).not.toContain("missing");
    const engine = { path: "/opt/llama-server", found: false };
    expect(whereKeptText({ ...emptyLibrary, engine })).toBe(
      "/opt/llama-server is not there anymore."
    );
  });
});
