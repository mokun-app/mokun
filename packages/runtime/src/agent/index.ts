/**
 * Agent sub-package — core types, utilities, and infrastructure for
 * sub-agent management.
 *
 * Runtime core exports:
 * - [`AgentEventEmitter`](events.ts#AgentEventEmitter) — event system
 * - [`StreamAccumulator`](stream-accumulator.ts#StreamAccumulator) — streaming state
 * - [`ToolMiddleware`, `composeMiddlewares`](tool-middleware.ts) — middleware chain
 * - [`ToolRegistry`](tool-registry.ts#ToolRegistry) — dynamic tool registration
 */

export type {
  AgentEvent,
  AnyAgentEvent,
  ChildAddedAgentEvent,
  ContentAgentEvent,
  EventSubscription,
  OrchestratorId,
  StatusAgentEvent,
  StopRequestedAgentEvent,
  StreamTelemetryAgentEvent,
  ToolCallAgentEvent,
  ToolResultAgentEvent,
  TurnDiscardedAgentEvent,
  TurnStartedAgentEvent,
  TurnEndedAgentEvent
} from "./events.js";

export { AgentEventEmitter } from "./events.js";

export type { AgentEventType, AgentEventHandler, AgentStatus } from "./events.js";

export { StreamAccumulator } from "./stream-accumulator.js";

export type { ToolMiddleware, ToolRunner } from "./tool-middleware.js";

export { composeMiddlewares } from "./tool-middleware.js";

export type { RegisteredTool } from "./tool-registry.js";

export { ToolRegistry } from "./tool-registry.js";
