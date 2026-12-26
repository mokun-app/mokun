/**
 * Schemas of the two sub-agent tools. Both are executed by the orchestrator's
 * sub-agent batch (`orchestrator/sub-agent-spawn-turn.ts`), which owns the
 * sessions, the parent brief and the write accounting — so the descriptors'
 * own `execute` only answers a call that reached them outside that loop.
 *
 * The when- and how-to-delegate guidance lives in these descriptions on
 * purpose: they are the single owner, so no prompt text mentions sub-agents.
 */

import type { SubAgentDefinition } from "./sub-agent/agent-definitions.js";
import { truncateWithin } from "../utils/text-utils.js";
import type { ToolDescriptor } from "./sub-agent/types.js";
import type { SubAgentModelChoice } from "./sub-agent/sub-agent-model-pick.js";

const NOT_IN_LOOP =
  "[error] Sub-agent tools run inside the main agent loop only; do the work directly here.";

function spawnDescription(hasProjectAgents: boolean): string {
  return (
    "Delegate one self-contained task to an autonomous sub-agent with its own context window; you see only its report. " +
    "Spawn one when: the user asks for work to be delegated, split up or run in parallel (in whatever words or language); a skill tells you to; " +
    (hasProjectAgents ? "a project agent listed below fits the task; " : "") +
    'or, on your own, for a large read-only investigation that would flood your context (many files or documents, research with several independent angles) — use agent_type "explore" for that. ' +
    "Otherwise do the work yourself: small tasks and work tightly coupled to what you are editing stay here.\n\n" +
    "The sub-agent does not see this conversation: write the brief for a stranger. It explores the workspace (and any folder granted to this chat) itself. " +
    "Many files: give each explore agent one group of files and ask for every finding with its ref (Licenses.xlsx#Costs!C5, Report.pdf#p=4) so you can cite and check it. " +
    "Research with several independent angles (products to compare, separate sub-questions): spawn one explore agent per angle in the same response, so they run side by side. Each brief is self-contained and asks for a short finding with its source links; synthesize the findings yourself. A single lookup needs no sub-agent. " +
    "The result names an agent id — continue that agent with subagent_task (its context is kept)."
  );
}

const TASK_DESCRIPTION =
  "Talk to sub-agents you spawned. " +
  'action="message" with agent_id + message: a finished agent resumes with its context and returns a new report; a running one reads the message at its next turn. ' +
  'action="wait" (optional agent_id): block until a background agent finishes; returns every report ready by then and names the agents still running. ' +
  'action="stop" with agent_id: cancel a running agent. action="list": every agent with id, type and status.';

/** A model list shorter than this has nothing to choose; the `model` argument is not offered. */
const MIN_MODEL_CHOICES = 2; // @provenance design

const MAX_CATALOG_DESCRIPTION_CHARS = 160;

/** The project's named agents, appended to the spawn description (fixed per conversation). */
function agentCatalog(definitions: readonly SubAgentDefinition[]): string {
  if (definitions.length === 0) return "";
  const lines = definitions.map((definition) => {
    const text = definition.description.replace(/\s+/g, " ");
    const short = truncateWithin(text, MAX_CATALOG_DESCRIPTION_CHARS);
    return `- ${definition.name}: ${short}`;
  });
  return `\n\nProject agents — pass the name as \`agent_type\` to use one (it brings its own instructions and tools):\n${lines.join("\n")}`;
}

/** Whether some model id is listed under more than one provider (then `provider` picks the listing). */
function listsSharedModelIds(models: readonly SubAgentModelChoice[]): boolean {
  if (models.length < MIN_MODEL_CHOICES) return false;
  return new Set(models.map((choice) => choice.model)).size < models.length;
}

/**
 * The models a spawn may name, one line each. It never marks the chat's own
 * model: the pick can change mid-session, the description must not.
 */
function modelCatalog(models: readonly SubAgentModelChoice[]): string {
  if (models.length < MIN_MODEL_CHOICES) return "";
  const lines = models.map((choice) => {
    const facts = [
      choice.providerLabel,
      choice.hosting,
      choice.loaded === true ? "loaded" : undefined,
      choice.displayName
    ].filter((fact): fact is string => !!fact);
    return `- ${choice.model} — ${facts.join(", ")}`;
  });
  const shared = listsSharedModelIds(models)
    ? " An id listed under several providers runs on this chat's provider unless you also pass `provider`, which the user must have named."
    : "";
  return (
    "\n\nModels — omit `model` to run on this chat's current model. Pass another id only when the user asked for that model, " +
    `or when it runs on this chat's provider and is hosted or already loaded; anything else is refused.${shared}\n` +
    lines.join("\n")
  );
}

