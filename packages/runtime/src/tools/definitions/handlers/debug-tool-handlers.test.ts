import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it } from "vitest";

import { DebugSessionHost } from "../../../debugger/debug-session-host.js";
import { withUnsandboxedCodeApproval } from "../../approval/unsandboxed-code-approval.js";
import { handleDebugTool } from "./debug-tool-handlers.js";

/**
 * Stands in for `python -m debugpy.adapter`: speaks the protocol, "runs" a
 * program whose every line is a stop, and writes down what it was asked.
 */
const ADAPTER = `#!${process.execPath}
const fs = require("node:fs");
const log = (line) => fs.appendFileSync(process.cwd() + "/asked.log", line + "\\n");
let line = 1, seq = 0, buffer = "";
const send = (message) => {
  const body = JSON.stringify({ seq: ++seq, ...message });
  process.stdout.write("Content-Length: " + Buffer.byteLength(body) + "\\r\\n\\r\\n" + body);
};
const event = (name, body = {}) => send({ type: "event", event: name, body });
const stopped = (reason) => event("stopped", { reason, threadId: 7 });
const answers = {
  initialize: () => ({ supportsConfigurationDoneRequest: true }),
  launch: ({ program }) => { log("launch " + program); setImmediate(() => event("initialized")); },
  setBreakpoints: ({ breakpoints }) => ({
    breakpoints: breakpoints.map((b) => ({ verified: b.line < 100, line: b.line, message: "no code there" }))
  }),
  configurationDone: () => { setImmediate(() => { line = 3; stopped("breakpoint"); }); },
  next: () => { setImmediate(() => { line += 1; event("output", { output: "row " + line + "\\n" }); stopped("step"); }); },
  stepIn: () => {},
  continue: () => { setImmediate(() => { event("exited", { exitCode: 0 }); event("terminated"); }); },
  pause: () => { setImmediate(() => stopped("pause")); },
  threads: () => ({ threads: [{ id: 7 }] }),
  stackTrace: () => ({ stackFrames: [{ id: 70, name: "plan_bed", line, source: { path: process.cwd() + "/plan.py" } }] }),
  scopes: () => ({ scopes: [{ variablesReference: 700 }] }),
  variables: () => ({ variables: [{ name: "special variables", value: "" }, { name: "row", value: String(line) }] }),
  evaluate: ({ expression, context }) => {
    if (expression === "gone") throw new Error("NameError: gone");
    return { result: context + " " + expression };
  },
  disconnect: () => { log("disconnect"); setImmediate(() => process.exit(0)); }
};
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (;;) {
    const head = /^Content-Length: (\\d+)\\r\\n\\r\\n/.exec(buffer);
    if (!head || buffer.length < head[0].length + Number(head[1])) return;
    const request = JSON.parse(buffer.slice(head[0].length, head[0].length + Number(head[1])));
    buffer = buffer.slice(head[0].length + Number(head[1]));
    const reply = { type: "response", request_seq: request.seq, command: request.command };
    try {
      send({ ...reply, success: true, body: (answers[request.command] || (() => ({})))(request.arguments || {}) || {} });
    } catch (error) { send({ ...reply, success: false, message: error.message }); }
  }
});
`;

const hosts: DebugSessionHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.dispose();
});

function project(idleMs?: number) {
  const root = realpathSync(makeTempDirSync("debug-tool-"));
  mkdirSync(path.join(root, ".venv/bin"), { recursive: true });
  const python = path.join(root, ".venv/bin/python");
  writeFileSync(python, ADAPTER);
  chmodSync(python, 0o755);
  writeFileSync(path.join(root, "plan.py"), "rows = 4\n".repeat(9));
  const host = new DebugSessionHost(idleMs);
  hosts.push(host);
  const call = async (args: Record<string, unknown>): Promise<Record<string, unknown>> => {
    // A machine without an OS sandbox starts nothing here unless the user said yes.
    const answer = await withUnsandboxedCodeApproval(() =>
      handleDebugTool("debug_program", args, root, { debugSessions: host })
    );
    return JSON.parse(answer ?? "null") as Record<string, unknown>;
  };
  const asked = (): string => {
    const log = path.join(root, "asked.log");
    return existsSync(log) ? readFileSync(log, "utf8") : "";
  };
  return { root, call, asked };
}

