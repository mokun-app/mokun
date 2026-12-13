/**
 * Thinking capability read from the chat template a server serves: the
 * template is rendered with probe conversations under each value of the
 * thinking switches inference servers pass to templates, and what changes the
 * prompt is what the model can be told. No model or family is named — a new
 * release whose template reads the same variables needs no code.
 *
 * Switch variables are the wire contract of `chat_template_kwargs` (llama.cpp,
 * vLLM, LM Studio): `enable_thinking` / `thinking` (boolean) and
 * `reasoning_effort` (the OpenAI effort enum, `none` = off). `preserve_thinking`
 * is a history option: a template that reads it keeps earlier reasoning in the
 * prompt, which keeps the cached prefix of a thinking session reusable.
 */
import { Template } from "@huggingface/jinja";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { providerServerRoot } from "../provider/provider-url-utils.js";
import { createProbe, probeJson, type FetchLike } from "./serving-metadata-probe.js";
import type { ReasoningCapability } from "./lmstudio-reasoning-capabilities.js";

type TemplateKwargs = Record<string, unknown>;

/** Boolean switches, in the order a template's own is looked for. */
const BOOLEAN_THINKING_SWITCHES = ["enable_thinking", "thinking"] as const;

/** Wire values of `reasoning_effort`, lowest first; `none` turns thinking off. */
const PROBED_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

const PROBE_SYSTEM = { role: "system", content: "Probe system text" };
const PROBE_ASK = { role: "user", content: "Probe question text" };
const PROBE_THOUGHT = {
  role: "assistant",
  content: "Probe answer text",
  reasoning_content: "Probe reasoning text"
};
const PROBE_NEXT = { role: "user", content: "Probe follow-up text" };

/** Conversations whose generation prompt a switch must change: a question, with and without a system turn. */
const QUESTION_PROBES = [[PROBE_ASK], [PROBE_SYSTEM, PROBE_ASK]];
/** A follow-up after a reasoned answer: where a history option shows. */
const HISTORY_PROBES = [[PROBE_SYSTEM, PROBE_ASK, PROBE_THOUGHT, PROBE_NEXT]];

/** Special tokens a server reports beside its template (`/props` `bos_token` / `eos_token`). */
export interface TemplateSpecialTokens {
  bos_token?: string;
  eos_token?: string;
}

type Render = (kwargs: TemplateKwargs, conversations?: unknown[][]) => string | undefined;

function renderer(source: string, tokens: TemplateSpecialTokens): Render | undefined {
  let template: Template;
  try {
    template = new Template(source);
  } catch (error) {
    noteSuppressedError("template-reasoning-probe.parse", error, "probe");
    return undefined;
  }
  return (kwargs, conversations = QUESTION_PROBES) => {
    const rendered: string[] = [];
    for (const messages of conversations) {
      try {
        rendered.push(
          template.render({
            bos_token: tokens.bos_token ?? "",
            eos_token: tokens.eos_token ?? "",
            ...kwargs,
            messages,
            add_generation_prompt: true
          })
        );
      } catch (error) {
        // A template rejects values it does not take (`raise_exception`): that value is not offered.
        noteSuppressedError("template-reasoning-probe.render", error, "probe");
        return undefined;
      }
    }
    return rendered.join("\u0000");
  };
}

/** The first boolean switch whose two values render different prompts. */
function booleanSwitch(render: Render): string | undefined {
  return BOOLEAN_THINKING_SWITCHES.find((name) => {
    const off = render({ [name]: false });
    const on = render({ [name]: true });
    return off !== undefined && on !== undefined && off !== on;
  });
}

interface EffortGroup {
  /**
   * The effort the group is sent as: the deepest one the template names
   * itself (`low` for minimal+low, `high` for medium+high).
   */
  name: string;
  members: string[];
  prompt: string;
}

/** Efforts grouped by the prompt they render; an effort the template rejects is in none. */
function effortGroups(
  source: string,
  render: Render,
  base: TemplateKwargs,
  efforts: readonly string[]
): EffortGroup[] {
  const byPrompt = new Map<string, string[]>();
  for (const effort of efforts) {
    const prompt = render({ ...base, reasoning_effort: effort });
    if (prompt === undefined) continue;
    byPrompt.set(prompt, [...(byPrompt.get(prompt) ?? []), effort]);
  }
  const named = (effort: string) =>
    source.includes(`"${effort}"`) || source.includes(`'${effort}'`);
  return [...byPrompt].map(([prompt, members]) => ({
    name: members.findLast(named) ?? members[0]!,
    members,
    prompt
  }));
}

interface SwitchPlan {
  off?: TemplateKwargs;
  offPrompt?: string | undefined;
  /** Thinking-on levels by id, each with the kwargs that select it and the prompt it renders. */
  on: Array<{ id: string; kwargs: TemplateKwargs; prompt: string; members: string[] }>;
}

/**
 * Thinking-on levels: each effort group the template tells apart, or one `on`
 * level when it tells none apart (sent with an effort only when the bare
 * switch renders something else).
 */
function onLevels(source: string, render: Render, base: TemplateKwargs, groups: EffortGroup[]) {
  if (groups.length > 1) {
    return groups.map((group) => ({
      id: group.name,
      kwargs: { ...base, reasoning_effort: group.name },
      prompt: group.prompt,
      members: group.members
    }));
  }
  const bare = render(base);
  const only = groups[0];
  if (only && only.prompt !== bare) {
    return [
      {
        id: "on",
        kwargs: { ...base, reasoning_effort: only.name },
        prompt: only.prompt,
        members: only.members
      }
    ];
  }
  return bare === undefined ? [] : [{ id: "on", kwargs: base, prompt: bare, members: [] }];
}

