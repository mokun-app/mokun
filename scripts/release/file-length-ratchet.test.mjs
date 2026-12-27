import { describe, expect, it } from "vitest";
import { grownRows, staleRows } from "./file-length-ratchet.mjs";
import { measureRustFunctions } from "./rust-source-scan.mjs";

const file = "apps/tauri-gui/src-tauri/src/sample.rs";
const measure = (bodyLines) => {
  const source = `fn long() {\n${"    step();\n".repeat(bodyLines)}}\n`;
  return Object.fromEntries(
    measureRustFunctions(source, 81).map((fn) => [`${file}#${fn.key}`, fn.length])
  );
};

describe("size ratchet comparison", () => {
  const baseline = { [file]: 500, [`${file}#long`]: 92 };

  it("passes an unchanged tree", () => {
    const current = { [file]: 500, ...measure(90) };
    expect(grownRows(current, baseline)).toEqual([]);
    expect(staleRows(current, baseline)).toEqual([]);
  });

  it("fails a grown or new Rust file and function", () => {
    const current = { [file]: 501, ...measure(91), "other.rs": 400 };
    expect(grownRows(current, baseline)).toEqual([
      `${file}: 501 > baseline 500`,
      `${file}#long: 93 > baseline 92`,
      "other.rs: 400 > baseline 0"
    ]);
  });

  it("demands a lower row for a shrunk or vanished Rust entry", () => {
    const current = { [file]: 450, ...measure(10) };
    expect(staleRows(current, baseline)).toEqual([
      `${file}: 450 < baseline 500`,
      `${file}#long: gone < baseline 92`
    ]);
  });

  it("lets a shrunk TypeScript row stand while its entry is in the class", () => {
    expect(staleRows({ "a.ts": 450 }, { "a.ts": 500 })).toEqual([]);
  });
});
