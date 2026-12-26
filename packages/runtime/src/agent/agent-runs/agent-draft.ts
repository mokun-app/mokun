/**
 * Describe -> draft: one utility inference turns a free-text description of a
 * job into the fields of an agent definition. The request is built by the
 * utility-inference owner (`agent/side-call/warm-side-call.ts`, isolated form: a draft
 * has no live conversation to append to), the reply is read leniently
 * (`agent/dialect/json-repair.ts`) and every field then goes through the same
 * validators a definition file does (`sub-agent/agent-definition-fields.ts`,
 * `isValidAgentName`, the permission-rule grammar). A part that does not
 * validate is dropped with a warning; the draft never carries a name, tool or
 * grant the app does not have.
 *
 * The brief is fixed English and the description is data; no word in any
 * language decides anything, so the same path serves every language.
 */

import type { ChatCompletionRequest } from "../../provider/openai-provider-types.js";
import type { ProviderGateway } from "../../models/provider-types.js";
import { checkPermissionRule } from "../../permissions/permission-rule-parse.js";
import {
  WEB_FETCH_RULE,
  WEB_SEARCH_RULE,
  type ParsedPermissionRule
} from "../../permissions/permission-rules.js";
import { parseJsonLenient } from "../dialect/json-repair.js";
import { claudeToolFamily } from "../../skills/skill-tool-vocabulary-map.js";
import { failOpenBounds, withLearnedDeadline } from "../../utils/deadline.js";
import { opClass } from "../../utils/learned-deadline.js";
import { truncate } from "../../utils/text-utils.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { asRecord, asScalarString } from "../../utils/unknown-record.js";
import { structuredReplyUsesGrammar } from "../policy/harness-strictness.js";
import type { ServingClass } from "../task-harness/task-harness-types.js";
import {
  parseGrants,
  parseTriggers,
  AGENT_PROMPT_MAX_CHARS,
  AGENT_TITLE_MAX_CHARS,
  type AgentTrigger
} from "../sub-agent/agent-definition-fields.js";
import { isValidAgentName, mapDefinitionTools } from "../sub-agent/agent-definitions.js";
import { buildWarmSideCall, looksLikeInBandToolCall } from "../side-call/warm-side-call.js";
import { isRegistrableHost } from "../../utils/public-suffix.js";
import { globFolderProblem } from "./folder-scope.js";
import { hostTimeZone } from "./host-time-zone.js";
import { nextOccurrence } from "../sub-agent/schedule.js";
import { effectiveNotifyMode, isNotifyMode, type NotifyMode } from "../sub-agent/quiet-run.js";
import {
  type AgentDraftCatalog,
  AGENT_DRAFT_RESPONSE_FORMAT,
  buildAgentDraftBrief
} from "./agent-draft-brief.js";

export interface AgentDraft {
  title: string;
  name: string;
  description: string;
  prompt: string;
  triggers: AgentTrigger[];
  tools: string[];
  grants: string[];
  notifyMode: NotifyMode;
}

/** A part of the draft that the run dropped or could not use (`code`; `subject`: the offending text). */
export interface AgentDraftWarning {
  code:
    | "name_invalid"
    | "description_missing"
    | "prompt_missing"
    | "trigger_dropped"
    | "tool_unknown"
    | "grant_dropped"
    | "grant_unknown"
    | "grant_needs_explicit"
    | "notify_invalid";
  subject?: string;
}

export type AgentDraftResult =
  | { ok: true; draft: AgentDraft; warnings: AgentDraftWarning[] }
  | { ok: false; reason: "empty" | "error" | "unusable" | "cut"; detail?: string };
/**
 * Reply budget for one definition: instructions up to a few paragraphs plus the structured fields.
 * @provenance cap
 */
const DRAFT_REPLY_TOKENS = 2_500;
/**
 * Prior for how long a draft may take before the caller falls back to the plain pre-fill.
 * @provenance prior
 */
const DRAFT_DEADLINE_MS = 90_000;
// @provenance cap
const MAX_DESCRIPTION_CHARS = 400;

function text(value: unknown, max: number): string {
  return typeof value === "string" ? truncate(value.trim(), max, "") : "";
}