function switchPlan(source: string, render: Render): SwitchPlan | undefined {
  const flag = booleanSwitch(render);
  if (flag) {
    const off = { [flag]: false };
    const base = { [flag]: true };
    const groups = effortGroups(source, render, base, PROBED_EFFORTS.slice(1));
    return { off, offPrompt: render(off), on: onLevels(source, render, base, groups) };
  }
  // No boolean switch: `reasoning_effort` alone, where `none` is the off level.
  const groups = effortGroups(source, render, {}, PROBED_EFFORTS);
  if (groups.length < 2) return undefined;
  const offGroup = groups.find((group) => group.members.includes("none"));
  const thinking = groups.filter((group) => group !== offGroup);
  return {
    ...(offGroup ? { off: { reasoning_effort: "none" }, offPrompt: offGroup.prompt } : {}),
    on: onLevels(source, render, {}, thinking)
  };
}

/** Whether `preserve_thinking: true` changes how an earlier reasoned turn renders. */
function readsPreserveThinking(render: Render, base: TemplateKwargs): boolean {
  const kept = render({ ...base, preserve_thinking: true }, HISTORY_PROBES);
  return kept !== undefined && kept !== render(base, HISTORY_PROBES);
}

/**
 * The thinking capability a chat template implies, or undefined when it has
 * no switch Mokun can set (no variable changes the prompt, or it does not
 * render). `templateKwargs` holds, per level id, exactly the variables the
 * probe rendered it with: what the wire sends is what was measured.
 */
export function probeTemplateReasoning(
  source: string,
  tokens: TemplateSpecialTokens = {}
): ReasoningCapability | undefined {
  const render = renderer(source, tokens);
  if (!render || render({}) === undefined) return undefined;
  const plan = switchPlan(source, render);
  if (!plan || plan.on.length === 0 || (!plan.off && plan.on.length < 2)) return undefined;
  const preserve = readsPreserveThinking(render, plan.on[0]!.kwargs);
  const templateKwargs: Record<string, TemplateKwargs> = {};
  const aliases: Record<string, string> = {};
  if (plan.off) templateKwargs.none = plan.off;
  for (const level of plan.on) {
    templateKwargs[level.id] = preserve
      ? { ...level.kwargs, preserve_thinking: true }
      : level.kwargs;
    for (const member of level.members) if (member !== level.id) aliases[member] = level.id;
  }
  const absent = render({});
  const defaultOption =
    plan.off && absent === plan.offPrompt
      ? "none"
      : plan.on.find((level) => level.prompt === absent)?.id;
  const canDisable = plan.off !== undefined;
  return {
    source: "template",
    canDisable,
    alwaysOn: !canDisable,
    supportsEffortLevels: plan.on.length > 1,
    allowedOptions: Object.keys(templateKwargs),
    ...(canDisable ? { disableEffort: "none" as const } : {}),
    ...(defaultOption ? { defaultOption } : {}),
    ...(Object.keys(aliases).length > 0 ? { aliases } : {}),
    templateKwargs
  };
}

/**
 * The template variables one request sends: its level by the requested
 * effort (or its alias), off when thinking is off, else the template's
 * default thinking level. Undefined when the capability holds no template plan.
 */
export function templateKwargsForRequest(
  capability: ReasoningCapability | undefined,
  enableThinking: boolean,
  effort: string | undefined
): TemplateKwargs | undefined {
  const plan = capability?.templateKwargs;
  if (!capability || !plan) return undefined;
  if ((!enableThinking || effort === "none") && plan.none) return plan.none;
  const requested = effort ? (capability.aliases?.[effort] ?? effort) : undefined;
  if (requested && requested !== "none" && plan[requested]) return plan[requested];
  const fallback =
    capability.defaultOption && capability.defaultOption !== "none"
      ? capability.defaultOption
      : capability.allowedOptions.find((id) => id !== "none");
  return fallback ? plan[fallback] : undefined;
}

function stringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

/**
 * The served template's capability from llama-server's native `/props`
 * (`?model=` selects one model of a router-mode server; a single-model server
 * ignores it). Keyed by the requested id, else the alias the server reports.
 */
export async function fetchTemplateReasoning(
  baseUrl: string,
  options: {
    fetchImpl: FetchLike;
    modelId?: string;
    timeoutMs?: number;
    headers?: Record<string, string>;
  }
): Promise<Map<string, ReasoningCapability>> {
  const result = new Map<string, ReasoningCapability>();
  const query = options.modelId ? `?model=${encodeURIComponent(options.modelId)}` : "";
  const probe = createProbe(options.fetchImpl, {
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.headers ? { headers: options.headers } : {})
  });
  const body = await probeJson(probe, `${providerServerRoot(baseUrl)}/props${query}`);
  if (!body || typeof body !== "object") return result;
  const props = body as Record<string, unknown>;
  const source = stringField(props, "chat_template");
  const modelId = options.modelId ?? stringField(props, "model_alias");
  if (!source || !modelId) return result;
  const bos = stringField(props, "bos_token");
  const eos = stringField(props, "eos_token");
  const capability = probeTemplateReasoning(source, {
    ...(bos ? { bos_token: bos } : {}),
    ...(eos ? { eos_token: eos } : {})
  });
  if (capability) result.set(modelId, capability);
  return result;
}
