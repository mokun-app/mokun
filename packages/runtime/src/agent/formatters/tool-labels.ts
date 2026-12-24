/**
 * Friendly action labels for various agent tools.
 *
 * Prose source for activity lines, as display-catalog phrases (key + data
 * args): `toolLabelPhrase` decides, the catalog words it in each UI
 * language, `formatToolLabel` is its base-language text. Rail titles/icons live
 * in presentation (`tool-rail-titles`, `resolveToolPresentationIcon`); arg
 * peeling is shared via `tool-arg-extract`.
 */

import { asScalarString } from "../../utils/unknown-record.js";
import { delegatedToolName } from "../../tools/tool-selectors.js";
import {
  phrase,
  renderBasePhrase,
  textPhrase
} from "../presentation/display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { agentToolLabelPhrase, mcpPartsLabel } from "./tool-labels-agent.js";
import { artifactToolLabelPhrase } from "./tool-labels-artifact.js";
import { checksToolLabelPhrase } from "./tool-labels-checks.js";
import { gitToolLabelPhrase } from "./tool-labels-git.js";
import { outlineToolLabelPhrase } from "./tool-labels-outline.js";
import { shellToolLabelPhrase } from "./tool-labels-shell.js";
import { webToolLabelPhrase } from "./tool-labels-web.js";
import { workspaceToolLabelPhrase } from "./tool-labels-workspace.js";
import { mcpToolParts } from "../presentation/mcp-result-records.js";

interface ToolLabelConfig {
  toolName: string;
  args?: Record<string, unknown>;
}

export function formatToolLabel(config: ToolLabelConfig): string {
  return renderBasePhrase(toolLabelPhrase(config));
}

const FAMILY_LABELS = [
  gitToolLabelPhrase,
  outlineToolLabelPhrase,
  agentToolLabelPhrase,
  workspaceToolLabelPhrase,
  checksToolLabelPhrase,
  artifactToolLabelPhrase,
  shellToolLabelPhrase,
  webToolLabelPhrase
] as const;

export function toolLabelPhrase(config: ToolLabelConfig): DisplayPhrase {
  const { toolName, args } = config;
  const parsedArgs = ((typeof args === "string" ? JSON.parse(args) : args) ?? {}) as Record<
    string,
    unknown
  >;
  for (const family of FAMILY_LABELS) {
    const label = family(toolName, parsedArgs);
    if (label !== undefined) return label;
  }

  switch (toolName) {
    case "workspace_navigate": {
      const delegated = delegatedToolName("workspace_navigate", parsedArgs);
      if (delegated === "workspace_navigate") return phrase("label.navigating_code");
      if (delegated === "workspace_symbol_type") {
        const symbol = parsedArgs?.symbol;
        return symbol === undefined || symbol === null
          ? phrase("label.looking_up_type_symbol")
          : phrase("label.looking_up_type", { symbol: asScalarString(symbol) });
      }
      return toolLabelPhrase({ ...config, toolName: delegated });
    }
    default:
      if (!toolName || toolName === "undefined" || toolName === "null") {
        return phrase("label.running_inferred_action");
      }
      if (toolName.startsWith("mcp_")) {
        const parts = mcpToolParts(toolName);
        if (parts) return textPhrase(mcpPartsLabel(parts));
      }
      if (toolName.includes(".")) {
        const parts = toolName.split(".");
        const cat = parts[0] ? parts[0].charAt(0).toUpperCase() + parts[0].slice(1) : "";
        const tool = parts.slice(1).join(" ");
        const toolDisplay = tool.charAt(0).toUpperCase() + tool.slice(1);
        return textPhrase(`${cat}: ${toolDisplay}`);
      }
      return phrase("label.running_tool", { tool: toolName.replace(/_/g, " ") });
  }
}
