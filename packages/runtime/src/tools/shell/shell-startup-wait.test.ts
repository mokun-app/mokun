import { symlinkSync } from "node:fs";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { LatencyModel } from "../../utils/learned-deadline.js";
import {
  noteShellOutlivedWait,
  observeShellRun,
  resolveShellStartupWaitMs,
  shellKind
} from "./shell-startup-wait.js";
import { extractTestFailureCatalog } from "./shell-result-interpretation.js";

const CAP = 120_000;
const WS = "/work/alpha";

describe("shell-startup-wait", () => {
  it.each([
    ["pytest -q | tail -20", "shell:pytest"],
    ["venv/bin/python manage.py test", "shell:python:manage.py:test"],
    ["python -m unittest", "shell:python:unittest"],
    ["bundle exec rspec", "shell:bundle:exec:rspec"],
    ["pnpm -r test", "shell:pnpm:test"],
    ["pnpm --filter web test", "shell:pnpm:test"],
    ["mvn test", "shell:mvn:test"],
    ["./gradlew test", "shell:gradlew:test"],
    ["dotnet test", "shell:dotnet:test"],
    ["xcodebuild test", "shell:xcodebuild:test"],
    ["make test", "shell:make:test"],
    ["npx playwright test", "shell:npx:playwright:test"],
    ["npx vitest run src/a.test.ts", "shell:npx:vitest:run"],
    ["deno test", "shell:deno:test"],
    ["tox", "shell:tox"],
    ["node --test", "shell:node"],
    ["go build", "shell:go:build"],
    ["go test ./...", "shell:go:test"],
    ["docker build", "shell:docker:build"],
    ["docker compose up", "shell:docker:compose:up"],
    ["cd app && pytest", "shell:pytest"],
    ["npm test 2>&1 | tail -20", "shell:npm:test"],
    ["npm run dev", "shell:npm:run:dev"],
    ["npm run build", "shell:npm:run:build"],
    ["CI=1 npx vitest run", "shell:npx:vitest:run"],
    ["timeout 300 cargo test", "shell:cargo:test"],
    ["cargo test --release", "shell:cargo:test"],
    ["make -j8", "shell:make"],
    ["sleep 5 && curl -s localhost:3000/health", "shell:sleep"]
  ])("keys %s as %s", (command, key) => {
    expect(`shell:${shellKind(command)}`).toBe(key);
  });

  const run = (command: string, ms: number, model: LatencyModel, ws = WS): void =>
    observeShellRun(
      { command, origin: "exec", status: "completed", startedAt: 0, endedAt: ms },
      ws,
      model
    );

  it("waits the cap in a workspace with no history", () => {
    expect(resolveShellStartupWaitMs("npm test | tail", WS, undefined, new LatencyModel())).toBe(
      CAP
    );
  });

  it("waits the headroom over the slowest settled run of the kind, per workspace", () => {
    const model = new LatencyModel();
    run("npm test", 2_000, model);
    run("npm test", 9_000, model);
    expect(resolveShellStartupWaitMs("npm test 2>&1", WS, undefined, model)).toBe(18_000);
    run("npm test", 1_000, model, "/work/beta");
    expect(resolveShellStartupWaitMs("npm test", "/work/beta", undefined, model)).toBe(5_000);
  });

  it("learns the p95 once a kind has enough samples", () => {
    const model = new LatencyModel();
    for (let i = 0; i < 24; i++) run("npm test", 9_000, model);
    run("npm test", 60_000, model);
    expect(resolveShellStartupWaitMs("npm test", WS, undefined, model)).toBe(18_000);
  });

  it("gives a new kind the workspace pool, not the cap", () => {
    const model = new LatencyModel();
    run("ls", 1_000, model);
    run("git status", 3_000, model);
    expect(resolveShellStartupWaitMs("npm init", WS, undefined, model)).toBe(6_000);
  });

  it("gives an unseen kind the patience the slowest settled command here needed", () => {
    const model = new LatencyModel();
    for (const ms of [1_000, 2_000, 2_000, 3_000, 60_000]) run("make all", ms, model);
    expect(resolveShellStartupWaitMs("npm init", WS, undefined, model)).toBe(CAP);
  });

  it("shares one series between a symlinked root and its real path", () => {
    const real = makeTempDirSync("mokun-ws-real-");
    const link = `${real}-link`;
    symlinkSync(real, link);
    const model = new LatencyModel();
    run("npm test", 9_000, model, real);
    expect(resolveShellStartupWaitMs("npm test", link, undefined, model)).toBe(18_000);
  });

  it("keeps a test run that outlived a pooled wait in the foreground next time", () => {
    const model = new LatencyModel();
    run("ls", 1_000, model);
    run("git status", 3_000, model);
    const first = resolveShellStartupWaitMs("pytest", WS, undefined, model);
    expect(first).toBe(6_000);
    noteShellOutlivedWait("pytest", WS, first, model);
    expect(resolveShellStartupWaitMs("pytest", WS, undefined, model)).toBe(CAP);
    run("pytest", 90_000, model);
    expect(resolveShellStartupWaitMs("pytest", WS, undefined, model)).toBe(CAP);
    expect(
      resolveShellStartupWaitMs("pytest -q | tail", WS, undefined, model)
    ).toBeGreaterThanOrEqual(90_000);
  });

  it("sends a server to the floor after it outlives the pooled wait and then the cap", () => {
    const model = new LatencyModel();
    run("ls", 1_000, model);
    const first = resolveShellStartupWaitMs("npm run dev", WS, undefined, model);
    expect(first).toBe(5_000);
    noteShellOutlivedWait("npm run dev", WS, first, model);
    expect(resolveShellStartupWaitMs("npm run dev", WS, undefined, model)).toBe(CAP);
    noteShellOutlivedWait("npm run dev", WS, CAP, model);
    expect(resolveShellStartupWaitMs("npm run dev", WS, undefined, model)).toBe(5_000);
    expect(resolveShellStartupWaitMs("npm run build", WS, undefined, model)).toBe(5_000);
    run("npm run dev", 800, model);
    expect(resolveShellStartupWaitMs("npm run dev", WS, undefined, model)).toBe(5_000);
  });

  it("sends a server straight to the floor in a fresh workspace after the cap", () => {
    const model = new LatencyModel();
    noteShellOutlivedWait("npm run dev", WS, CAP, model);
    expect(resolveShellStartupWaitMs("npm run dev", WS, undefined, model)).toBe(5_000);
  });

  it("learns nothing from a running, killed or deliberately started task", () => {
    const model = new LatencyModel();
    const base = { command: "pnpm dev", startedAt: 0, endedAt: 3_000 } as const;
    observeShellRun({ ...base, origin: "exec", status: "running" }, WS, model);
    observeShellRun({ ...base, origin: "exec", status: "killed" }, WS, model);
    observeShellRun({ ...base, origin: "start", status: "completed" }, WS, model);
    observeShellRun(
      { command: "pnpm dev", origin: "exec", status: "completed", startedAt: 0 },
      WS,
      model
    );
    expect(model.size).toBe(0);
  });

  it("keeps a slow ender at the floor once it outlived the cap", () => {
    const model = new LatencyModel();
    noteShellOutlivedWait("make all", WS, CAP, model);
    run("make all", 300_000, model);
    expect(resolveShellStartupWaitMs("make all", WS, undefined, model)).toBe(5_000);
  });

  it("honors explicit startup_wait_ms", () => {
    expect(resolveShellStartupWaitMs("pytest", WS, { startupWaitMs: 500 })).toBe(500);
    expect(resolveShellStartupWaitMs("pytest", WS, { startupWaitMs: 10 ** 9 })).toBe(CAP);
    expect(
      resolveShellStartupWaitMs("pytest", WS, { startupWaitMs: 500, timeoutMs: 600_000 })
    ).toBe(500);
  });

  it("waits the cap for a command the model bounds with a hard timeout", () => {
    const model = new LatencyModel();
    run("ls", 1_000, model);
    run("pytest -q tests/a.py", 3_000, model);
    expect(resolveShellStartupWaitMs("pytest -q tests/b.py", WS, {}, model)).toBe(6_000);
    expect(resolveShellStartupWaitMs("pytest -q tests/a.py", WS, {}, model)).toBe(6_000);
    const bounded = { timeoutMs: 300_000 };
    expect(resolveShellStartupWaitMs("pytest -q tests/b.py", WS, bounded, model)).toBe(CAP);
    expect(resolveShellStartupWaitMs("pytest -q tests/a.py", WS, bounded, model)).toBe(CAP);
  });

  it("retries a kind that outlived a pooled wait at the cap, bounded or not", () => {
    const model = new LatencyModel();
    run("ls", 1_000, model);
    noteShellOutlivedWait("pytest", WS, 5_000, model);
    expect(resolveShellStartupWaitMs("pytest", WS, { timeoutMs: 300_000 }, model)).toBe(CAP);
  });

  it("keeps a kind that outlived the cap at the floor despite a hard timeout", () => {
    const model = new LatencyModel();
    noteShellOutlivedWait("make all", WS, CAP, model);
    expect(resolveShellStartupWaitMs("make all", WS, { timeoutMs: 1_800_000 }, model)).toBe(5_000);
  });
});

