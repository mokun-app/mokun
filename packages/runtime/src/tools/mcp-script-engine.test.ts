import { describe, expect, it } from "vitest";

import {
  parseFrame,
  runMcpScript,
  type McpScriptCall,
  type McpScriptCallAnswer
} from "./mcp-script-engine.js";

const PANTRY: Record<string, unknown[]> = {
  "pantry/list_jars": [
    { id: "j1", label: "Plum jam", shelf: 2 },
    { id: "j2", label: "Pickled beans", shelf: 1 },
    { id: "j3", label: "Quince jelly", shelf: 2 }
  ]
};

function fakeServer(seen: McpScriptCall[] = []) {
  return async (call: McpScriptCall): Promise<McpScriptCallAnswer> => {
    seen.push(call);
    if (call.name === "pantry/list_jars") return { ok: true, value: PANTRY["pantry/list_jars"] };
    if (call.name === "pantry/label") {
      const args = call.arguments as { id: string };
      return { ok: true, value: `label for ${args.id}` };
    }
    return { ok: false, code: "unknown_tool", error: `No MCP tool named ${call.name}.` };
  };
}

describe("runMcpScript", () => {
  it("chains calls and returns only what the program returns", async () => {
    const seen: McpScriptCall[] = [];
    const run = await runMcpScript({
      code: `
        const jars = await mcp.call("pantry/list_jars", {});
        const onTwo = jars.filter((jar) => jar.shelf === 2);
        const labels = await Promise.all(onTwo.map((jar) => mcp.call("pantry/label", { id: jar.id })));
        console.log("jars on shelf 2:", onTwo.length);
        return labels;
      `,
      onCall: fakeServer(seen)
    });
    expect(run.ok).toBe(true);
    expect(run.result).toEqual(["label for j1", "label for j3"]);
    expect(run.logs).toEqual(["jars on shelf 2: 2"]);
    expect(seen.map((call) => call.name)).toEqual([
      "pantry/list_jars",
      "pantry/label",
      "pantry/label"
    ]);
    expect(run.calls.every((call) => call.ok)).toBe(true);
  });

  it("throws a failed call inside the program, where it can be caught", async () => {
    const run = await runMcpScript({
      code: `
        try { await mcp.call("pantry/missing", {}); }
        catch (error) { return { caught: error.message, code: error.code }; }
      `,
      onCall: fakeServer()
    });
    expect(run.result).toEqual({
      caught: "No MCP tool named pantry/missing.",
      code: "unknown_tool"
    });
    expect(run.calls).toEqual([
      { name: "pantry/missing", ok: false, error: "No MCP tool named pantry/missing." }
    ]);
  });

  it("gives the program no module loader, process, network or string eval", async () => {
    const probes = [
      "return typeof require;",
      "return typeof process;",
      "return typeof fetch;",
      "return eval('1 + 1');",
      "return new Function('return 1')();"
    ];
    const answers = await Promise.all(
      probes.map((code) => runMcpScript({ code, onCall: fakeServer() }))
    );
    expect(answers.slice(0, 3).map((run) => run.result)).toEqual([
      "undefined",
      "undefined",
      "undefined"
    ]);
    for (const run of answers.slice(3)) {
      expect(run.ok).toBe(false);
      expect(run.error).toMatch(/code generation from strings/i);
    }
  });

  it("keeps a constructor escape inside the permission-model process", async () => {
    const run = await runMcpScript({
      code: `
        const host = mcp.call.constructor("return process")();
        try { host.mainModule.require("node:fs").readFileSync("/etc/hosts", "utf8"); return "read"; }
        catch (error) { return "denied: " + error.code; }
      `,
      onCall: fakeServer()
    });
    expect(run.ok).toBe(true);
    expect(String(run.result)).toMatch(/^denied: /);
  });

  it("stops a runaway loop at the compute budget", async () => {
    const run = await runMcpScript({
      code: "while (true) {}",
      onCall: fakeServer(),
      computeBudgetMs: 300
    });
    expect(run.ok).toBe(false);
    expect(run.error).toMatch(/compute budget/);
  });

  it("does not count time spent waiting on a server against the compute budget", async () => {
    const run = await runMcpScript({
      code: `return await mcp.call("slow/answer", {});`,
      computeBudgetMs: 400,
      onCall: async () => {
        await new Promise((resolve) => setTimeout(resolve, 700));
        return { ok: true, value: "late but fine" };
      }
    });
    expect(run).toMatchObject({ ok: true, result: "late but fine" });
  });

  it("refuses calls past the call budget", async () => {
    const run = await runMcpScript({
      code: `
        const out = [];
        for (let i = 0; i < 3; i++) {
          try { out.push(await mcp.call("pantry/list_jars", {})); } catch (error) { out.push(error.code); }
        }
        return out.map((entry) => (Array.isArray(entry) ? "ok" : entry));
      `,
      onCall: fakeServer(),
      maxCalls: 2
    });
    expect(run.result).toEqual(["ok", "ok", "call_budget"]);
    expect(run.calls).toHaveLength(2);
  });

  it("ends when the tool call is cancelled", async () => {
    const controller = new AbortController();
    const pending = runMcpScript({
      code: `await mcp.call("slow/answer", {}); return "never";`,
      signal: controller.signal,
      onCall: () => new Promise((resolve) => setTimeout(() => resolve({ ok: true, value: 1 }), 200))
    });
    setTimeout(() => controller.abort(), 50);
    const run = await pending;
    expect(run.ok).toBe(false);
    expect(run.error).toMatch(/cancelled/);
  });
});

describe("parseFrame", () => {
  it("reads a done frame and keeps a string error only", () => {
    expect(parseFrame('{"t":"done","ok":true,"result":[1],"logs":["a"]}')).toEqual({
      t: "done",
      ok: true,
      result: [1],
      logs: ["a"]
    });
    expect(parseFrame('{"t":"done","ok":false,"error":"boom"}')).toMatchObject({ error: "boom" });
    expect(parseFrame('{"t":"done","ok":false,"error":{"x":1}}')).not.toHaveProperty("error");
  });

  it("ignores stray lines and frames of the wrong shape", () => {
    expect(parseFrame("plain output")).toBeNull();
    expect(parseFrame('{"t":"done","ok":"yes"}')).toBeNull();
    expect(parseFrame('{"t":"call","id":"1","name":"x"}')).toBeNull();
  });
});
