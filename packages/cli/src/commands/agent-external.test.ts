import { describe, expect, it, vi } from "vitest";

import { parseAgentExternalArgs, runAgentExternalCommand } from "./agent-external.js";

const io = () => {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, io: { log: (t: string) => out.push(t), error: (t: string) => err.push(t) } };
};

describe("parseAgentExternalArgs", () => {
  it("reads run with its options and list", () => {
    expect(
      parseAgentExternalArgs(["run", "morning", "--project", "p1", "--text", "hi there"])
    ).toEqual({
      command: "run",
      name: "morning",
      projectId: "p1",
      text: "hi there"
    });
    expect(parseAgentExternalArgs(["list", "--json"])).toEqual({ command: "list", json: true });
  });

  it.each([
    [["run"]],
    [["run", "a", "b"]],
    [["run", "a", "--bogus"]],
    [["run", "a", "--text"]],
    [["x"]]
  ])("rejects %j", (args) => {
    expect(parseAgentExternalArgs(args)).toHaveProperty("error");
  });
});

describe("runAgentExternalCommand", () => {
  it("starts an external run and prints the run chat id", async () => {
    const { io: sink, out } = io();
    const action = vi.fn(async () => ({ success: true, sessionId: "s1" }));
    const code = await runAgentExternalCommand(
      ["run", "morning", "--text", "now"],
      sink,
      async () => ({ action }) as never
    );
    expect(code).toBe(0);
    expect(out).toEqual(["s1"]);
    expect(action).toHaveBeenCalledWith("runAgent", {
      name: "morning",
      external: true,
      extraText: "now"
    });
  });

  it("lists agents as lines or JSON", async () => {
    const agents = [
      { name: "a", title: "A", paused: false },
      { name: "b", title: "B", paused: true }
    ];
    const connect = async () => ({ action: async () => ({ success: true, agents }) }) as never;
    const text = io();
    expect(await runAgentExternalCommand(["list"], text.io, connect)).toBe(0);
    expect(text.out[0]).toBe("a\tA\nb\tB\tpaused");
    const json = io();
    await runAgentExternalCommand(["list", "--json"], json.io, connect);
    expect(JSON.parse(json.out[0]!)).toHaveLength(2);
  });

  it("uses distinct exit codes for usage, no app and a refused run", async () => {
    expect(await runAgentExternalCommand(["run"], io().io, async () => null)).toBe(2);
    const none = io();
    expect(await runAgentExternalCommand(["list"], none.io, async () => null)).toBe(3);
    expect(none.err[0]).toMatch(/no running/i);
    const refused = io();
    const code = await runAgentExternalCommand(
      ["run", "ghost"],
      refused.io,
      async () =>
        ({
          action: async () => ({ success: false, error: 'No automation named "ghost"' })
        }) as never
    );
    expect(code).toBe(1);
    expect(refused.err[0]).toContain("ghost");
  });
});
