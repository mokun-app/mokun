import { afterEach, describe, expect, it } from "vitest";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { MemoryService } from "./memory-service.js";

const KEY = "sk-example-secret-123456789";
const services: MemoryService[] = [];

function makeService(): MemoryService {
  const svc = new MemoryService({ dbPath: path.join(makeTempDirSync("memory-redact-"), "mem.db") });
  services.push(svc);
  return svc;
}

afterEach(() => {
  for (const svc of services.splice(0)) (svc as unknown as { close?: () => void }).close?.();
});

describe("MemoryService secret redaction", () => {
  it("stores a created memory without the pasted key", () => {
    const svc = makeService();
    const result = svc.create({
      workspaceHash: "ws",
      sessionId: "s1",
      category: "fact",
      topic: "deploy",
      content: `Deploy with OPENAI_API_KEY=${KEY} from CI`
    });
    const record = svc.getById(result.record.id);
    expect(record?.content).not.toContain(KEY);
    expect(record?.content).toContain("<SECRET>");
  });

  it("redacts content on update", () => {
    const svc = makeService();
    const { record } = svc.create({
      workspaceHash: "ws",
      sessionId: "s1",
      category: "fact",
      topic: "deploy",
      content: "Deploy from CI"
    });
    const updated = svc.update({ id: record.id, content: `OPENAI_API_KEY=${KEY}` });
    expect(updated?.content).not.toContain(KEY);
  });
});