/** Keys a grammar fills with null / "" for an unused field are the same as absent. */
function withoutEmptyFields(entry: unknown): unknown {
  const record = asRecord(entry);
  if (!record) return entry;
  return Object.fromEntries(
    Object.entries(record).filter(
      ([, value]) => value !== null && value !== "" && !(Array.isArray(value) && value.length === 0)
    )
  );
}

function catalogToolNames(catalog: AgentDraftCatalog): Set<string> {
  return new Set([...catalog.tools, ...catalog.mcpServers.flatMap((server) => server.tools)]);
}

const SHELL_TOOLS: ReadonlySet<string> = new Set(claudeToolFamily("Bash") ?? []);

function pickTools(
  raw: unknown,
  known: ReadonlySet<string>,
  warnings: AgentDraftWarning[]
): string[] {
  const names = Array.isArray(raw)
    ? raw.filter((entry): entry is string => typeof entry === "string")
    : [];
  const out = new Set<string>();
  for (const name of names) {
    const mapped = mapDefinitionTools(name) ?? [];
    const valid = mapped.filter((tool) => known.has(tool));
    if (valid.length === 0) warnings.push({ code: "tool_unknown", subject: name });
    for (const tool of valid) out.add(tool);
  }
  return [...out];
}

const SCOPED_FILE_RULES: ReadonlySet<string> = new Set(["Read", "Edit"]);

/** Whether a file rule names a concrete place: the one folder verdict (`folder-scope.ts`). */
function fileScopeIsConcrete(rule: ParsedPermissionRule): boolean {
  return rule.pattern?.kind === "path" && globFolderProblem(rule.pattern.glob) === undefined;
}

/**
 * A grant the draft may keep: it parses, names only tools and servers the app
 * has, and stays scoped — `Read` / `Edit` of a concrete place, `WebFetch` of a
 * named site, an individual MCP tool the app lists. A bare tool, a whole server, a
 * shell command, a deletion or the browser is something the user adds
 * knowingly; a draft never asks for it.
 */
function grantProblem(
  rule: string,
  known: ReadonlySet<string>,
  servers: ReadonlySet<string>
): AgentDraftWarning["code"] | undefined {
  const parsed = checkPermissionRule(rule, "allow", "session");
  // A shared suffix (`com`, `github.io`) parses as a rule but names every site below it.
  if (parsed === "public-suffix") return "grant_needs_explicit";
  if (typeof parsed === "string") return "grant_dropped";
  if (parsed.mcpServer !== undefined) {
    if (!servers.has(parsed.mcpServer)) return "grant_unknown";
    if (parsed.mcpPrefix !== undefined) return "grant_needs_explicit";
    return known.has(parsed.tools[0] ?? "") ? undefined : "grant_unknown";
  }
  if (parsed.tools.some((tool) => SHELL_TOOLS.has(tool) || tool === "workspace_delete")) {
    return "grant_needs_explicit";
  }
  if (!parsed.tools.some((tool) => known.has(tool))) return "grant_unknown";
  const name = rule.trim().split("(")[0]!;
  if (name === WEB_SEARCH_RULE && parsed.pattern === undefined) return undefined;
  if (name === WEB_FETCH_RULE) {
    // A bare TLD or a shared suffix (`com`, `co.uk`, `github.io`) names every site below it.
    return parsed.pattern?.kind === "domain" && isRegistrableHost(parsed.pattern.host)
      ? undefined
      : "grant_needs_explicit";
  }
  if (SCOPED_FILE_RULES.has(name)) {
    return fileScopeIsConcrete(parsed) ? undefined : "grant_needs_explicit";
  }
  return "grant_needs_explicit";
}

function pickGrants(
  raw: unknown,
  known: ReadonlySet<string>,
  servers: ReadonlySet<string>,
  warnings: AgentDraftWarning[]
): string[] {
  const dropped: string[] = [];
  const grants = parseGrants(raw, (message) => dropped.push(message));
  for (const message of dropped) warnings.push({ code: "grant_dropped", subject: message });
  return grants.filter((rule) => {
    const problem = grantProblem(rule, known, servers);
    if (problem) warnings.push({ code: problem, subject: rule });
    return problem === undefined;
  });
}

