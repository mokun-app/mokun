import { readFileSync, existsSync, rmSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { EVIDENCE_DIFF_LOG_ENTRY } from "../evidence/diff-recorder.js";
import { projectStatePath } from "../../project-state/project-state-dir.js";
import { stripChannelMarkupForDisplay } from "./channel-markup.js";
import {
  hasChannelResidue,
  recordChannelResidue,
  resetChannelSoakCounter,
  residueExcerpt
} from "./channel-markup-soak.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("channel-markup soak (6-27)", () => {
  let workspace: string;

  beforeEach(() => {
    workspace = makeTempDirSync("mokun-channel-soak-");
    delete process.env.MOKUN_CHANNEL_SOAK; // default is ON
    resetChannelSoakCounter();
  });

  afterEach(() => {
    delete process.env.MOKUN_CHANNEL_SOAK;
    rmSync(workspace, { recursive: true, force: true });
  });

  const logPath = () => projectStatePath(workspace, EVIDENCE_DIFF_LOG_ENTRY);

  it("detects every channel token shape the stripper claims to handle", () => {
    for (const residue of [
      "<|channel|>final",
      "<channel>analysis",
      "</channel>",
      "<|message|>",
      "<|end|>",
      "<message>"
    ]) {
      expect(hasChannelResidue(`answer text ${residue} more`)).toBe(true);
    }
  });

  it("does not fire on ordinary prose or on unrelated markup", () => {
    for (const clean of [
      "A normal answer.",
      "Use the `channel` parameter to select an output.",
      "<div>html in a code block</div>",
      "a < b and c > d"
    ]) {
      expect(hasChannelResidue(clean)).toBe(false);
    }
  });

  it("stays silent when the runtime stripper did its job", async () => {
    const raw = "<|channel|>analysis<|message|>thinking<|channel|>final<|message|>Hello";
    const stripped = stripChannelMarkupForDisplay(raw);

    expect(stripped).toBe("Hello");
    await recordChannelResidue(workspace, "streamingText", stripped);

    expect(existsSync(logPath())).toBe(false);
  });

  it("logs when markup survives — the signal that the client copy is still needed", async () => {
    // A shape the stripper does not know: the soak has to notice it rather than
    // let it reach the client and be silently cleaned up there.
    const survived = "Hello <|channel_v2|>final<|message|> world";
    await recordChannelResidue(workspace, "streamingText", survived);

    const log = readFileSync(logPath(), "utf8");
    expect(log).toContain("[channel-markup-soak]");
    expect(log).toContain("streamingText");
  });

  it("names the field so the log points at the right code path", async () => {
    await recordChannelResidue(workspace, "streamingReasoning", "leftover <|message|> token");
    expect(readFileSync(logPath(), "utf8")).toContain("streamingReasoning");
  });

  it("records without any environment variable — the soak is on by default", async () => {
    // A soak nobody remembers to enable measures nothing; this pins the default.
    expect(process.env.MOKUN_CHANNEL_SOAK).toBeUndefined();
    await recordChannelResidue(workspace, "streamingText", "leftover <|channel|> token");
    expect(existsSync(logPath())).toBe(true);
  });

  it("can be switched off explicitly", async () => {
    process.env.MOKUN_CHANNEL_SOAK = "off";
    await recordChannelResidue(workspace, "streamingText", "leftover <|channel|> token");
    expect(existsSync(logPath())).toBe(false);
  });

  it("caps its own output so a stuck model cannot grow the log without bound", async () => {
    for (let i = 0; i < 80; i += 1) {
      await recordChannelResidue(workspace, "streamingText", `hit ${i} <|channel|> token`);
    }
    const lines = readFileSync(logPath(), "utf8").trim().split("\n");
    expect(lines).toHaveLength(50);
    expect(lines[49]).toContain("cap reached");
  });

  it("excerpts around the hit instead of dumping the whole answer", () => {
    const long = `${"x".repeat(500)}<|channel|>final${"y".repeat(500)}`;
    const excerpt = residueExcerpt(long);
    expect(excerpt.length).toBeLessThan(200);
    expect(excerpt).toContain("<|channel|>");
  });
});
