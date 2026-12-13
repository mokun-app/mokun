import { describe, expect, it } from "vitest";
import { dropLockEntries } from "./update-bundle-deps.mjs";

describe("update-bundle-deps", () => {
  it("drops every copy of a refreshed package and keeps the rest", () => {
    const lock = {
      packages: {
        "": { name: "stage" },
        "node_modules/hono": { version: "4.0.0" },
        "node_modules/a/node_modules/hono": { version: "3.0.0" },
        "node_modules/@scope/pkg": { version: "1.0.0" },
        "node_modules/honorary": { version: "2.0.0" }
      }
    };
    dropLockEntries(lock, ["hono", "@scope/pkg"]);
    expect(Object.keys(lock.packages)).toEqual(["", "node_modules/honorary"]);
  });
});
