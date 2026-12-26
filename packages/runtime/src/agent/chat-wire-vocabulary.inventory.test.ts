import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { designProjectSentinel } from "../contracts/design-project-sentinel.js";
import { DESIGN_OUTPUT_TYPES, type DesignOutputType } from "../contracts/design-output-type.js";
import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import {
  resolveChatClientProfile,
  resolveChatDeferredToolNames
} from "../tools/chat-tool-surface.js";
import { handleGetArtifactCraft } from "../tools/definitions/handlers/artifact-template-handlers.js";
import { CHAT_SURFACE_ARTIFACT_TOOL_SET } from "./artifact-tool-names.js";
import { CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS } from "./code-surface-policy.js";
import {
  CHAT_PROJECT_ONLY_TOOLS,
  CHAT_SURFACE_SENTINEL,
  prepareControllerTools,
  type PrepareControllerToolsContext
} from "./prepare-tools.js";
import {
  CHAT_PROJECT_HISTORY_SENTINEL,
  CHAT_PROJECT_MANIFEST_SENTINEL
} from "./prepare-tools-shared.js";
import { buildSystemPrompt, buildToolContextReminder } from "./prompts/system-prompts.js";
import { buildFrozenWireToolSpecs } from "../tools/wire-tool-specs.js";

/**
 * AGENTS.md: model-facing text names only offered tools. The code surface has
 * `code-wire-vocabulary.inventory.test.ts`; this is the chat counterpart. The
 * chat builtin surface is fixed per client profile, so the offered set is
 * derived from the real prepare path — never a second hand-kept list. A tool
 * the default pool defers is reachable, not offered: text may name it because
 * `search_mcp_tools` announces it, and each test checks that it does.
 */
const CHAT_SUMMARY = `${CHAT_SURFACE_SENTINEL}\nroot: /tmp/mokun-chat-vocab`;
const PROJECT_SUMMARY = `${CHAT_SURFACE_SENTINEL}\n${CHAT_PROJECT_HISTORY_SENTINEL}\n${CHAT_PROJECT_MANIFEST_SENTINEL}\nroot: /tmp/mokun-chat-vocab`;

const designSummary = (outputType: DesignOutputType): string =>
  `${PROJECT_SUMMARY}\n${designProjectSentinel(outputType)}`;

const MCP_TOOLS = [
  {
    name: "mcp_demo_lookup",
    serverId: "demo",
    description: "Demo lookup",
    parameters: { type: "object", properties: { query: { type: "string" } } },
    execute: async () => ""
  }
];

/** Every tool name Mokun knows, including retired/legacy names. */
const ALL_KNOWN_TOOL_NAMES = new Set([
  ...BUILTIN_TOOLS.map((tool) => tool.function.name),
  ...CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS,
  ...CHAT_PROJECT_ONLY_TOOLS,
  ...CHAT_SURFACE_ARTIFACT_TOOL_SET,
  "enable_tool_group",
  "enable_mcp_server",
  "spawn_subagent"
]);

function context(overrides: Partial<PrepareControllerToolsContext>): PrepareControllerToolsContext {
  return {
    query: "hello",
    workspaceSummary: CHAT_SUMMARY,
    executeBuiltinTool: async () => "",
    taskEnabledMcpServers: new Set<string>(),
    resolveMcpUnavailableServers: () => [],
    ...overrides
  };
}

