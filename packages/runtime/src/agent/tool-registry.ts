/**
 * Tool registry for dynamic tool registration and lookup.
 *
 * Inspired by late-main's [`ToolRegistry`](references/late-main/internal/tool/tool.go:11)
 * which stores available tools and provides name-based retrieval during
 * tool call execution.
 */

import type { ProviderToolDefinition } from "../provider/openai-compatible-gateway.js";

// ---------------------------------------------------------------------------
// Core types
// ---------------------------------------------------------------------------

/**
 * A registered tool that can be executed by an agent.
 *
 * Extends the standard `ProviderToolDefinition` with an executable
 * [`execute()`](RegisteredTool.execute) method.
 */
export interface RegisteredTool extends ProviderToolDefinition {
  /** Unique name used to identify this tool in LLM responses. */
  readonly name: string;

  /** Tool type (always "function" for supported tools). */
  readonly type: "function";

  /** Human-readable description shown to the LLM. */
  readonly description?: string;

  /** JSON Schema describing the tool's parameters. */
  readonly parameters?: Record<string, unknown>;

  /** Bridged MCP tools only: the server declared the tool read-only (`readOnlyHint` / host declaration). */
  readonly readOnly?: boolean;

  /**
   * Execute this tool with the given arguments (as a JSON string).
   * @param args — JSON-encoded arguments object
   * @returns the tool's result as a string
   */
  execute(args: string): Promise<string>;
}

/** The registry entry for an executable tool descriptor (config tools, controller tool surface). */
export function toRegisteredTool(tool: {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
  execute: (args: string) => Promise<string>;
  readOnly?: boolean;
}): RegisteredTool {
  return {
    name: tool.name,
    type: "function",
    function: {
      name: tool.name,
      ...(tool.description !== undefined && { description: tool.description }),
      ...(tool.parameters !== undefined && { parameters: tool.parameters })
    },
    ...(tool.description !== undefined && { description: tool.description }),
    ...(tool.parameters !== undefined && { parameters: tool.parameters }),
    ...(tool.readOnly ? { readOnly: true } : {}),
    execute: tool.execute
  };
}

// ---------------------------------------------------------------------------
// Registry class
// ---------------------------------------------------------------------------

/**
 * Stores available tools and provides name-based retrieval.
 *
 * The registry is used by both the main agent and sub-agents to look up
 * tool implementations during execution. Sub-agents inherit tools from
 * their parent (minus `spawn_subagent` to prevent recursion).
 */
export class ToolRegistry {
  private readonly tools = new Map<string, RegisteredTool>();

  /**
   * Register a tool in the registry.
   * If a tool with the same name already exists, it is replaced.
   *
   * @param tool — the tool to register
   */
  register(tool: RegisteredTool): void {
    this.tools.set(tool.name, tool);
  }

  /**
   * Get a tool by name, or `undefined` if not found.
   *
   * @param name — the tool's unique name
   * @returns the registered tool, or undefined
   */
  get(name: string): RegisteredTool | undefined {
    return this.tools.get(name);
  }

  /**
   * Get all registered tools as an array.
   *
   * @returns array of all registered tools (order not guaranteed)
   */
  all(): RegisteredTool[] {
    return Array.from(this.tools.values());
  }

  /**
   * Check whether a tool with the given name is registered.
   *
   * @param name — the tool's unique name
   * @returns true if the tool exists in the registry
   */
  has(name: string): boolean {
    return this.tools.has(name);
  }

  /**
   * Remove a tool from the registry by name.
   *
   * @param name — the tool's unique name
   * @returns true if the tool was found and removed
   */
  remove(name: string): boolean {
    return this.tools.delete(name);
  }

  /**
   * Register multiple tools at once.
   *
   * @param tools — array of tools to register
   */
  registerMany(tools: RegisteredTool[]): void {
    for (const tool of tools) {
      this.register(tool);
    }
  }

  /**
   * Get the number of registered tools.
   */
  get size(): number {
    return this.tools.size;
  }

  /**
   * Clear all registered tools from the registry.
   */
  clear(): void {
    this.tools.clear();
  }

  /**
   * Create a shallow copy of this registry with all its tools.
   */
  clone(): ToolRegistry {
    const copy = new ToolRegistry();
    for (const tool of this.tools.values()) {
      copy.register(tool);
    }
    return copy;
  }

  /**
   * Create a new registry that excludes tools with names in the skip list.
   *
   * Used by sub-agents to inherit all parent tools except `spawn_subagent`
   * and other recursion-prevention entries (matching late-main at
   * [`agent.go:64`](references/late-main/internal/agent/agent.go:64)).
   *
   * @param skipNames — set of tool names to exclude
   */
  without(skipNames: Set<string>): ToolRegistry {
    const copy = new ToolRegistry();
    for (const [name, tool] of this.tools) {
      if (!skipNames.has(name)) {
        copy.register(tool);
      }
    }
    return copy;
  }
}
