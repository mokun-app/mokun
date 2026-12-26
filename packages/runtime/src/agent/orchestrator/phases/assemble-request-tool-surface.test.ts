import { describe, expect, it } from "vitest";
import type {
  ProviderMessage,
  ProviderToolDefinition
} from "../../../provider/openai-compatible-gateway.js";
import {
  assembleRequestToolSurface,
  commitStructuredToolModeCatalog
} from "./assemble-request-tool-surface.js";
import { LoopBootstrapRecord } from "../loop-turn/loop-turn-bootstrap-record.js";
import { RunSteeringState } from "../loop-turn/loop-turn-steering-state.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import { DialectLatchState } from "../host-dialect-state.js";
import { ToolSurfaceState } from "../host-tool-surface-state.js";
import type { ModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { detectTaskHarnessContext } from "../../greenfield-task-detection.js";
import {
  defaultTaskHarnessContext,
  type TaskHarnessContext
} from "../../task-harness/task-harness-types.js";
import { makeTempDir } from "@mokun/core/test-support";
import { SubmitInputState } from "../host-submit-input-state.js";
import { hostStub } from "../host-stub-test-support.js";

function submitInputOf(traceSubmitId: string): SubmitInputState {
  const submitInput = new SubmitInputState();
  submitInput.beginTrace(traceSubmitId, undefined);
  return submitInput;
}

const TEST_PROFILE = {
  preferredEditFormat: "replace",
  intentTracing: "off"
} as unknown as ModelRuntimeProfile;

function mockHost(userMessages: string[], tools: ProviderToolDefinition[] = []): OrchestratorHost {
  const history: ProviderMessage[] = userMessages.map((content) => ({
    role: "user",
    content
  }));
  const toolSurface = new ToolSurfaceState();
  if (tools.length > 0) toolSurface.invalidateToolSpecs();
  return hostStub<OrchestratorHost>({
    history: {
      getHistory: () => history
    },
    registry: { all: () => tools },
    toolSurface,
    dialect: new DialectLatchState(),
    acc: {},
    systemPrompt: "system",
    promptStability: { observe: () => null },
    traceRecorder: undefined,
    submitInput: submitInputOf("test"),
    id: "agent",
    responseMode: "code",
    setRunControl: () => {}
  });
}

async function snapshotFor(userMessage: string): Promise<TaskHarnessContext> {
  const workspaceRoot = await makeTempDir("mokun-tool-surface-");
  await writeFile(path.join(workspaceRoot, "a.ts"), "export {}\n", "utf8");
  await writeFile(path.join(workspaceRoot, "b.ts"), "export {}\n", "utf8");
  await writeFile(path.join(workspaceRoot, "c.ts"), "export {}\n", "utf8");
  return detectTaskHarnessContext({ workspaceRoot, userMessage });
}

function mockTctx(taskHarness: TaskHarnessContext = defaultTaskHarnessContext()): TurnContext {
  return {
    loopCtx: {
      editRecovery: {},
      bootstrapRecord: new LoopBootstrapRecord(),
      steering: new RunSteeringState(),
      taskHarness
    },
    streamHandler: {
      suppressStructuredToolEnvelopePreview: false,
      suppressVisibleAnswerStreaming: false
    },
    runFrozenToolSpecs: undefined,
    runFrozenToolSpecsVersion: undefined
  } as unknown as TurnContext;
}

describe("assembleRequestToolSurface research latch (snapshot view)", () => {
  it("does not latch research when the latest message is an implementation brief", async () => {
    const latest = "bau jetzt eine native raytracing app in swift mit metal";
    const host = mockHost(["research the best webgpu tutorials online", latest]);
    const result = assembleRequestToolSurface(
      host,
      mockTctx(await snapshotFor(latest)),
      historyFromHost(host),
      TEST_PROFILE
    );
    expect(result.researchOnlyTurn).toBe(false);
  });

  it("stays research-only when the latest message is still research", async () => {
    const latest = "recherchiere aktuelle webgpu benchmarks und vergleiche die ansätze";
    const host = mockHost(["bau eine website", latest]);
    // The snapshot (overlay-owned in production) says research-only; the
    // surface follows it, never the earlier build message.
    const result = assembleRequestToolSurface(
      host,
      mockTctx({ ...(await snapshotFor(latest)), actClass: "ask", researchOnly: true }),
      historyFromHost(host),
      TEST_PROFILE
    );
    expect(result.researchOnlyTurn).toBe(true);
  });

  it("does not treat a defect report naming code identifiers as research", async () => {
    const snapshot = await snapshotFor(
      "req.body is empty when I submit the form:\nTypeError: Cannot read properties of undefined (reading 'name')\n    at submit (src/api.ts:12:9)"
    );
    expect(snapshot.actClass).toBe("bug_report");
    expect(snapshot.researchOnly).toBe(false);
  });

  it("reads the snapshot, not the per-turn history text", () => {
    const host = mockHost(["recherchiere aktuelle webgpu benchmarks"]);
    const result = assembleRequestToolSurface(
      host,
      mockTctx({ ...defaultTaskHarnessContext(), researchOnly: false }),
      historyFromHost(host),
      TEST_PROFILE
    );
    expect(result.researchOnlyTurn).toBe(false);
  });
});

function historyFromHost(host: OrchestratorHost): ProviderMessage[] {
  return host.history.getHistory();
}

const PRECISION_AND_WRITE_TOOLS: ProviderToolDefinition[] = [
  "workspace_replace",
  "workspace_edit_anchored",
  "workspace_replace_symbol",
  "workspace_rename_symbol",
  "workspace_create",
  "workspace_append",
  "shell_exec"
].map((name) => ({
  name,
  type: "function" as const,
  function: { name, description: `${name} schema`, parameters: { type: "object" } }
}));

function mockHostWithTools(
  tools: ProviderToolDefinition[],
  userMessages: string[] = ["fix the auth bug"]
): OrchestratorHost {
  return mockHost(userMessages, tools);
}

describe("assembleRequestToolSurface whole-file must not shrink the frozen schema", () => {
  it("keeps identical names, order, and serialized bytes across edit preference", () => {
    const tools = PRECISION_AND_WRITE_TOOLS;
    const searchTctx = mockTctx();
    const search = assembleRequestToolSurface(mockHostWithTools(tools), searchTctx, [], {
      ...TEST_PROFILE,
      preferredEditFormat: "replace"
    } as ModelRuntimeProfile);

    const wholeTctx = mockTctx();
    const whole = assembleRequestToolSurface(mockHostWithTools(tools), wholeTctx, [], {
      ...TEST_PROFILE,
      preferredEditFormat: "whole"
    } as ModelRuntimeProfile);

    expect(search.schemaFingerprint.names).toEqual(tools.map((tool) => tool.function.name));
    expect(whole.schemaFingerprint).toEqual(search.schemaFingerprint);
    expect(JSON.stringify(whole.toolSpecs)).toBe(JSON.stringify(search.toolSpecs));
    for (const name of [
      "workspace_replace",
      "workspace_edit_anchored",
      "workspace_rename_symbol"
    ]) {
      expect(search.schemaFingerprint.names).toContain(name);
    }
  });

  it("reuses the same frozen schema hash across a 10-turn no-MCP loop", () => {
    const host = mockHostWithTools(PRECISION_AND_WRITE_TOOLS);
    const tctx = mockTctx();
    const hashes: string[] = [];
    for (let turn = 0; turn < 10; turn++) {
      const result = assembleRequestToolSurface(host, tctx, [], TEST_PROFILE);
      hashes.push(result.schemaFingerprint.hash);
      expect(result.schemaFingerprint.names).toEqual(
        PRECISION_AND_WRITE_TOOLS.map((tool) => tool.function.name)
      );
    }
    expect(new Set(hashes).size).toBe(1);
    expect(host.toolSurface.toolSpecsVersion).toBe(1);
  });
});

describe("structured tool mode catalog is append-only history, not the tail", () => {
  function structuredHost(tools: ProviderToolDefinition[]) {
    const notices: string[] = [];
    const runControls: string[] = [];
    const host = mockHost(["fix the auth bug"], tools) as unknown as Record<string, unknown>;
    const latch = host.dialect as DialectLatchState;
    latch.adoptStructuredTools("");
    latch.forgetInstruction();
    host.setRunControl = (key: string) => runControls.push(key);
    (host.history as Record<string, unknown>).addSystemNoticeOnce = (content: string) => {
      if (notices.includes(content)) return false;
      notices.push(content);
      return true;
    };
    return { host: host as unknown as OrchestratorHost, notices, runControls };
  }

  it("commits the catalog once, never as a run control or request-only message", () => {
    const { host, notices, runControls } = structuredHost(PRECISION_AND_WRITE_TOOLS);
    const tctx = mockTctx();
    expect(commitStructuredToolModeCatalog(host, tctx, TEST_PROFILE)).toBe(true);
    expect(commitStructuredToolModeCatalog(host, tctx, TEST_PROFILE)).toBe(false);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("[STRUCTURED TOOL MODE]");
    expect(notices[0]).toContain(
      "Available tools (definitions are in the tool block): workspace_replace"
    );
    expect(notices[0]).not.toContain('"description"');

    const served: ProviderMessage[] = [{ role: "user", content: "fix the auth bug" }];
    const surface = assembleRequestToolSurface(host, tctx, served, TEST_PROFILE);
    expect(surface.historyMessages).toBe(served);
    expect(surface.structuredToolModeThisTurn).toBe(true);
    expect(runControls).toEqual([]);
  });

  it("serves the tool block and history the run had before escalating", () => {
    const history: ProviderMessage[] = [{ role: "user", content: "fix the auth bug" }];
    const native = assembleRequestToolSurface(
      mockHostWithTools(PRECISION_AND_WRITE_TOOLS),
      mockTctx(),
      history,
      TEST_PROFILE
    );
    const { host } = structuredHost(PRECISION_AND_WRITE_TOOLS);
    const structured = assembleRequestToolSurface(host, mockTctx(), history, TEST_PROFILE);

    expect(structured.structuredToolModeThisTurn).toBe(true);
    expect(JSON.stringify(structured.toolSpecs)).toBe(JSON.stringify(native.toolSpecs));
    expect(structured.schemaFingerprint).toEqual(native.schemaFingerprint);
    expect(structured.inbandDialectThisTurn).toBeUndefined();
  });

  it("keeps the in-band catalog and dialect-encoded history under the structured layer", () => {
    const history: ProviderMessage[] = [
      { role: "system", content: "system" },
      { role: "user", content: "fix the auth bug" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: "c1",
            type: "function",
            function: { name: "workspace_create", arguments: '{"path":"a.ts"}' }
          }
        ]
      },
      { role: "tool", tool_call_id: "c1", content: "created a.ts" }
    ];
    const inband = mockHostWithTools(PRECISION_AND_WRITE_TOOLS) as unknown as Record<
      string,
      unknown
    >;
    (inband.dialect as DialectLatchState).adoptInband("qwen_xml");
    const before = assembleRequestToolSurface(
      inband as unknown as OrchestratorHost,
      mockTctx(),
      history,
      TEST_PROFILE
    );
    const { host } = structuredHost(PRECISION_AND_WRITE_TOOLS);
    host.dialect.adoptInband("qwen_xml");
    const after = assembleRequestToolSurface(host, mockTctx(), history, TEST_PROFILE);

    expect(before.toolSpecs, "the in-band wire carries no tools").toBeUndefined();
    expect(after.structuredToolModeThisTurn).toBe(true);
    expect(after.toolSpecs).toBeUndefined();
    expect(after.inbandDialectThisTurn).toBe("qwen_xml");
    expect(JSON.stringify(after.historyMessages)).toBe(JSON.stringify(before.historyMessages));
    expect(JSON.stringify(after.historyMessages)).toContain("## Available tools");
  });

  it("re-commits after compaction resets the latch", () => {
    const { host, notices } = structuredHost(PRECISION_AND_WRITE_TOOLS);
    const tctx = mockTctx();
    commitStructuredToolModeCatalog(host, tctx, TEST_PROFILE);
    notices.length = 0; // compaction removed the old notice from history
    host.dialect.forgetInstruction();
    expect(commitStructuredToolModeCatalog(host, tctx, TEST_PROFILE)).toBe(true);
    expect(notices).toHaveLength(1);
  });

  /** Registry-shaped tool (the host registry exposes name/description/parameters). */
  function registryTool(name: string, description: string, argDescription: string) {
    const parameters = {
      type: "object",
      properties: { query: { type: "string", description: argDescription } }
    };
    return {
      name,
      description,
      parameters,
      type: "function" as const,
      function: { name, description, parameters }
    } as ProviderToolDefinition;
  }

  it("carries usage text only — argument schemas stay on the wire", () => {
    const { host, notices } = structuredHost([
      registryTool("lookup_thing", "Look up a thing.", "What to look up.")
    ]);
    commitStructuredToolModeCatalog(host, mockTctx(), TEST_PROFILE);
    expect(notices[0]).not.toContain('"properties"');
    expect(notices[0]).not.toContain('"type":"object"');
    const wire = assembleRequestToolSurface(host, mockTctx(), [], TEST_PROFILE).toolSpecs;
    expect(wire?.every((spec) => spec.function.parameters !== undefined)).toBe(true);
  });

  it("appends only newly offered tools when the tool set grows", () => {
    const tools = [...PRECISION_AND_WRITE_TOOLS];
    const { host, notices } = structuredHost(tools);
    const tctx = mockTctx();
    commitStructuredToolModeCatalog(host, tctx, TEST_PROFILE);
    const extra = registryTool("lookup_thing", "Look up a thing.", "Search query.");
    tools.push(extra);
    host.toolSurface.invalidateToolSpecs();
    expect(commitStructuredToolModeCatalog(host, tctx, TEST_PROFILE)).toBe(true);
    expect(notices).toHaveLength(2);
    const listed = notices[1]!
      .split("(definitions are in the tool block):")[1]!
      .split(",")
      .map((name) => name.trim());
    expect(listed).toEqual(["lookup_thing"]);
    // Removing a tool appends nothing; re-adding it does not duplicate it.
    tools.pop();
    host.toolSurface.invalidateToolSpecs();
    expect(commitStructuredToolModeCatalog(host, tctx, TEST_PROFILE)).toBe(false);
    tools.push(extra);
    host.toolSurface.invalidateToolSpecs();
    expect(commitStructuredToolModeCatalog(host, tctx, TEST_PROFILE)).toBe(false);
    expect(notices).toHaveLength(2);
  });

  it("does nothing on the native transport", () => {
    const { host, notices } = structuredHost(PRECISION_AND_WRITE_TOOLS);
    host.dialect.reset();
    expect(commitStructuredToolModeCatalog(host, mockTctx(), TEST_PROFILE)).toBe(false);
    expect(notices).toEqual([]);
  });
});

describe("offered tools versus wire tools", () => {
  it.each(["qwen_xml", undefined] as const)(
    "the request snapshot lists the offered tools when the dialect is %s",
    (dialect) => {
      const host = mockHost(["fix the auth bug"], PRECISION_AND_WRITE_TOOLS);
      if (dialect !== undefined) host.dialect.adoptInband(dialect);
      const surface = assembleRequestToolSurface(host, mockTctx(), [], TEST_PROFILE);
      expect(surface.toolSpecs === undefined).toBe(dialect !== undefined);
      expect(
        host.toolSurface.activeToolSnapshot?.toolSpecs.map((spec) => spec.function.name)
      ).toEqual(PRECISION_AND_WRITE_TOOLS.map((spec) => spec.function.name));
    }
  );
});