function descriptions(value: unknown): string[] {
  if (!value || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  return [
    ...(typeof record.description === "string" ? [record.description] : []),
    ...Object.values(record).flatMap(descriptions)
  ];
}

function enumLiterals(value: unknown): Set<string> {
  const out = new Set<string>();
  const visit = (child: unknown) => {
    if (!child || typeof child !== "object") return;
    if (Array.isArray(child)) return child.forEach(visit);
    const record = child as Record<string, unknown>;
    if (Array.isArray(record.enum)) {
      for (const entry of record.enum) if (typeof entry === "string") out.add(entry);
    }
    Object.values(record).forEach(visit);
  };
  visit(value);
  return out;
}

function unofferedReferences(
  text: string,
  offered: ReadonlySet<string>,
  argumentLiterals: ReadonlySet<string>
): string[] {
  return [...ALL_KNOWN_TOOL_NAMES].filter((name) => {
    if (offered.has(name) || argumentLiterals.has(name)) return false;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Snake-case names are distinctive bare; a plain word (`git`, `workplan`)
    // only counts when backticked — "git grep" names a command, not the tool.
    const pattern = name.includes("_") ? `(?<![\\w-])${escaped}(?![\\w-])` : `\`${escaped}\``;
    return new RegExp(pattern, "u").test(text);
  });
}

/** The default deferral a fresh chat of this workspace kind carries, as the controller latches it. */
async function prepareDefault(overrides: Partial<PrepareControllerToolsContext>) {
  const deferred = resolveChatDeferredToolNames(
    {},
    resolveChatClientProfile(overrides.workspaceSummary ?? CHAT_SUMMARY)
  );
  const result = await prepareControllerTools(
    context({
      ...overrides,
      deferredToolNames: deferred,
      deferredToolNotice: [...deferred].sort()
    })
  );
  const notice =
    result.routerTools.find((tool) => tool.name === "search_mcp_tools")?.description ?? "";
  for (const name of deferred) expect(notice, name).toContain(`\`${name}\``);
  return { result, reachable: new Set([...result.exposedToolNames, ...deferred]) };
}

const surfaces: Array<{ key: string; overrides: Partial<PrepareControllerToolsContext> }> = [
  { key: "default", overrides: {} },
  { key: "default+mcp", overrides: { mcpTools: MCP_TOOLS } },
  { key: "project", overrides: { workspaceSummary: PROJECT_SUMMARY } },
  ...DESIGN_OUTPUT_TYPES.map((outputType) => ({
    key: `design-${outputType}`,
    overrides: { workspaceSummary: designSummary(outputType), mcpTools: MCP_TOOLS }
  }))
];

describe("chat wire vocabulary inventory", () => {
  for (const surface of surfaces) {
    it(`${surface.key}: frozen tool descriptions name only offered tools`, async () => {
      const { result, reachable: offered } = await prepareDefault(surface.overrides);
      const frozen = buildFrozenWireToolSpecs(
        result.routerTools.map((tool) => ({
          type: "function" as const,
          function: {
            name: tool.name,
            ...(tool.description !== undefined ? { description: tool.description } : {}),
            ...(tool.parameters !== undefined ? { parameters: tool.parameters } : {})
          }
        })),
        { intentTracing: false, chatSurface: true }
      );
      const literals = new Set(
        frozen.flatMap((spec) => [...enumLiterals(spec.function.parameters)])
      );
      const offenders = frozen.flatMap((spec) =>
        descriptions(spec.function).flatMap((text) =>
          unofferedReferences(text, offered, literals).map(
            (name) => `${spec.function.name} -> ${name}`
          )
        )
      );
      expect(offenders).toEqual([]);
      // Foreign browser-driver tools are not in `ALL_KNOWN_TOOL_NAMES`; no card may name them.
      const foreign = frozen.flatMap((spec) =>
        descriptions(spec.function)
          .filter((text) => /Playwright|browser_navigate|browser_snapshot/.test(text))
          .map(() => spec.function.name)
      );
      expect(foreign).toEqual([]);
    });

    it(`${surface.key}: chat system prompt and tail name only offered tools`, async () => {
      const { result, reachable: offered } = await prepareDefault(surface.overrides);
      const summary = surface.overrides.workspaceSummary ?? CHAT_SUMMARY;
      const texts = [
        buildSystemPrompt({ workspaceSummary: summary, cavemanLevel: "off" }),
        buildToolContextReminder({
          availableToolNames: result.exposedToolNames,
          mcpServerCatalog: [
            { serverId: "demo", toolCount: 1, loaded: false, taskEnabled: false }
          ] as never
        })
      ];
      const offenders = texts.flatMap((text) => unofferedReferences(text, offered, new Set()));
      expect(offenders).toEqual([]);
    });
  }

  // `get_artifact_craft` is a tool result the model reads in design sessions:
  // every family it serves names only the tools that output type offers.
  for (const outputType of DESIGN_OUTPUT_TYPES) {
    it(`design-${outputType}: craft doctrine results name only offered tools`, async () => {
      const project = makeTempDirSync("mokun-craft-vocab-");
      const chat = path.join(project, "chats", "35d76c35-ca04-4e06-b60e-e89c676d9476");
      mkdirSync(chat, { recursive: true });
      writeFileSync(
        path.join(project, ".mokun-chat-project.json"),
        JSON.stringify({ id: "p", design: { outputType } })
      );
      const offered = new Set(
        (await prepareControllerTools(context({ workspaceSummary: designSummary(outputType) })))
          .exposedToolNames
      );
      const listed = JSON.parse(handleGetArtifactCraft({ list: true }, chat)) as {
        families: Array<{ id: string }>;
      };
      expect(listed.families.length).toBeGreaterThan(3);
      const offenders = listed.families.flatMap((family) => {
        const result = JSON.parse(handleGetArtifactCraft({ family: family.id }, chat)) as {
          craft: string;
        };
        return unofferedReferences(result.craft, offered, new Set()).map(
          (name) => `${family.id} -> ${name}`
        );
      });
      expect(offenders).toEqual([]);
    });
  }

  // The Design tab's authored skills (`packages/runtime/design-pack/`) are
  // model-facing text in design project sessions, whose surface follows the
  // project's output type: each skill (with its template guides) names only its
  // own type's tools, a part only the tools of the skills it is staged into
  // (`SKILL_PARTS`), and the shared references (copied into every skill) only
  // tools every type offers. Upstream text never reaches the model unreviewed:
  // the stager stages no upstream guide and fails on host directives
  // (`scripts/stage-design-pack.test.mjs` ratchets both).
  it("design pack skills and references name only their design surface's tools", async () => {
    const packRoot = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../design-pack"
    );
    const stager = path.resolve(packRoot, "../../../scripts/stage-design-pack.mjs");
    const { OUTPUT_TYPE_SKILLS, SKILL_PARTS } = (await import(pathToFileURL(stager).href)) as {
      OUTPUT_TYPE_SKILLS: Record<string, string>;
      SKILL_PARTS: Record<string, string[]>;
    };
    const offeredFor = async (outputType: string): Promise<Set<string>> =>
      new Set(
        (
          await prepareControllerTools(
            context({ workspaceSummary: designSummary(outputType as DesignOutputType) })
          )
        ).exposedToolNames
      );
    // `code-skill/` is the code surface's own skill: its tools are checked against the code
    // surface in `skills/design-code-skill.test.ts`.
    const markdown = (readdirSync(packRoot, { recursive: true }) as string[]).filter(
      (rel) => rel.endsWith(".md") && !/^code-skill[\\/]/.test(rel)
    );
    expect(markdown.length).toBeGreaterThan(5);
    const offenders: string[] = [];
    for (const rel of markdown) {
      const skill = /^skills[\\/]([^\\/]+)[\\/]/.exec(rel)?.[1];
      const part = /^parts[\\/](.+)$/.exec(rel)?.[1];
      const skills = skill ? [skill] : part ? (SKILL_PARTS[part] ?? []) : null;
      const outputTypes = skills
        ? Object.keys(OUTPUT_TYPE_SKILLS).filter((type) =>
            skills.includes(OUTPUT_TYPE_SKILLS[type] ?? "")
          )
        : Object.keys(OUTPUT_TYPE_SKILLS);
      expect(outputTypes.length, `${rel}: no output type stages this skill`).toBeGreaterThan(0);
      const text = readFileSync(path.join(packRoot, rel), "utf8");
      for (const outputType of outputTypes) {
        const offered = await offeredFor(outputType);
        offenders.push(
          ...unofferedReferences(text, offered, new Set()).map(
            (name) => `${rel} (${outputType}) -> ${name}`
          )
        );
      }
    }
    expect(offenders).toEqual([]);
  });
});
