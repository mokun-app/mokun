import { describe, expect, it } from "vitest";
import { readChatMessage, type ChatMessage } from "../../domain/presentation.js";
import { buildRowScopes } from "./row-scope.js";

function row(fields: Record<string, unknown>): ChatMessage {
  const parsed = readChatMessage({ text: "", ...fields });
  if (!parsed) throw new Error("fixture row must parse");
  return parsed;
}

const transcript = [
  row({ id: "u1", order: 1, role: "user", text: "one", createdAt: 10, checkpointRunId: "run-1" }),
  row({ id: "a1", order: 2, role: "assistant", text: "first" }),
  row({ id: "u2", order: 3, role: "user", text: "two", createdAt: 20 }),
  row({
    id: "w1",
    order: 4,
    role: "tool",
    toolName: "workspace_write",
    presentation: {
      kind: "tool",
      phase: "completed",
      title: "Write",
      summary: "w",
      icon: "write",
      countsInDiff: true,
      targetPath: "a.ts"
    }
  }),
  row({
    id: "a2",
    order: 5,
    role: "assistant",
    text: "second",
    turnPresentation: {
      turnId: "t",
      startedAt: 1,
      steps: [
        { id: "s", kind: "tool", phase: "completed", title: "T", summary: "T", icon: "write" }
      ]
    }
  })
];

describe("buildRowScopes", () => {
  const scopes = buildRowScopes(transcript, undefined);

  it("finds the nearest preceding user message", () => {
    expect(scopes.get("u1")?.precedingUser).toBeNull();
    expect(scopes.get("a1")?.precedingUser?.id).toBe("u1");
    expect(scopes.get("a2")?.precedingUser?.id).toBe("u2");
  });

  it("keeps a message sent into a run on the run that was under way", () => {
    const [asked, first, steered, ...rest] = transcript;
    const run = [asked!, first!, { ...steered!, continuesRun: true as const }, ...rest];
    const scope = buildRowScopes(run, undefined).get("a2");
    expect(scope?.precedingUser?.id).toBe("u2");
    expect(scope?.runStart?.checkpointRunId).toBe("run-1");
    expect(scopes.get("a2")?.runStart?.id).toBe("u2");
  });

  it("marks only the last assistant as latest", () => {
    expect(scopes.get("a1")?.isLatestAssistant).toBe(false);
    expect(scopes.get("a2")?.isLatestAssistant).toBe(true);
  });

  it("collects write-tool sources for assistant rows with a rail", () => {
    expect(scopes.get("a2")?.hydrationSources).toEqual([
      { messageId: "w1", toolName: "workspace_write", pathHint: "a.ts" }
    ]);
    expect(scopes.get("a1")?.hydrationSources).toEqual([]);
  });

  it("hydrates from the whole transcript when the drawn rows leave out the rail's tools", () => {
    const drawn = transcript.filter((message) => message.role !== "tool");
    const rowScopes = buildRowScopes(drawn, undefined, undefined, transcript);
    expect(rowScopes.get("a2")?.hydrationSources).toEqual([
      { messageId: "w1", toolName: "workspace_write", pathHint: "a.ts" }
    ]);
    expect(rowScopes.has("w1")).toBe(false);
  });

  it("flags only the latest plan approval", () => {
    const plans = [
      row({ id: "u", order: 1, role: "user", text: "plan" }),
      row({ id: "p1", order: 2, role: "assistant", text: "plan A", planApproval: true }),
      row({ id: "p2", order: 3, role: "assistant", text: "plan B", planApproval: true })
    ];
    const planScopes = buildRowScopes(plans, undefined);
    expect(planScopes.get("p1")?.isLatestPlanApproval).toBe(false);
    expect(planScopes.get("p2")?.isLatestPlanApproval).toBe(true);
  });

  it("marks the rows from the last user message on as the newest turn", () => {
    expect(scopes.get("a1")?.isNewestTurn).toBe(false);
    expect(scopes.get("u2")?.isNewestTurn).toBe(true);
    expect(scopes.get("a2")?.isNewestTurn).toBe(true);
  });

  it("reuses the previous scope objects while their content is unchanged", () => {
    const again = buildRowScopes([...transcript], undefined, scopes);
    for (const message of transcript) expect(again.get(message.id)).toBe(scopes.get(message.id));
  });

  it("replaces only the scopes a new message changes", () => {
    const grown = [...transcript, row({ id: "a3", order: 6, role: "assistant", text: "third" })];
    const next = buildRowScopes(grown, undefined, scopes);
    expect(next.get("a2")).not.toBe(scopes.get("a2"));
    expect(next.get("a2")?.isLatestAssistant).toBe(false);
    expect(next.get("u1")).toBe(scopes.get("u1"));
    expect(next.get("a1")).toBe(scopes.get("a1"));
  });
});
