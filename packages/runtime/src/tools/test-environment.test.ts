import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { environmentBlockedReason, testScriptStartsExternalService } from "./test-environment.js";
import { resolveProjectTestCommand } from "./project-test-resolve.js";

describe("testScriptStartsExternalService", () => {
  it("finds a container start in the script, its hooks and scripts it runs", () => {
    expect(testScriptStartsExternalService({ scripts: { test: "jest" } })).toBe(false);
    expect(
      testScriptStartsExternalService({ scripts: { test: "docker compose up -d && jest" } })
    ).toBe(true);
    expect(
      testScriptStartsExternalService({
        scripts: { test: "jest", pretest: "npm run db:up", "db:up": "docker run -p 5432:5432 pg" }
      })
    ).toBe(true);
    expect(
      testScriptStartsExternalService({
        scripts: { test: "npm run test:e2e", "test:e2e": "podman-compose up" }
      })
    ).toBe(true);
  });

  it("does not treat an argument or a comment-like mention as a start", () => {
    expect(testScriptStartsExternalService({ scripts: { test: "grep docker README.md" } })).toBe(
      false
    );
    expect(testScriptStartsExternalService({ scripts: { test: "npm run test" } })).toBe(false);
    expect(testScriptStartsExternalService(null)).toBe(false);
  });
});

describe("environmentBlockedReason", () => {
  it("classifies port, daemon and simulator failures", () => {
    expect(
      environmentBlockedReason("Bind for 0.0.0.0:5432 failed: port is already allocated")
    ).toMatch(/port/);
    expect(environmentBlockedReason("Cannot connect to the Docker daemon at unix:///x")).toMatch(
      /daemon/
    );
    expect(environmentBlockedReason("CoreSimulatorService connection became invalid")).toMatch(
      /simulator/
    );
  });

  it("classifies a test target whose runtime the machine lacks", () => {
    const output = [
      "Passed!  - Failed:     0, Passed:   12, Skipped:     0, Total:   12 - Ledger.Tests.dll (net10.0)",
      "Testhost process for source(s) '/work/Ledger.Tests/bin/Debug/net8.0/Ledger.Tests.dll' exited with error: You must install or update .NET to run this application.",
      "Framework: 'Microsoft.NETCore.App', version '8.0.0' (arm64)"
    ].join("\n");
    expect(environmentBlockedReason(output)).toMatch(/runtime is not installed/);
    expect(
      environmentBlockedReason(
        "The framework 'Microsoft.NETCore.App', version '9.0.0' (arm64) was not found."
      )
    ).toMatch(/runtime/);
  });

  it("leaves an assertion failure a code failure", () => {
    expect(environmentBlockedReason("expected 2 to equal 3")).toBeNull();
  });
});

describe("resolveProjectTestCommand with a service-starting test script", () => {
  it("is skipped, never run by the harness", async () => {
    const root = await makeTempDir("mokun-test-env-");
    await mkdir(path.join(root, "node_modules"), { recursive: true });
    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ scripts: { test: "docker compose up -d db && jest --runInBand" } }),
      "utf8"
    );
    const resolved = await resolveProjectTestCommand(root, { checkCommands: [] });
    expect("skipped" in resolved && resolved.skipReason).toMatch(/external services/);
  });
});