const LAUNCH = {
  action: "launch",
  program: "plan.py",
  breakpoints: [{ file: "plan.py", line: 3 }]
};

describe.skipIf(process.platform === "win32")("debug_program", () => {
  it("runs to a breakpoint, steps, looks at values and follows the program to its end", async () => {
    const { call } = project();
    expect(await call(LAUNCH)).toEqual({
      success: true,
      breakpoints: ["plan.py:3"],
      state: "stopped",
      reason: "breakpoint",
      at: "plan.py:3",
      locals: { row: "3" },
      stack: ["0 plan_bed plan.py:3"]
    });
    expect(await call({ action: "step" })).toMatchObject({ at: "plan.py:4", output: "row 4" });
    expect(await call({ action: "variables" })).toMatchObject({ locals: { row: "4" } });
    // As an expression, never as a command of the debugger.
    expect(await call({ action: "evaluate", expression: "row + 1" })).toMatchObject({
      value: "watch row + 1"
    });
    expect(await call({ action: "continue" })).toEqual({
      success: true,
      state: "ended",
      exitCode: 0
    });
    expect((await call({ action: "step" })).error).toContain("start one with launch");
  });

  it("says a program is still running after the wait, and interrupts it", async () => {
    const { call } = project();
    await call(LAUNCH);
    expect(await call({ action: "step", step: "into", wait_seconds: 0.05 })).toMatchObject({
      state: "running",
      timed_out_waiting: true
    });
    expect((await call({ action: "variables" })).error).toContain("running, not stopped");
    expect(await call({ action: "pause" })).toMatchObject({ state: "stopped", reason: "pause" });
  });

  it("reports what the debugger refused in its own words", async () => {
    const { call } = project();
    await call(LAUNCH);
    expect(await call({ action: "evaluate", expression: "gone" })).toEqual({
      success: false,
      error: "NameError: gone"
    });
    const { breakpoints } = await call({
      action: "breakpoints",
      breakpoints: [{ file: "plan.py", line: 120 }]
    });
    expect(breakpoints).toEqual(["plan.py:120 (not placed yet: no code there)"]);
  });

  it("ends the program before it starts another, and when nobody uses it", async () => {
    const { call, asked } = project(400);
    await call(LAUNCH);
    await call(LAUNCH);
    expect(asked().match(/launch|disconnect/g)).toEqual(["launch", "disconnect", "launch"]);
    await expect.poll(() => asked().match(/disconnect/g)?.length, { timeout: 5_000 }).toBe(2);
    expect(await call({ action: "stop" })).toMatchObject({ state: "nothing was being debugged" });
  });

  it("starts nothing for a call it cannot read", async () => {
    const { call, asked } = project();
    const error = async (args: Record<string, unknown>) => (await call(args)).error;
    expect(await error({ action: "run" })).toContain("launch|breakpoints");
    expect(await error({ ...LAUNCH, program: "../plan.py" })).toContain("sandbox");
    expect(await error({ ...LAUNCH, breakpoints: [{ file: "plan.py" }] })).toContain("line number");
    expect(await error({ ...LAUNCH, breakpoints: [{ file: "../x.py", line: 1 }] })).toContain(
      "sandbox"
    );
    expect(asked()).toBe("");
  });

  it("does not start a compiled program nobody approved outside the sandbox", async () => {
    const { root } = project();
    const host = new DebugSessionHost();
    hosts.push(host);
    writeFileSync(path.join(root, "main.go"), "package main\n");
    const answer = await handleDebugTool(
      "debug_program",
      { action: "launch", program: "main.go" },
      root,
      { debugSessions: host }
    );
    expect(answer).toMatch(/dlv is not installed|has to approve/);
  });
});
