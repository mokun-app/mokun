/**
 * A loaded skill body is conversation content: loading one mid-run, or invoking
 * one with a `/` command, only appends — the system prompt and every message
 * already served stay byte for byte what they were.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { AgentOrchestrator } from "../orchestrator.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import {
  ScriptedGateway,
  type ScriptedRequest,
  type ScriptedTurn
} from "../loop-scenarios/scripted-gateway.js";
import { SkillService } from "../../skills/service.js";
import { handleSkillLoaderTool } from "../../tools/definitions/handlers/skill-loader-tool-handlers.js";

/** Records a deep copy of each request: the loop keeps mutating its own message objects. */
class SnapshotGateway extends ScriptedGateway {
  readonly snapshots: ScriptedRequest[] = [];
  override async *streamChatCompletion(
    request: ScriptedRequest,
    callbacks?: Parameters<ScriptedGateway["streamChatCompletion"]>[1]
  ) {
    this.snapshots.push(structuredClone(request));
    yield* super.streamChatCompletion(request, callbacks);
  }
}

const SETTINGS = {
  enabled: true,
  tokenBudget: 10_000,
  maxSkillsPerTurn: 5,
  discoveryDirs: [".mokun/skills"]
};

function kilnService(): SkillService {
  const project = makeTempDirSync("mokun-skill-body-proj-");
  const dir = path.join(project, ".mokun", "skills", "kiln-glazing");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, "SKILL.md"),
    "---\nname: kiln-glazing\ndescription: Glaze pottery.\n---\nDip twice, then fire at cone 6."
  );
  return new SkillService({ ...SETTINGS }, project).discover();
}

function skillTools(service: SkillService) {
  const schema = { type: "object", properties: {} };
  return [
    {
      name: "load_skill",
      description: "Load a skill.",
      parameters: schema,
      execute: (raw: string) =>
        handleSkillLoaderTool("load_skill", JSON.parse(raw) as Record<string, unknown>, {
          loadSkill: (key: string) => {
            const result = service.loadSkill(key);
            const body = result.skillId ? service.renderBody(result.skillId) : null;
            return body ? { ...result, body: body.text } : result;
          }
        }).then((text) => text ?? "")
    },
    {
      name: "note",
      description: "Take a note.",
      parameters: schema,
      execute: async () => "noted"
    }
  ];
}

function orchestratorFor(service: SkillService, gateway: ScriptedGateway) {
  return new AgentOrchestrator({
    workspaceRoot: makeTempDirSync("mokun-skill-body-ws-"),
    gateway: gateway as never,
    tools: skillTools(service),
    systemPrompt: "You are Mokun.",
    responseMode: "code",
    maxTurns: 8,
    finalQaGateMode: "off",
    modelForRole: async (role: string) => ({
      role,
      modelId: "qwen3.6-35b-a3b",
      source: "default" as const
    }),
    getActiveSkillIds: () => service.activeSkillIds()
  } as never);
}

/** Messages a request serves for good: the trailing system run is the ephemeral tail. */
function servedHead(messages: ProviderMessage[]): ProviderMessage[] {
  let end = messages.length;
  while (end > 0 && messages[end - 1]!.role === "system") end -= 1;
  return messages.slice(0, end);
}

const systemOf = (request: ScriptedRequest): string => String(request.messages[0]?.content ?? "");
const textOf = (message: ProviderMessage): string =>
  typeof message.content === "string" ? message.content : JSON.stringify(message.content);

describe("skill bodies are append-only conversation content", () => {
  it("leaves the system prompt and every served message untouched when a skill loads mid-run", async () => {
    const service = kilnService();
    const gateway = new SnapshotGateway([
      { toolCalls: [{ id: "n1", name: "note", arguments: {} }] },
      { toolCalls: [{ id: "l1", name: "load_skill", arguments: { skill_id: "kiln-glazing" } }] },
      { toolCalls: [{ id: "n2", name: "note", arguments: {} }] },
      { content: "Done: the bowls are glazed and verified." }
    ] satisfies ScriptedTurn[]);

    await orchestratorFor(service, gateway).execute("Glaze the bowls.", undefined, "main");

    const requests = gateway.snapshots;
    expect(requests.length).toBeGreaterThanOrEqual(4);
    for (const request of requests) {
      expect(systemOf(request)).toBe(systemOf(requests[0]!));
      expect(systemOf(request)).not.toContain("skill body");
    }
    for (let i = 1; i < requests.length; i++) {
      const served = servedHead(requests[i - 1]!.messages);
      expect(requests[i]!.messages.slice(0, served.length)).toEqual(served);
    }

    const afterLoad = requests.at(-1)!.messages;
    const loadResult = afterLoad.find((m) => m.role === "tool" && m.tool_call_id === "l1");
    expect(textOf(loadResult!)).toContain("[skill body: kiln-glazing]");
    expect(textOf(loadResult!)).toContain("Dip twice, then fire at cone 6.");
    const noteBefore = requests[1]!.messages.find((m) => m.tool_call_id === "n1");
    expect(noteBefore, "the earlier result stayed where it was served").toBeDefined();
  }, 30_000);

  it("commits a command's body once, ahead of the user message, and not again on the next submit", async () => {
    const service = kilnService();
    service.activateForCommand("kiln-glazing");
    const body = service.renderActiveBodies().map((b) => b.text);
    expect(body).toHaveLength(1);
    const gateway = new SnapshotGateway([
      { content: "Done: the first bowl is glazed." },
      { content: "Done: the second bowl is glazed." }
    ]);
    const orchestrator = orchestratorFor(service, gateway);
    const asContext = (texts: string[]) =>
      texts.map((content) => ({ role: "system" as const, content }));

    await orchestrator.execute("/kiln-glazing first bowl", undefined, "main", asContext(body));
    await orchestrator.execute("Now the second bowl.", undefined, "main", asContext(body));

    const last = gateway.snapshots.at(-1)!.messages;
    const carrying = last.filter((m) => textOf(m).includes("[skill body: kiln-glazing]"));
    expect(carrying).toHaveLength(1);
    expect(carrying[0]!.role).toBe("system");
    const bodyAt = last.indexOf(carrying[0]!);
    const firstUserAt = last.findIndex((m) => m.role === "user");
    expect(bodyAt).toBeLessThan(firstUserAt);
  }, 30_000);
});
