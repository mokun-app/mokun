import { getCavemanSystemPrompt, type CavemanLevel } from "../theme.js";

import {
  communicationSection,
  judgmentSection,
  getSharedToolUseSection
} from "./sections/index.js";
import { type PreferredEditFormat } from "../../tools/workspace-write/edit-guidance.js";
import { buildSurfaceContractSections, buildSurfaceRole } from "./mode-reminder.js";
import { CHAT_SURFACE_SENTINEL } from "../prepare-tools.js";

import type { McpServerCatalogEntry } from "../../tools/mcp-tool-policy.js";
import type { SteeringVerbosity } from "../../models/model-adaptivity.js";
import { truncateWithin } from "../../utils/text-utils.js";

export interface PromptDeps {
  workspaceSummary: string;
  cavemanLevel: CavemanLevel;
  mcpServerCatalog?: McpServerCatalogEntry[];
  /** Drives whole-file vs anchored edit guidance in the system prompt. */
  preferredEditFormat?: PreferredEditFormat;
  /**
   * When true, skip the WORKSPACE/CHAT STORAGE suffix — the Context Epoch
   * env source owns that block via ambient baseline merge (choice B).
   */
  omitWorkspaceSuffix?: boolean;
}

interface ToolAvailability {
  names: Set<string>;
  has(name: string): boolean;
}

function buildToolAvailability(toolNames: string[] | undefined): ToolAvailability {
  const names = new Set(toolNames ?? []);
  return {
    names,
    // has() checks both the raw name and the mcp-prefixed variant
    has: (name: string) => names.has(name) || [...names].some((n) => n.endsWith(`_${name}`))
  };
}

/** What the two inventory renderings read of this request's MCP surface. */
interface McpInventoryState {
  mcpToolNames: string[];
  unavailable: string[];
  unavailableSet: ReadonlySet<string>;
  canLoadDeferred: boolean;
  canSearch: boolean;
  viaSearch: (entry: McpServerCatalogEntry) => boolean;
  partlyLoaded: (entry: McpServerCatalogEntry) => boolean;
}

function minimalMcpInventory(
  state: McpInventoryState,
  catalog: McpServerCatalogEntry[] | undefined
): string {
  const { mcpToolNames, unavailable, unavailableSet } = state;
  const { canLoadDeferred, canSearch, viaSearch, partlyLoaded } = state;
  if (catalog && catalog.length > 0) {
    const parts = catalog.map((entry) => {
      const status = unavailableSet.has(entry.serverId)
        ? "down"
        : partlyLoaded(entry)
          ? `${entry.loadedToolCount}/${entry.toolCount}`
          : entry.loaded
            ? "loaded"
            : viaSearch(entry)
              ? "search"
              : entry.taskEnabled
                ? "deferred"
                : "idle";
      return `${entry.serverId}:${status}`;
    });
    const down = unavailable.length > 0 ? ` UNAVAILABLE: ${unavailable.join(", ")}.` : "";
    const load = canLoadDeferred ? " Call enable_mcp_server for idle/deferred." : "";
    const search =
      canSearch && catalog.some((entry) => viaSearch(entry) || partlyLoaded(entry))
        ? " search: search_mcp_tools → call_mcp_tool."
        : "";
    return `MCP: ${parts.join(", ")}.${down}${load}${search} Do not invent servers.`;
  }
  if (mcpToolNames.length === 0) {
    return unavailable.length > 0 ? `MCP UNAVAILABLE: ${unavailable.join(", ")}.` : "";
  }
  return `MCP tools loaded (${mcpToolNames.length}). Do not invent servers.`;
}

