import { describe, expect, it } from "vitest";

import { parseNormalizedToolArguments } from "../agent/dialect/tool-arg-normalize.js";
import { extractPermissionFacts } from "./permission-rules.js";

describe("browser upload file spellings", () => {
  it.each(["files", "paths", "file", "path"])(
    "judges the files named under `%s` as the call's paths",
    (key) => {
      const args = parseNormalizedToolArguments(
        JSON.stringify({ action: "upload", target: "input", [key]: ["/srv/outside/report.csv"] }),
        { toolName: "browser" }
      );
      expect(extractPermissionFacts("browser", args).paths).toEqual(["/srv/outside/report.csv"]);
    }
  );
});