const SERIAL_LANE_NOTE =
  "\n\nThis session's server decodes one request at a time: sub-agents run one after another here, not side by side, and each re-reads its whole brief from scratch. " +
  "Several sub-agents therefore take several times as long as one. Spawn several only when the work splits into independent parts that are each worth that time; otherwise do it yourself or hand it to a single sub-agent.";

/**
 * The sub-agent card for a session whose server runs one request at a time
 * (resolved once at session start; the card then stays byte-stable). Every
 * other tool, and the card of any other server, passes through unchanged.
 */
export function withSerialLaneNote(tools: readonly ToolDescriptor[]): ToolDescriptor[] {
  return tools.map((tool) =>
    tool.name === "spawn_subagent"
      ? { ...tool, description: `${tool.description ?? ""}${SERIAL_LANE_NOTE}` }
      : tool
  );
}

function spawnParameters(
  definitions: readonly SubAgentDefinition[],
  catalog: readonly SubAgentModelChoice[]
): NonNullable<ToolDescriptor["parameters"]> {
  return {
    type: "object",
    properties: {
      prompt: {
        type: "string",
        description:
          "Full brief for the sub-agent: goal, relevant paths/symbols, constraints, and what its report must contain."
      },
      description: {
        type: "string",
        description: "3–7 word label shown to the user (e.g. 'Trace auth token refresh')."
      },
      agent_type: {
        type: "string",
        enum: ["explore", "general", ...definitions.map((definition) => definition.name)],
        description:
          definitions.length > 0
            ? '"explore" = read-only (locate, trace, review, plan); "general" = may edit, run commands and verify; or a project agent name.'
            : '"explore" = read-only (locate, trace, review, plan); "general" = may edit, run commands and verify.'
      },
      background: {
        type: "boolean",
        description: "true = return immediately and deliver the report later as a notice."
      },
      ...(catalog.length >= MIN_MODEL_CHOICES
        ? {
            model: {
              type: "string",
              description:
                "Model id from the Models list. Omit to run on this chat's current model."
            }
          }
        : {}),
      ...(listsSharedModelIds(catalog)
        ? {
            provider: {
              type: "string",
              description:
                "Provider name from the Models list, only when that model id is listed under several providers."
            }
          }
        : {}),
      ctx_files: {
        type: "array",
        items: { type: "string" },
        description:
          "Workspace files the sub-agent needs. Their current content is embedded in the brief within its context budget; the rest are listed for it to open."
      }
    },
    required: ["prompt", "agent_type"]
  };
}

/**
 * `spawn_subagent` and `subagent_task` — pass both or neither to the tool
 * surface. `definitions` (project / user / imported agent files) are read
 * once per conversation, and so is the model `catalog`, so the schema stays
 * byte-stable for its lifetime.
 */
export function createSubAgentToolDescriptors(
  definitions: readonly SubAgentDefinition[] = [],
  catalog: readonly SubAgentModelChoice[] = []
): ToolDescriptor[] {
  return [
    {
      name: "spawn_subagent",
      description: `${spawnDescription(definitions.length > 0)}${agentCatalog(definitions)}${modelCatalog(catalog)}`,
      parameters: spawnParameters(definitions, catalog),
      execute: () => Promise.resolve(NOT_IN_LOOP)
    },
    {
      name: "subagent_task",
      description: TASK_DESCRIPTION,
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["message", "wait", "stop", "list"]
          },
          agent_id: {
            type: "string",
            description: "Sub-agent id (or name) from spawn_subagent / list."
          },
          message: {
            type: "string",
            description: "action=message: follow-up, answer to its question, or a correction."
          },
          background: {
            type: "boolean",
            description: "action=message on a finished agent: resume in the background."
          }
        },
        required: ["action"]
      },
      execute: () => Promise.resolve(NOT_IN_LOOP)
    }
  ];
}