function mcpCatalogBlock(
  state: McpInventoryState,
  catalog: McpServerCatalogEntry[],
  unavailableBlock: string | null
): string {
  const { mcpToolNames, unavailable, unavailableSet } = state;
  const { canLoadDeferred, viaSearch, partlyLoaded } = state;
  const loaded = catalog.filter((entry) => entry.loaded);
  const deferred = catalog.filter((entry) => !entry.loaded && !viaSearch(entry));
  const searchOnly = catalog.filter(viaSearch);
  const partial = catalog.filter(partlyLoaded);
  return [
    "MCP integrations (lazy-loaded to save context):",
    ...catalog.map((entry) => {
      const down = unavailableSet.has(entry.serverId) ? " — UNAVAILABLE" : "";
      const status = partlyLoaded(entry)
        ? ` — ${entry.loadedToolCount} loaded, the rest via search`
        : entry.loaded
          ? " — loaded this task"
          : viaSearch(entry)
            ? " — large, via search"
            : entry.taskEnabled
              ? " — task-enabled, schemas not on this request"
              : " — not loaded";
      return `- **${entry.serverId}**: ${entry.toolCount} tool(s)${status}${down}`;
    }),
    loaded.length > 0
      ? `Loaded MCP tools in this request: ${mcpToolNames.map((name) => `\`${name}\``).join(", ") || "(none yet)"}`
      : "No MCP server schemas are loaded yet.",
    deferred.length > 0
      ? canLoadDeferred
        ? "Call `enable_mcp_server` with the server id to put a deferred server's tools on this request."
        : null
      : searchOnly.length === 0 && partial.length === 0
        ? "All connected MCP servers needed for this task are already loaded."
        : null,
    searchOnly.length > 0 || partial.length > 0
      ? "Reach MCP tools not in this request via `search_mcp_tools` → `call_mcp_tool`."
      : null,
    unavailableBlock,
    unavailable.length > 0
      ? "You MAY tell the user an MCP server is unavailable when it is listed as UNAVAILABLE above."
      : "Do not claim an MCP server is unavailable when it appears in this catalog as loaded/connected."
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n");
}

function buildChatMcpInventory(
  tools: ToolAvailability,
  fullCatalog: McpServerCatalogEntry[] | undefined,
  unavailableServerNames: string[] = [],
  steering: SteeringVerbosity = "verbose"
): string {
  const unavailable = [...new Set(unavailableServerNames.map((n) => n.trim()).filter(Boolean))]
    .filter((id) => fullCatalog === undefined || fullCatalog.some((entry) => entry.serverId === id))
    .sort();
  const mcpToolNames = [...tools.names].filter((name) => name.startsWith("mcp_")).sort();
  const unavailableSet = new Set(unavailable);
  // Name the loader only when it is on this request (e.g. never on the companion).
  const canLoadDeferred = tools.has("enable_mcp_server");
  // Large servers route through the fixed search/call pair (`resolveMcpServerRoute`).
  const canSearch = tools.names.has("search_mcp_tools") && tools.names.has("call_mcp_tool");
  const viaSearch = (entry: McpServerCatalogEntry) => entry.route === "call" && !entry.loaded;
  // Loaded, yet only some schemas are on the wire (standing pins): the rest
  // stays reachable through the search pair, and the model must be told so.
  const partlyLoaded = (entry: McpServerCatalogEntry) =>
    canSearch && entry.loaded && entry.loadedToolCount < entry.toolCount;
  // A server is listed only when this surface can reach it: loaded, enabled for
  // the task, or behind an offered loader / search pair. Naming one with no
  // route is a dead end the model cannot act on.
  const hasRoute = (entry: McpServerCatalogEntry) =>
    entry.loaded || entry.taskEnabled || (viaSearch(entry) ? canSearch : canLoadDeferred);
  const catalog = fullCatalog?.filter(hasRoute);

  const state = {
    mcpToolNames,
    unavailable,
    unavailableSet,
    canLoadDeferred,
    canSearch,
    viaSearch,
    partlyLoaded
  };

  if (steering === "minimal") return minimalMcpInventory(state, catalog);

  const unavailableBlock =
    unavailable.length > 0
      ? [
          "MCP servers currently UNAVAILABLE (down or circuit-open) — do NOT call their tools:",
          ...unavailable.map(
            (id) => `- **${id}**: unreachable. Tell the user; continue without \`mcp_${id}_*\`.`
          )
        ].join("\n")
      : null;

  if (catalog && catalog.length > 0) return mcpCatalogBlock(state, catalog, unavailableBlock);

  if (mcpToolNames.length === 0) {
    return [
      "No MCP server tools are present in this request. Do not claim a connected MCP server is available unless one of its tools is listed in the provider tool set.",
      unavailableBlock
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n\n");
  }

  return [
    "MCP server tools present in this request:",
    ...mcpToolNames.map((name) => `- \`${name}\``),
    "These tools are callable now. Do not claim you cannot see MCP servers or connected tools when the needed tool appears in this list.",
    unavailableBlock
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n");
}

/**
 * Build the cached system prompt for a surface (chat | code).
 *
 * One top-level mode per surface, so everything the model needs to work lives
 * here with system-role authority. The prefix varies only with session-stable
 * inputs (surface, model edit profile, caveman level — the
 * prompt-cache key in `send-composer-live-prompt.ts`); it never varies with the
 * loaded tool set or the turn.
 *
 * Section order:
 * 1. Surface role
 * 2. Surface contract (+ file-editing strategy on code)
 * 3. Judgment (shared)
 * 4. Communication (shared)
 * 5. Tool use (shared)
 * 6. Workspace / chat storage summary (unless Context Epoch env owns it)
 * 7. Caveman level override
 *
 * Ambient facts (env, instructions, date, skill catalog, folder) are
 * owned by the Context Epoch plane — not inlined here. Loaded skill bodies
 * are conversation content (`skills/skill-history.ts`), never part of this prompt.
 */
export function buildSystemPrompt(deps: PromptDeps): string {
  const {
    workspaceSummary,
    cavemanLevel,
    preferredEditFormat = "replace",
    omitWorkspaceSuffix = false
  } = deps;
  // NOTE: the tool set / mcpServerCatalog are intentionally NOT read here.
  // The stable prefix must not vary with the loaded tool set, or every
  // lazy load (`enable_mcp_server`) would also rewrite it. The volatile tool
  // inventory is injected at the request tail via buildToolContextReminder.
  const isChatSurface = workspaceSummary.includes(CHAT_SURFACE_SENTINEL);

  const sections: string[] = [
    buildSurfaceRole(isChatSurface),
    ...buildSurfaceContractSections({ isChatSurface, preferredEditFormat }),
    judgmentSection(),
    communicationSection(),
    getSharedToolUseSection()
  ];

  let systemPrompt = sections.map(normalizePromptSection).join("\n\n====\n\n");

  // Workspace / chat-storage block: either here (legacy) or via Context Epoch
  // env ambient baseline merge (omitWorkspaceSuffix). Date is never in the
  // prefix — Context Epoch history source.
  if (!omitWorkspaceSuffix) {
    systemPrompt += isChatSurface
      ? `\n\nCHAT STORAGE:\n${workspaceSummary}`
      : `\n\nWORKSPACE:\n${workspaceSummary}`;
  }

  // The todo reminder is intentionally NOT part of the system prompt: it
  // changes on every todo update and would invalidate the provider's prefix
  // cache for the whole conversation. It rides the ephemeral request tail.

  if (cavemanLevel !== "off") {
    systemPrompt += `\n\n${getCavemanSystemPrompt(cavemanLevel)}`;
  }

  return systemPrompt;
}

/**
 * The part of a built system prompt the harness itself wrote: everything up to
 * and including the tool-use section. The workspace block follows it and is the
 * user's words, so an answer may quote it freely.
 */
export function harnessOwnedPromptText(systemPrompt: string): string {
  const lastOwned = normalizePromptSection(getSharedToolUseSection());
  const at = systemPrompt.indexOf(lastOwned);
  return at < 0 ? "" : systemPrompt.slice(0, at + lastOwned.length);
}

/**
 * Volatile per-turn context injected at the END of the request (never in the
 * cached system-prompt prefix): tool inventory that changes as tools are
 * lazy-loaded — the connected-MCP inventory. Never
 * session-constant builtin guidance: that belongs in the prefix or the schema. Date admits via
 * Context Epoch (`mokun/date` history source).
 *
 * The orchestrator appends the return value as an ephemeral `system` message,
 * exactly like the todo tracker reminder.
 *
 * Hard cap: TOOL CONTEXT is re-served every turn and must leave room in the
 * 2 kB ephemeral tail for session + incident steering.
 */
const TOOL_CONTEXT_BYTE_BUDGET = 1024; // @provenance design

export function buildToolContextReminder(deps: {
  availableToolNames?: string[];
  mcpServerCatalog?: McpServerCatalogEntry[];
  /** Configured/circuit-open servers the model must not call. */
  mcpUnavailableServerNames?: string[];
  workspaceRoot?: string;
  steering?: SteeringVerbosity;
}): string {
  const tools = buildToolAvailability(deps.availableToolNames);
  const toolNames = deps.availableToolNames ?? [];
  const steering = deps.steering ?? "verbose";
  const mcpToolNames = toolNames.filter((name) => name.startsWith("mcp_"));
  const hasMcpDelta =
    (deps.mcpServerCatalog?.length ?? 0) > 0 ||
    mcpToolNames.length > 0 ||
    (deps.mcpUnavailableServerNames?.length ?? 0) > 0;
  const blocks = [
    hasMcpDelta
      ? buildChatMcpInventory(
          tools,
          deps.mcpServerCatalog,
          deps.mcpUnavailableServerNames ?? [],
          steering
        )
      : undefined
  ].filter((block): block is string => Boolean(block));
  if (blocks.length === 0) return "";
  const body = `[TOOL CONTEXT]\n${blocks.join("\n\n")}`;
  if (body.length <= TOOL_CONTEXT_BYTE_BUDGET) return body;
  return truncateWithin(body, TOOL_CONTEXT_BYTE_BUDGET);
}

function normalizePromptSection(section: string): string {
  return section
    .trim()
    .replace(/^====\s*/u, "")
    .trim();
}
