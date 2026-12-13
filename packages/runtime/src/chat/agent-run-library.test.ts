import fs from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { runStamp, writeAgentRunToLibrary } from "./agent-run-library.js";

const at = new Date(2026, 10, 7, 8, 5, 9);

describe("writeAgentRunToLibrary", () => {
  it("writes library/agent-runs/<agent>/<date-time>.md and numbers a same-second twin", async () => {
    const root = await makeTempDir("mokun-agent-lib-");
    const input = {
      projectRoot: root,
      agent: "briefing",
      title: "Briefing",
      answer: " Done. ",
      at
    };
    const first = writeAgentRunToLibrary(input);
    const second = writeAgentRunToLibrary(input);
    expect(runStamp(at)).toBe("2026-11-07_08-05-09");
    expect(first.ref).toBe("library/agent-runs/briefing/2026-11-07_08-05-09.md");
    expect(second.ref).toBe("library/agent-runs/briefing/2026-11-07_08-05-09-2.md");
    expect(fs.readFileSync(first.abs, "utf8")).toBe("# Briefing\n\nDone.\n");
  });

  it("refuses an agent folder that leaves the library", async () => {
    const root = await makeTempDir("mokun-agent-lib-");
    const outside = await makeTempDir("mokun-agent-out-");
    const base = path.join(root, "library", "agent-runs");
    fs.mkdirSync(base, { recursive: true });
    fs.symlinkSync(outside, path.join(base, "evil"));
    expect(() =>
      writeAgentRunToLibrary({ projectRoot: root, agent: "evil", title: "x", answer: "y", at })
    ).toThrow(/outside/);
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it("creates nothing behind a symlinked agent-runs folder or a traversing agent name", async () => {
    const root = await makeTempDir("mokun-agent-lib-");
    const outside = await makeTempDir("mokun-agent-out-");
    fs.mkdirSync(path.join(root, "library"), { recursive: true });
    fs.symlinkSync(outside, path.join(root, "library", "agent-runs"));
    expect(() =>
      writeAgentRunToLibrary({ projectRoot: root, agent: "fresh", title: "x", answer: "y", at })
    ).toThrow(/outside/);
    expect(fs.readdirSync(outside)).toEqual([]);
    expect(() =>
      writeAgentRunToLibrary({
        projectRoot: root,
        agent: "../../escape",
        title: "x",
        answer: "y",
        at
      })
    ).toThrow(/outside/);
  });
});