describe("extractTestFailureCatalog", () => {
  it("collects pytest FAILED lines", () => {
    const catalog = extractTestFailureCatalog(
      "===== FAILURES =====\nFAILED tests/test_a.py::test_one - assert 0\nFAILED tests/test_b.py::test_two - assert 1\n"
    );
    expect(catalog.length).toBeGreaterThanOrEqual(2);
    expect(catalog[0]).toContain("test_a");
  });

  it.each([
    ["go test", "--- FAIL: TestWidget (0.00s)\n", "TestWidget"],
    ["cargo test", "---- parser::tests::rejects_bad stdout ----\n", "parser::tests::rejects_bad"],
    [
      "swift test",
      "Test Case '-[AppTests.WidgetTests testRenders]' failed (0.1 seconds).\n",
      "-[AppTests.WidgetTests testRenders]"
    ],
    [
      "dotnet test",
      "  Failed App.Tests.WidgetTests.Renders [12 ms]\n",
      "App.Tests.WidgetTests.Renders"
    ],
    ["gradle test", "WidgetTests > renders FAILED\n", "WidgetTests > renders"],
    ["mvn test", "WidgetTests.renders:42 expected true <<< FAILURE!\n", "WidgetTests.renders"],
    ["bun test", "(fail) widget > renders\n", "widget > renders"],
    ["deno test", "widget renders ... FAILED (3ms)\n", "widget renders"]
  ])("collects %s failure identifiers", (_runner, output, expected) => {
    expect(extractTestFailureCatalog(output)).toContain(expected);
  });
});

describe("startup_wait_ms schema text", () => {
  it("states the clamp range and the learned default", async () => {
    const { describeShellStartupWaitParam } =
      await import("../definitions/shell-startup-wait-param.js");
    const { SHELL_TOOLS } = await import("../definitions/shell-tools.js");
    const text = describeShellStartupWaitParam();
    const max = resolveShellStartupWaitMs("echo hi", "/w", {
      startupWaitMs: Number.MAX_SAFE_INTEGER
    });
    const min = resolveShellStartupWaitMs("echo hi", "/w", { startupWaitMs: 0 });
    expect(text).toContain(`(${min}-${max} ms)`);
    const exec = SHELL_TOOLS.find((tool) => tool.function.name === "shell_exec");
    const props = exec?.function.parameters as {
      properties: Record<string, { description: string }>;
    };
    expect(props.properties.startup_wait_ms?.description).toBe(text);
  });
});
