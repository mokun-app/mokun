import { describe, expect, it } from "vitest";

import { readArchitectures, readRequirements, readShape } from "./update-splash-models.mjs";

describe("update-splash-models", () => {
  it("reads the architecture table", () => {
    const source = `ARCHITECTURES = {\n    "bird": Architecture("bird_text", moe=False),\n    "ant": Architecture(\n        "ant",\n        moe=True,\n    ),\n}\nOTHER = {\n    "cat": Architecture("x"),\n}\n`;
    expect(readArchitectures(source)).toEqual(["ant", "bird"]);
    expect(() => readArchitectures("")).toThrow("no architectures");
  });

  it("reads chip and macOS over a line break, and says when they are gone", () => {
    expect(readRequirements("for an Apple M3 or newer on\nmacOS 26.4 or later, open")).toEqual({
      appleChip: 3,
      macOS: "26.4"
    });
    expect(() => readRequirements("for any Mac")).toThrow("README");
  });

  it("takes the shape from the model's header, else from its draft", () => {
    const metadata = {
      "general.architecture": "bird",
      "bird.block_count": 41,
      "bird.nextn_predict_layers": 1,
      "bird.embedding_length": 2048
    };
    expect(readShape(metadata, null)).toEqual({ width: 2048, layers: 40 });
    expect(readShape(null, { hidden_size: 5120, num_target_layers: 64 })).toEqual({
      width: 5120,
      layers: 64
    });
    expect(readShape({}, { hidden_size: 5120 })).toBeNull();
  });
});
