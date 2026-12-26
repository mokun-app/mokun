import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { createOrchestratorFields } from "./instance-bootstrap.js";
import type { AgentOrchestratorConfig } from "./types.js";

const parsed = (file: string): ts.SourceFile =>
  ts.createSourceFile(
    file,
    readFileSync(new URL(file, import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true
  );

function declarations(source: ts.SourceFile): ts.Node[] {
  const nodes: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    nodes.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return nodes;
}

const minimal = {
  gateway: {},
  systemPrompt: "system",
  modelForRole: async () => ({ role: "main", modelId: "m", source: "default" }),
  tools: []
} as unknown as AgentOrchestratorConfig;

describe("orchestrator construction fields", () => {
  it("declares no unchecked field outside the records the constructor assigns", () => {
    const unchecked = declarations(parsed("./orchestrator.ts"))
      .filter(ts.isPropertyDeclaration)
      .filter((property) => property.exclamationToken)
      .map((property) => property.name.getText());
    const assigned = declarations(parsed("./instance-bootstrap-types.ts"))
      .filter(ts.isInterfaceDeclaration)
      .filter(({ name }) => ["OrchestratorConfigFields", "OrchestratorParts"].includes(name.text))
      .flatMap(({ members }) => members.map((member) => member.name!.getText()));
    expect(unchecked.length).toBeGreaterThan(0);
    expect(unchecked.filter((name) => !assigned.includes(name))).toEqual([]);
  });

  it("fills what the config leaves open", () => {
    const fields = createOrchestratorFields(minimal);
    expect(fields.id).toMatch(/^agent-[0-9a-f]{8}$/);
    expect(fields).toMatchObject({
      middlewares: [],
      enableThinking: true,
      workspaceRoot: process.cwd(),
      sessionId: "",
      responseMode: "code",
      finalQaGateMode: "proportional"
    });
    expect(fields.maxTurns).toBeGreaterThan(0);
  });

  it("keeps what the config states", () => {
    const fields = createOrchestratorFields({
      ...minimal,
      id: "lead",
      maxTurns: 3,
      enable_thinking: false,
      reasoning_effort: "high",
      responseMode: "chat",
      finalQaGateMode: "off"
    });
    expect(fields).toMatchObject({
      id: "lead",
      maxTurns: 3,
      enableThinking: false,
      reasoningEffort: "high",
      responseMode: "chat",
      finalQaGateMode: "off"
    });
  });
});
