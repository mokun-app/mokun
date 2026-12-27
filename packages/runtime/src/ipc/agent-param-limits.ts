/**
 * Size limits of the agent methods' params. The shapes (`param-shapes/agents.ts`)
 * say what a value is; these say how much of it one request may carry, so a
 * client cannot hand a run, a draft or a rule list an unbounded body.
 */

import {
  AGENT_GRANT_MAX_CHARS,
  AGENT_MAX_GRANTS,
  AGENT_PROMPT_MAX_CHARS,
  AGENT_MAX_SKILLS,
  AGENT_SKILL_MAX_CHARS,
  AGENT_MAX_TRIGGERS,
  AGENT_SCRIPT_MAX_CHARS,
  AGENT_THINKING_MAX_CHARS,
  AGENT_TITLE_MAX_CHARS
} from "../agent/sub-agent/agent-definition-fields.js";
import { BROWSER_WORKFLOW_NAME_MAX_CHARS } from "../tools/browser-pane/browser-pane-workflows.js";
import { AGENT_NAME_MAX_CHARS } from "../agent/sub-agent/agent-definitions.js";

type Input = Record<string, unknown>;
type Refinement = (method: string, input: Input) => void;

/**
 * Characters of free text a request carries: a run's `@` text, a draft's description.
 * @provenance cap
 */
const TEXT_MAX_CHARS = 20_000;
/**
 * Characters of one id-like value: an agent name, a project id, a digest, a rule.
 * @provenance cap
 */
const ID_MAX_CHARS = 512;
/**
 * Characters of one path in a request.
 * @provenance cap
 */
const PATH_MAX_CHARS = 4_096;
/**
 * Characters of a BCP-47 language tag (the longest registered form).
 * @provenance external
 */
const LOCALE_MAX_CHARS = 35;
/**
 * Fields of one trigger object in a preview request (kind, every, at, cron, path, pattern, hours …).
 * @provenance cap
 */
const TRIGGER_MAX_FIELDS = 16;
/**
 * Entries of a list inside a trigger (hours, days).
 * @provenance cap
 */
const TRIGGER_LIST_MAX_ENTRIES = 64;
/**
 * Entries of a list in a request: grants, paths, attachments, triggers.
 * @provenance cap
 */
const LIST_MAX_ENTRIES = 200;
/**
 * Rows the inbox returns in one call.
 * @provenance cap
 */
const INBOX_MAX_ROWS = 500;
/**
 * Next runs a trigger preview lists in one call.
 * @provenance cap
 */
const PREVIEW_MAX_COUNT = 100;

function tooLong(method: string, key: string, max: number): never {
  throw new Error(`${method} ${key} is too long (at most ${max} characters)`);
}

function text(input: Input, method: string, key: string, max: number): void {
  const value = input[key];
  if (typeof value === "string" && value.length > max) tooLong(method, key, max);
}

function strings(input: Input, method: string, key: string, maxEntries: number, maxChars: number) {
  const value = input[key];
  if (!Array.isArray(value)) return;
  if (value.length > maxEntries)
    throw new Error(`${method} ${key} holds at most ${maxEntries} entries`);
  for (const entry of value) {
    if (typeof entry === "string" && entry.length > maxChars) tooLong(method, key, maxChars);
  }
}

function identity(method: string, input: Input): void {
  text(input, method, "name", AGENT_NAME_MAX_CHARS);
  text(input, method, "rule", AGENT_GRANT_MAX_CHARS);
  for (const key of ["projectId", "digest", "fromSessionId"])
    text(input, method, key, ID_MAX_CHARS);
  text(input, method, "locale", LOCALE_MAX_CHARS);
}

function modelRef(method: string, fields: Input, key: string): void {
  const model = fields[key];
  if (typeof model !== "object" || model === null) return;
  for (const part of ["provider", "id"]) {
    const value = (model as Input)[part];
    if (typeof value === "string" && value.length > ID_MAX_CHARS) {
      tooLong(method, `${key}.${part}`, ID_MAX_CHARS);
    }
  }
}

function definition(method: string, input: Input): void {
  identity(method, input);
  text(input, method, "expectedDigest", ID_MAX_CHARS);
  definitionBody(method, input.definition);
}

/** The fields of a definition a save or an unsaved dry run carries. */
function definitionBody(method: string, body: unknown): void {
  if (typeof body !== "object" || body === null) return;
  const fields = body as Input;
  text(fields, method, "name", AGENT_NAME_MAX_CHARS);
  text(fields, method, "title", AGENT_TITLE_MAX_CHARS);
  text(fields, method, "prompt", AGENT_PROMPT_MAX_CHARS);
  text(fields, method, "script", AGENT_SCRIPT_MAX_CHARS);
  text(fields, method, "workflow", BROWSER_WORKFLOW_NAME_MAX_CHARS);
  text(fields, method, "thinking", AGENT_THINKING_MAX_CHARS);
  text(fields, method, "description", TEXT_MAX_CHARS);
  strings(fields, method, "grants", AGENT_MAX_GRANTS, AGENT_GRANT_MAX_CHARS);
  strings(fields, method, "skills", AGENT_MAX_SKILLS, AGENT_SKILL_MAX_CHARS);
  strings(fields, method, "tools", LIST_MAX_ENTRIES, ID_MAX_CHARS);
  modelRef(method, fields, "model");
  const notify = fields.notify;
  if (typeof notify === "object" && notify !== null) {
    const mode = (notify as Input).mode;
    if (typeof mode === "string" && mode.length > ID_MAX_CHARS) {
      tooLong(method, "notify.mode", ID_MAX_CHARS);
    }
  }
  if (Array.isArray(fields.triggers) && fields.triggers.length > AGENT_MAX_TRIGGERS) {
    throw new Error(`${method} triggers holds at most ${AGENT_MAX_TRIGGERS} entries`);
  }
  // A saved trigger holds what a previewed one may: scalar fields and short lists.
  if (Array.isArray(fields.triggers)) {
    for (const trigger of fields.triggers as unknown[]) checkTrigger(method, trigger);
  }
}

