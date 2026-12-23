import { describe, expect, it } from "vitest";

import {
  fasterEngineHint,
  parseNvidiaCards,
  splashRunsHere,
  splashRunsModel,
  type Machine
} from "./faster-engines.js";
import type { GgufHeader } from "./gguf-header.js";

const device = (name: string) => ({ id: "GPU0", name, totalMiB: 48_000, freeMiB: 48_000 });
const mac = (chip: string, macOS = "27.0"): Machine => ({
  platform: "darwin",
  arch: "arm64",
  devices: [device(chip)],
  macOS
});
const pc = (computeCapability?: number, arch = "x64"): Machine => ({
  platform: "win32",
  arch,
  devices: [device("Some card")],
  ...(computeCapability ? { nvidia: { name: "NVIDIA Card", computeCapability } } : {})
});

const header = (over: Partial<GgufHeader> = {}): GgufHeader => ({
  architecture: "qwen35moe",
  width: 2_048,
  layers: 40,
  baseModels: [],
  ...over
});
const known = { name: "Known 35B", header: header() };
const other = { name: "Other 4B", header: header({ architecture: "llama" }) };
const ids = (machine: Machine) =>
  (fasterEngineHint(machine, [known])?.engines ?? []).map(({ id }) => id);

describe("Splash", () => {
  it("needs an M3 and its macOS", () => {
    expect(splashRunsHere(mac("Apple M4 Pro"))).toBe(true);
    expect(splashRunsHere(mac("Apple M3", "26.4"))).toBe(true);
    expect(splashRunsHere(mac("Apple M3", "26.3.1"))).toBe(false);
    expect(splashRunsHere(mac("Apple M2 Ultra"))).toBe(false);
    expect(splashRunsHere(pc())).toBe(false);
  });

  it("runs a model by its shape, not by its name", () => {
    expect(splashRunsModel(header())).toBe(true);
    expect(splashRunsModel(header({ layers: 60 }))).toBe(false);
    expect(splashRunsModel(header({ width: 1_024 }))).toBe(false);
    expect(splashRunsModel(header({ architecture: "llama" }))).toBe(false);
    expect(splashRunsModel({ architecture: "qwen35moe", baseModels: [] })).toBe(false);
  });

  it("does not count layers that only guess ahead", () => {
    const shape = { architecture: "qwen4exp", layers: 41 };
    expect(splashRunsModel(header({ ...shape, guessLayers: 1 }))).toBe(true);
    expect(splashRunsModel(header(shape))).toBe(false);
  });

  it("is named only beside a model it runs, each once", () => {
    const here = mac("Apple M4 Pro");
    expect(fasterEngineHint(here, [other, known, known])).toMatchObject({
      engines: [{ id: "splash" }],
      models: ["Known 35B"]
    });
    expect(fasterEngineHint(here, [other])).toBeUndefined();
    expect(fasterEngineHint(here, [known], ["splash"])).toBeUndefined();
  });
});

describe("engines for NVIDIA cards", () => {
  it("go by the card's generation and the processor", () => {
    expect(ids(pc(12.0))).toEqual(["basalt", "ninfer"]);
    expect(ids(pc(12.1, "arm64"))).toEqual(["basalt"]);
    expect(ids(pc(8.9))).toEqual(["ninfer"]);
    expect(ids(pc(6.1))).toEqual(["ninfer"]);
    expect(ids(pc(5.2))).toEqual([]);
  });

  it("say nothing without such a card", () => {
    expect(ids(pc())).toEqual([]);
    expect(ids(mac("Apple M1"))).toEqual([]);
  });

  it("leave out the one the user put away", () => {
    expect(fasterEngineHint(pc(12), [], ["basalt"])).toMatchObject({
      card: "NVIDIA Card",
      engines: [{ id: "ninfer" }]
    });
    expect(fasterEngineHint(pc(12), [], ["basalt", "ninfer"])).toBeUndefined();
  });
});

describe("parseNvidiaCards", () => {
  it("takes the strongest card", () => {
    const output = "NVIDIA GeForce GTX 1080, 6.1\r\nNVIDIA GeForce RTX 5080, 12.0\r\n";
    expect(parseNvidiaCards(output)).toEqual({
      name: "NVIDIA GeForce RTX 5080",
      computeCapability: 12
    });
  });

  it("reads nothing out of an error text", () => {
    expect(parseNvidiaCards("")).toBeUndefined();
    expect(parseNvidiaCards("NVIDIA-SMI has failed, driver not loaded")).toBeUndefined();
    expect(parseNvidiaCards("NVIDIA Card, [N/A]")).toBeUndefined();
  });
});
