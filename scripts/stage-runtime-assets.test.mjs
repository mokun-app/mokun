import { describe, expect, it } from "vitest";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { MODEL_ASSETS, onnxBasename, resolveModelFileSet } from "./stage-model-assets.mjs";
import { sha256File, verifyModelDigests } from "./lib/verify-model-digests.mjs";
import {
  isWindowsTarget,
  pythonLayout,
  resolveRuntimeAsset,
  resolveWheelSet
} from "./stage-python-runtime.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const readPin = (name) => JSON.parse(readFileSync(path.join(ROOT, "scripts", name), "utf8"));

/** Every target a product ships: the macOS app plus the Tauri release matrix. */
const SHIPPING_TARGETS = [
  "aarch64-apple-darwin",
  "x86_64-unknown-linux-gnu",
  "aarch64-unknown-linux-gnu",
  "x86_64-pc-windows-msvc"
];

describe("python runtime pins", () => {
  const runtimePin = readPin("python-runtime-pin.json");
  const packagesPin = readPin("python-packages-pin.json");

  it.each(SHIPPING_TARGETS)("pins an interpreter and a complete wheel closure for %s", (target) => {
    const runtime = resolveRuntimeAsset(runtimePin, target);
    expect(runtime.asset).toContain(target);
    expect(runtime.sha256).toMatch(/^[0-9a-f]{64}$/);

    const wheels = resolveWheelSet(packagesPin, target);
    expect(wheels.map((w) => w.name)).toEqual(Object.keys(packagesPin.packages));
    for (const wheel of wheels) {
      expect(wheel.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(wheel.wheel.startsWith(`${wheel.name.replaceAll("-", "_")}-${wheel.version}-`)).toBe(
        true
      );
      expect(wheel.wheel).toMatch(/-(cp313-cp313|py3-none|py2\.py3-none)-/);
    }
  });

  it("fails loudly for an unpinned target", () => {
    expect(() => resolveRuntimeAsset(runtimePin, "riscv64-unknown-linux-gnu")).toThrow(/no asset/);
    expect(() => resolveWheelSet(packagesPin, "riscv64-unknown-linux-gnu")).toThrow(
      /no pandas wheel/
    );
  });

  it("maps the install_only layout per OS", () => {
    expect(isWindowsTarget("x86_64-pc-windows-msvc")).toBe(true);
    expect(pythonLayout("x86_64-pc-windows-msvc", "3.13.15")).toMatchObject({
      bin: "python.exe",
      sitePackages: "Lib/site-packages"
    });
    expect(pythonLayout("x86_64-unknown-linux-gnu", "3.13.15")).toMatchObject({
      bin: "bin/python3",
      sitePackages: "lib/python3.13/site-packages"
    });
  });
});

describe("model asset pins", () => {
  it.each(MODEL_ASSETS)("pins revision and the staged file set for $label", (asset) => {
    const pin = readPin(path.basename(asset.pin));
    expect(pin.revision).toMatch(/^[0-9a-f]{40}$/);
    const files = Object.keys(pin.fileDigests);
    // transformers.js models: config + the dtype graph; other layouts (OCR) name their probe file.
    expect(files).toContain(asset.probe ?? "config.json");
    if (!asset.probe) expect(files).toContain(`onnx/${onnxBasename(pin.dtype)}.onnx`);
    for (const digest of Object.values(pin.fileDigests)) expect(digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it("derives the dtype file set when a pin has no digests", () => {
    const source = makeTempDirSync("mokun-model-set-");
    mkdirSync(path.join(source, "onnx"), { recursive: true });
    writeFileSync(path.join(source, "config.json"), "{}");
    writeFileSync(path.join(source, "tokenizer.json"), "{}");
    writeFileSync(path.join(source, "onnx", "model_q4.onnx_data"), "");

    expect(resolveModelFileSet({ dtype: "q4" }, source).sort()).toEqual(
      ["config.json", "onnx/model_q4.onnx", "onnx/model_q4.onnx_data", "tokenizer.json"].sort()
    );
    expect(onnxBasename("q8")).toBe("model_quantized");
  });

  it("verifies pinned files of any extension, not only ONNX/JSON", () => {
    const dest = makeTempDirSync("mokun-model-verify-");
    mkdirSync(path.join(dest, "languages", "latin"), { recursive: true });
    writeFileSync(path.join(dest, "languages", "latin", "dict.txt"), "a\nb\n");
    writeFileSync(path.join(dest, "config.json"), "{}");
    const pin = {
      fileDigests: {
        "config.json": sha256File(path.join(dest, "config.json")),
        "languages/latin/dict.txt": sha256File(path.join(dest, "languages", "latin", "dict.txt"))
      }
    };
    const outPath = path.join(dest, "digests.json");

    expect(verifyModelDigests({ pin, dest, outPath })).toMatchObject({ ok: true, mismatches: [] });
    expect(JSON.parse(readFileSync(outPath, "utf8")).fileDigests).toHaveProperty(
      "languages/latin/dict.txt"
    );

    writeFileSync(path.join(dest, "languages", "latin", "dict.txt"), "tampered\n");
    expect(verifyModelDigests({ pin, dest, outPath }).mismatches).toEqual([
      "languages/latin/dict.txt"
    ]);
  });
});