/** One trigger as a preview reads it: a few scalar fields, short lists, no nested objects. */
function triggerObject(method: string, input: Input): void {
  checkTrigger(method, input.trigger);
}

function checkTrigger(method: string, trigger: unknown): void {
  if (typeof trigger !== "object" || trigger === null) return;
  const entries = Object.entries(trigger as Input);
  if (entries.length > TRIGGER_MAX_FIELDS) {
    throw new Error(`${method} trigger holds at most ${TRIGGER_MAX_FIELDS} fields`);
  }
  for (const [key, value] of entries) {
    const max = key === "path" ? PATH_MAX_CHARS : ID_MAX_CHARS;
    if (typeof value === "string" && value.length > max) tooLong(method, `trigger.${key}`, max);
    if (Array.isArray(value)) {
      if (value.length > TRIGGER_LIST_MAX_ENTRIES) {
        throw new Error(
          `${method} trigger.${key} holds at most ${TRIGGER_LIST_MAX_ENTRIES} entries`
        );
      }
      for (const entry of value) {
        if (typeof entry === "string" && entry.length > ID_MAX_CHARS) {
          tooLong(method, `trigger.${key}`, ID_MAX_CHARS);
        }
        if (typeof entry === "object" && entry !== null) {
          throw new Error(`${method} trigger.${key} may not hold objects`);
        }
      }
    }
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      throw new Error(`${method} trigger.${key} may not be an object`);
    }
  }
}

export const AGENT_PARAM_LIMITS: Readonly<Record<string, Refinement>> = {
  runAgent: (method, input) => {
    identity(method, input);
    text(input, method, "extraText", TEXT_MAX_CHARS);
    strings(input, method, "attachments", LIST_MAX_ENTRIES, ID_MAX_CHARS);
    definitionBody(method, input.definition);
  },
  suggestAgentName: (method, input) => {
    identity(method, input);
    text(input, method, "title", AGENT_TITLE_MAX_CHARS);
    // Longer than a name may be: the answer says so instead of the transport refusing.
    text(input, method, "handle", AGENT_TITLE_MAX_CHARS);
  },
  saveAgent: definition,
  deleteAgent: identity,
  moveAgent: (method, input) => {
    identity(method, input);
    for (const end of [input.from, input.to]) {
      if (typeof end === "object" && end !== null) {
        text(end as Input, method, "projectId", ID_MAX_CHARS);
      }
    }
  },
  listAgentRuns: identity,
  addAgentGrant: identity,
  trustAgentDefinition: identity,
  checkAgent: identity,
  setAgentPaused: identity,
  listAgentInbox: (method, input) => {
    identity(method, input);
    const limit = input.limit;
    if (typeof limit === "number" && (limit < 1 || limit > INBOX_MAX_ROWS)) {
      throw new Error(`${method} limit must be between 1 and ${INBOX_MAX_ROWS}`);
    }
  },
  draftAgent: (method, input) => {
    identity(method, input);
    text(input, method, "text", TEXT_MAX_CHARS);
    modelRef(method, input, "model");
  },
  describeAgentGrants: (method, input) => {
    text(input, method, "locale", LOCALE_MAX_CHARS);
    strings(input, method, "grants", LIST_MAX_ENTRIES, AGENT_GRANT_MAX_CHARS);
    strings(input, method, "saved", LIST_MAX_ENTRIES, AGENT_GRANT_MAX_CHARS);
    const used = input.lastUsed;
    if (typeof used === "object" && used !== null && Object.keys(used).length > LIST_MAX_ENTRIES) {
      throw new Error(`${method} lastUsed holds at most ${LIST_MAX_ENTRIES} entries`);
    }
  },
  editAgentGrants: (method, input) => {
    strings(input, method, "grants", LIST_MAX_ENTRIES, AGENT_GRANT_MAX_CHARS);
    const change = input.change;
    if (typeof change !== "object" || change === null) return;
    const fields = change as Input;
    for (const key of ["server", "tool", "host", "rule", "kind", "level", "mode"]) {
      text(fields, method, key, ID_MAX_CHARS);
    }
    text(fields, method, "path", PATH_MAX_CHARS);
    text(fields, method, "text", AGENT_GRANT_MAX_CHARS);
    strings(fields, method, "rules", LIST_MAX_ENTRIES, AGENT_GRANT_MAX_CHARS);
  },
  listAgents: identity,
  listAgentTemplates: identity,
  listScheduledWorkspaces: (method, input) => {
    strings(input, method, "paths", LIST_MAX_ENTRIES, PATH_MAX_CHARS);
    const slots = input.slots;
    if (typeof slots === "number" && (slots < 0 || slots > LIST_MAX_ENTRIES)) {
      throw new Error(`${method} slots must be between 0 and ${LIST_MAX_ENTRIES}`);
    }
  },
  previewAgentTrigger: (method, input) => {
    text(input, method, "locale", LOCALE_MAX_CHARS);
    triggerObject(method, input);
    const count = input.count;
    if (typeof count === "number" && (count < 0 || count > PREVIEW_MAX_COUNT)) {
      throw new Error(`${method} count must be between 0 and ${PREVIEW_MAX_COUNT}`);
    }
  }
};
