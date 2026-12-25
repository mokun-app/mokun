import type {
  EffectiveMcpConfig,
  McpBuildResult,
  McpMergeWarning,
  McpServerConfig,
  McpSourceConfig,
  McpValidationIssue
} from "../contracts/mcp-types.js";

interface IndexedServer {
  server: McpServerConfig;
  sourcePath: string;
  priority: number;
  order: number;
}

/** Merge order: a later entry in this order replaces an earlier one of the same name. */
export function compareMcpSourcePrecedence(
  a: { priority: number; order: number },
  b: { priority: number; order: number }
): number {
  return a.priority === b.priority ? a.order - b.order : a.priority - b.priority;
}

export function buildEffectiveMcpConfig(input: {
  sources: McpSourceConfig[];
  issues: McpValidationIssue[];
}): McpBuildResult {
  const warnings: McpMergeWarning[] = [];
  const byName = new Map<string, IndexedServer>();

  const sortedSources = [...input.sources].sort(compareMcpSourcePrecedence);

  for (const source of sortedSources) {
    for (const server of source.config.servers) {
      const existing = byName.get(server.name);
      if (existing) {
        warnings.push({
          serverName: server.name,
          winnerPath: source.filePath,
          replacedPath: existing.sourcePath,
          reason: "Higher priority source replaced duplicate server name"
        });
      }

      byName.set(server.name, {
        server,
        sourcePath: source.filePath,
        priority: source.priority,
        order: source.order
      });
    }
  }

  const servers = [...byName.values()]
    .sort(compareMcpSourcePrecedence)
    .map((entry) => entry.server);

  const effective: EffectiveMcpConfig = {
    schemaVersion: "1.0.0",
    generatedAt: Date.now(),
    servers
  };

  return {
    effective,
    issues: input.issues,
    warnings
  };
}
