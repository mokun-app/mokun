import { describe, expect, it } from "vitest";
import {
  batchStepsFromArgs,
  clickOptionsFromArgs,
  emulationFromArgs,
  fieldValueFromArgs,
  regionFromArgs,
  scaleFromArgs
} from "./browser-pane-arg-values.js";

describe("clickOptionsFromArgs", () => {
  it("drops what a plain click already does and reads a modifier string", () => {
    expect(clickOptionsFromArgs({})).toEqual({});
    expect(clickOptionsFromArgs({ button: "left", count: "1" })).toEqual({});
    expect(clickOptionsFromArgs({ button: "middle", count: "3", modifiers: "Shift+ctrl" })).toEqual(
      {
        value: { button: "middle", count: 3, modifiers: ["Shift", "Control"] }
      }
    );
  });

  it("names what it cannot read", () => {
    expect(clickOptionsFromArgs({ count: 1.5 }).problem).toMatch(/count/);
    expect(clickOptionsFromArgs({ modifiers: "Hyper" }).problem).toMatch(/modifiers/);
  });
});

describe("regionFromArgs and scaleFromArgs", () => {
  it("needs all four sides and a scale inside the range", () => {
    expect(regionFromArgs('{"x":"1","y":2,"width":30,"height":"40px"}').value).toEqual({
      x: 1,
      y: 2,
      width: 30,
      height: 40
    });
    expect(regionFromArgs({ x: 1, y: 2, width: 0, height: 5 }).problem).toMatch(/region/);
    expect(regionFromArgs(undefined)).toEqual({});
    expect(scaleFromArgs("0.5").value).toBe(0.5);
    expect(scaleFromArgs(0.05).problem).toMatch(/scale/);
  });
});

describe("emulationFromArgs", () => {
  it("reads an object, a preset name and root keys", () => {
    expect(
      emulationFromArgs({ viewport: { preset: "Tablet", colorScheme: "dark" } }).value
    ).toEqual({
      preset: "tablet",
      colorScheme: "dark"
    });
    expect(emulationFromArgs({ viewport: "mobile" }).value).toEqual({ preset: "mobile" });
    expect(emulationFromArgs({ width: 320, height: 480 }).value).toEqual({
      width: 320,
      height: 480
    });
  });

  it("refuses a half size, an unknown preset and nothing at all", () => {
    for (const args of [{ viewport: { width: 320 } }, { viewport: { preset: "watch" } }, {}]) {
      expect(emulationFromArgs(args).problem).toMatch(/viewport needs/);
    }
  });
});

describe("fieldValueFromArgs and batchStepsFromArgs", () => {
  it("keeps a state, a list and text apart", () => {
    expect(fieldValueFromArgs(true)).toBe(true);
    expect(fieldValueFromArgs('["a","b"]')).toEqual(["a", "b"]);
    expect(fieldValueFromArgs("[draft]")).toBe("[draft]");
    expect(fieldValueFromArgs(3)).toBe("3");
    expect(fieldValueFromArgs([1])).toBeUndefined();
  });

  it("reads steps from an array or its JSON text", () => {
    expect(batchStepsFromArgs('[{"action":"press"}]')).toEqual([{ action: "press" }]);
    expect(batchStepsFromArgs([])).toBeUndefined();
    expect(batchStepsFromArgs("press")).toBeUndefined();
  });
});
