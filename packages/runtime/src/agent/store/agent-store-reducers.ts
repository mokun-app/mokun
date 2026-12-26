import type { TodoItem } from "../../tools/todo.js";
import type { AgentState, GenerationPhase } from "../../contracts/agent-state.js";

export { capMessages } from "../store-message-retention.js";

/**
 * A run that ended — answered, blocked, stopped or failed — works on nothing
 * until the next one, so no item stays "in progress". The item returns to
 * pending, never to completed: only the model marks work done, and the plan
 * shows what it left open.
 */
export function settleTodosAtRunEnd(todos: TodoItem[]): TodoItem[] {
  // Same array when nothing changes: the wire differ compares by reference.
  if (!todos.some((todo) => todo.status === "in_progress")) return todos;
  return todos.map((todo) =>
    todo.status === "in_progress" ? { ...todo, status: "pending" as const } : todo
  );
}

/** Keep the harness loop alive for reasoning-only micro-turns inside a tool run. */
export function resolveGeneratingAfterAssistantCommit(input: {
  hasToolCalls: boolean;
  hasVisibleText: boolean;
  reasoning?: string;
  prevGenerationPhase?: GenerationPhase;
  prevGenerationNotice?: string | undefined;
}): Pick<AgentState, "generating" | "generationPhase" | "generationNotice"> {
  // What a stopped run still reports is its answer so far; the next turn's start leaves this phase.
  if (input.prevGenerationPhase === "stopped") {
    return {
      generating: false,
      generationPhase: "stopped",
      generationNotice: input.prevGenerationNotice
    };
  }
  const reasoningOnlyMidTurn =
    !input.hasToolCalls && !input.hasVisibleText && Boolean(input.reasoning?.trim());
  if (input.hasToolCalls || reasoningOnlyMidTurn) {
    return {
      generating: true,
      generationPhase:
        input.prevGenerationPhase === "idle" || input.prevGenerationPhase === undefined
          ? "working"
          : input.prevGenerationPhase,
      generationNotice: input.prevGenerationNotice
    };
  }
  return {
    generating: false,
    generationPhase: "idle",
    generationNotice: undefined
  };
}
