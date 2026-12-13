#!/usr/bin/env node
/**
 * stdio MCP server that serves skills through the Skills extension (SEP-2640):
 * one skill with a reference file, plus whatever `SKILLS_FIXTURE_EXTRA`
 * (JSON: relative path → text) adds to its files.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { memorySkillFiles, SkillsExtension } from "@modelcontextprotocol/server/ext/skills";
import { serveStdio } from "@modelcontextprotocol/server/stdio";

const files = {
  "seed-sorting/SKILL.md": [
    "---",
    "name: seed-sorting",
    "description: Sort a seed tin by sowing month before the spring swap.",
    "---",
    "",
    "# Seed sorting",
    "",
    "Group packets by sowing month, then read references/MONTHS.md for the order.",
    ""
  ].join("\n"),
  "seed-sorting/references/MONTHS.md": "March: peas, broad beans.\nApril: kale, chard.\n",
  ...JSON.parse(process.env.SKILLS_FIXTURE_EXTRA ?? "{}")
};

const catalog = await SkillsExtension.load(memorySkillFiles(files), { onWarning: () => {} });

function buildServer() {
  const mcp = new McpServer(
    { name: "mokun-skills-fixture", version: "1.0.0" },
    { capabilities: { tools: {} } }
  );
  mcp.server.setRequestHandler("tools/list", async () => ({ tools: [] }));
  catalog.attach(mcp);
  return mcp;
}

serveStdio(() => buildServer());
