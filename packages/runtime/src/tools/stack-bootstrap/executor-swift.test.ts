import { describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { bootstrapSwiftStack } from "./executor-swift.js";

/** Answers for `runCommand` by program, instead of a real toolchain. */
const scripted = vi.hoisted(() => ({
  run: (_command: string): { code: number; stdout: string; stderr: string } => ({
    code: 0,
    stdout: "",
    stderr: ""
  })
}));

vi.mock("./run-command.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("./run-command.js")>();
  return {
    ...original,
    runCommand: (command: string): ReturnType<typeof original.runCommand> =>
      Promise.resolve(scripted.run(command))
  };
});

describe("bootstrapSwiftStack", () => {
  it("reports a failed xcodebuild that printed nothing as a failure", async () => {
    scripted.run = (command) => ({
      code: command === "xcodebuild" ? 1 : 0,
      stdout: "",
      stderr: ""
    });

    const result = await bootstrapSwiftStack(
      makeTempDirSync("swift-stack-"),
      "swiftui-xcode-macos"
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("xcodebuild failed");
  });

  it("reports the bootstrap as done when both builds pass", async () => {
    scripted.run = () => ({ code: 0, stdout: "", stderr: "" });

    const result = await bootstrapSwiftStack(
      makeTempDirSync("swift-stack-"),
      "swiftui-xcode-macos"
    );

    expect(result).toMatchObject({ ok: true, installed: true });
  });
});