function pickTriggers(raw: unknown, warnings: AgentDraftWarning[], now: Date): AgentTrigger[] {
  const entries = Array.isArray(raw) ? raw.map(withoutEmptyFields) : raw;
  return parseTriggers(entries, (message) =>
    warnings.push({ code: "trigger_dropped", subject: message })
  ).filter((trigger) => {
    // A `once` slot that has already gone by would never run.
    const past =
      trigger.kind === "schedule" &&
      trigger.every === "once" &&
      !nextOccurrence(trigger, now, hostTimeZone());
    if (past) warnings.push({ code: "trigger_dropped", subject: "once trigger is in the past" });
    return !past;
  });
}

/** The validated draft of a model reply, or null when the reply holds no JSON object. */
export function parseAgentDraft(
  reply: string,
  catalog: AgentDraftCatalog,
  now: Date = new Date()
): { draft: AgentDraft; warnings: AgentDraftWarning[] } | null {
  const parsed = parseJsonLenient(reply, { extractFromProse: true, expectRoot: "object" });
  const record = parsed.ok ? asRecord(parsed.value) : undefined;
  if (!record) return null;
  const warnings: AgentDraftWarning[] = [];
  const known = catalogToolNames(catalog);
  const servers = new Set(catalog.mcpServers.map((server) => server.id));

  const rawName = text(record.name, 80);
  const name = isValidAgentName(rawName) ? rawName : "";
  if (!name) warnings.push({ code: "name_invalid", ...(rawName ? { subject: rawName } : {}) });
  const description = text(record.description, MAX_DESCRIPTION_CHARS);
  if (!description) warnings.push({ code: "description_missing" });
  const prompt = text(record.prompt, AGENT_PROMPT_MAX_CHARS);
  if (!prompt) warnings.push({ code: "prompt_missing" });

  const triggers = pickTriggers(record.triggers, warnings, now);
  const notify = record.notifyMode;
  if (notify !== undefined && notify !== null && !isNotifyMode(notify)) {
    warnings.push({ code: "notify_invalid", subject: asScalarString(notify) });
  }
  const unattended = triggers.length > 0;
  return {
    draft: {
      title: text(record.title, AGENT_TITLE_MAX_CHARS) || description,
      name,
      description,
      prompt,
      triggers,
      tools: pickTools(record.tools, known, warnings),
      grants: pickGrants(record.grants, known, servers, warnings),
      notifyMode: effectiveNotifyMode(isNotifyMode(notify) ? notify : undefined, unattended)
    },
    warnings
  };
}

export interface DraftAgentInput {
  gateway: Pick<ProviderGateway, "createChatCompletion">;
  /** The model that writes the draft (the app default unless the user picked one). */
  modelId: string;
  servingClass: ServingClass;
  description: string;
  catalog: AgentDraftCatalog;
  locale?: string;
  signal?: AbortSignal;
  /** The clock the brief shows (tests); default now. */
  now?: Date;
}

/** One draft call under a learned deadline; never throws. */
export async function draftAgentFromDescription(input: DraftAgentInput): Promise<AgentDraftResult> {
  if (!input.description.trim()) return { ok: false, reason: "empty" };
  const brief = buildAgentDraftBrief(input.description, input.catalog, input.locale, input.now);
  const { request } = buildWarmSideCall({
    brief,
    replyTokens: DRAFT_REPLY_TOKENS,
    isolated: {
      modelId: input.modelId,
      messages: [{ role: "user", content: brief }],
      enableThinking: false
    }
  });
  const call: ChatCompletionRequest = {
    ...request,
    ...(structuredReplyUsesGrammar(input.servingClass)
      ? { response_format: AGENT_DRAFT_RESPONSE_FORMAT }
      : {})
  };
  try {
    const response = await withLearnedDeadline(
      opClass("generate", "agent-draft", input.modelId),
      failOpenBounds(DRAFT_DEADLINE_MS),
      () => input.gateway.createChatCompletion(call, input.signal),
      undefined
    );
    if (!response) return { ok: false, reason: "error", detail: "deadline" };
    const choice = response.choices[0];
    if (choice?.finish_reason === "length") return { ok: false, reason: "cut" };
    const reply = choice?.message.content ?? "";
    if (looksLikeInBandToolCall(reply)) return { ok: false, reason: "unusable" };
    const draft = parseAgentDraft(reply, input.catalog, input.now);
    return draft ? { ok: true, ...draft } : { ok: false, reason: "unusable" };
  } catch (error) {
    return { ok: false, reason: "error", detail: unknownErrorMessage(error) };
  }
}
