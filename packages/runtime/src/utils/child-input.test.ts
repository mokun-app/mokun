import { spawn } from "node:child_process";
import { once } from "node:events";

import { describe, expect, it } from "vitest";

import { childInput } from "./child-input.js";

describe("the input of a child process", () => {
  it("survives a child that ends without reading it", async () => {
    const child = spawn(process.execPath, ["-e", "process.stdin.destroy(); process.exit(3)"], {
      stdio: ["pipe", "ignore", "ignore"]
    });
    const exit = once(child, "exit");
    const failed = once(childInput(child, "test"), "error");
    const input = childInput(child, "test");
    input.write("x".repeat(4 * 1024 * 1024));
    const [code] = (await exit) as [number];
    const [error] = (await failed) as [NodeJS.ErrnoException];

    expect(code).toBe(3);
    expect(["EPIPE", "ECONNRESET"]).toContain(error.code);
    // One listener of its own however often a writer asks, plus none left by `once`.
    expect(input.listenerCount("error")).toBe(1);
  });

  it("is undefined for a child started without one", () => {
    const child = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
    expect(childInput(child, "test")).toBeUndefined();
  });
});
