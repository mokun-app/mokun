import { afterEach, describe, expect, it } from "vitest";

import { renderProviderRequest } from "../provider/openai-request-build.js";
import { fetchReasoningCapabilities } from "./lmstudio-reasoning-capabilities.js";
import { resetServingModelDescriptors } from "./serving-model-registry.js";
import { probeTemplateReasoning, templateKwargsForRequest } from "./template-reasoning-probe.js";
import { resolveThinkingVariants } from "./thinking-variants.js";

afterEach(() => resetServingModelDescriptors());

/** An invented chat markup: every turn as `<|role|>text<|end|>`, history reasoning in `<muse>`. */
const TURNS = `{%- for m in messages -%}
<|{{ m.role }}|>{% if m.reasoning_content and preserve_thinking %}<muse>{{ m.reasoning_content }}</muse>{% endif %}{{ m.content }}<|end|>
{%- endfor -%}`;

/** Thinks unless `enable_thinking` is false: one switch, no depth. */
const ON_OFF_TEMPLATE = `${TURNS}
{%- if add_generation_prompt -%}<|assistant|>{% if enable_thinking is defined and enable_thinking is false %}<muse></muse>{% else %}<muse>{% endif %}{%- endif -%}`;

/** Three depths by `reasoning_effort`, any other value rejected; thinks deep by default. */
const GRADED_TEMPLATE = `{%- if reasoning_effort is defined and reasoning_effort not in ["none", "minimal", "low", "high"] -%}
{{ raise_exception("unsupported reasoning_effort: " + reasoning_effort) }}
{%- endif -%}
${TURNS}
{%- if add_generation_prompt -%}<|assistant|>
{%- if reasoning_effort is defined and reasoning_effort == "none" -%}<muse></muse>
{%- elif reasoning_effort is defined and reasoning_effort in ["minimal", "low"] -%}<depth:short><muse>
{%- else -%}<depth:long><muse>
{%- endif -%}
{%- endif -%}`;

/** Off unless `reasoning_effort` is `high`; every other value rejected. */
const EFFORT_SWITCH_TEMPLATE = `{%- if reasoning_effort is defined and reasoning_effort not in ["none", "high"] -%}
{{ raise_exception("unsupported reasoning_effort") }}
{%- endif -%}
${TURNS}
{%- if add_generation_prompt -%}<|assistant|>{% if reasoning_effort is defined and reasoning_effort == "high" %}<muse>{% else %}<muse></muse>{% endif %}{%- endif -%}`;

/** Thinks only when `thinking` is true. */
const DEFAULT_OFF_TEMPLATE = `${TURNS}
{%- if add_generation_prompt -%}<|assistant|>{% if thinking is defined and thinking %}<muse>{% endif %}{%- endif -%}`;

const NO_SWITCH_TEMPLATE = `${TURNS}{%- if add_generation_prompt -%}<|assistant|>{%- endif -%}`;

describe("probeTemplateReasoning", () => {
  it("finds an on/off switch and keeps earlier reasoning in history while thinking", () => {
    expect(probeTemplateReasoning(ON_OFF_TEMPLATE)).toEqual({
      source: "template",
      canDisable: true,
      alwaysOn: false,
      supportsEffortLevels: false,
      allowedOptions: ["none", "on"],
      disableEffort: "none",
      defaultOption: "on",
      templateKwargs: {
        none: { enable_thinking: false },
        on: { enable_thinking: true, preserve_thinking: true }
      }
    });
  });

  it("offers each depth the template renders differently and none it rejects", () => {
    const capability = probeTemplateReasoning(GRADED_TEMPLATE);
    expect(capability).toMatchObject({
      source: "template",
      canDisable: true,
      supportsEffortLevels: true,
      allowedOptions: ["none", "low", "high"],
      defaultOption: "high",
      // `minimal` renders as `low`; medium / xhigh / max raise and are not offered.
      aliases: { minimal: "low" },
      templateKwargs: {
        none: { reasoning_effort: "none" },
        low: { reasoning_effort: "low", preserve_thinking: true },
        high: { reasoning_effort: "high", preserve_thinking: true }
      }
    });
  });

  it("sends the effort that turns thinking on when the template is off without one", () => {
    expect(probeTemplateReasoning(EFFORT_SWITCH_TEMPLATE)).toMatchObject({
      allowedOptions: ["none", "on"],
      defaultOption: "none",
      templateKwargs: {
        none: { reasoning_effort: "none" },
        on: { reasoning_effort: "high", preserve_thinking: true }
      }
    });
  });

  it("reads a default-off boolean switch as off by default", () => {
    expect(probeTemplateReasoning(DEFAULT_OFF_TEMPLATE)).toMatchObject({
      allowedOptions: ["none", "on"],
      defaultOption: "none",
      templateKwargs: { none: { thinking: false }, on: { thinking: true, preserve_thinking: true } }
    });
  });

  it("reports nothing for a template without a switch or one that does not parse", () => {
    expect(probeTemplateReasoning(NO_SWITCH_TEMPLATE)).toBeUndefined();
    expect(probeTemplateReasoning("{% if %}")).toBeUndefined();
  });

  it("puts the special tokens the server reports into the render", () => {
    const template = `{{ bos_token }}${ON_OFF_TEMPLATE}`;
    expect(probeTemplateReasoning(template, { bos_token: "<s>" })?.allowedOptions).toEqual([
      "none",
      "on"
    ]);
  });
});

describe("templateKwargsForRequest", () => {
  const graded = probeTemplateReasoning(GRADED_TEMPLATE);

  it("maps a request onto exactly one measured level", () => {
    expect(templateKwargsForRequest(graded, false, undefined)).toEqual({
      reasoning_effort: "none"
    });
    expect(templateKwargsForRequest(graded, true, "low")).toMatchObject({
      reasoning_effort: "low"
    });
    expect(templateKwargsForRequest(graded, true, "minimal")).toMatchObject({
      reasoning_effort: "low"
    });
    // A depth the template rejects falls back to its default instead of a raise.
    expect(templateKwargsForRequest(graded, true, "medium")).toMatchObject({
      reasoning_effort: "high"
    });
    expect(templateKwargsForRequest(graded, true, undefined)).toMatchObject({
      reasoning_effort: "high"
    });
  });

  it("is undefined without a template plan", () => {
    expect(templateKwargsForRequest(undefined, true, "high")).toBeUndefined();
  });
});

describe("template capability end to end", () => {
  const baseUrl = "http://127.0.0.1:8080/v1";
  const model = "Sample-Reasoner-9B-Q4_K_M";

  /** A llama-server that declares no levels and serves its template on `/props`. */
  function llamaServer(template: string) {
    return async (url: string) => {
      if (url.endsWith(`/props?model=${model}`)) {
        return new Response(JSON.stringify({ chat_template: template, model_alias: model }));
      }
      if (url.endsWith("/v1/models")) {
        return new Response(JSON.stringify({ data: [{ id: model, object: "model" }] }));
      }
      return new Response("not found", { status: 404 });
    };
  }

  function wireOf(request: { enable_thinking: boolean; reasoning_effort?: "low" | "high" }) {
    const body = renderProviderRequest(
      { model, messages: [{ role: "user", content: "plan the garden beds" }], ...request },
      true,
      { provider: "custom", baseUrl }
    ).body as Record<string, unknown>;
    return { kwargs: body.chat_template_kwargs, effort: body.reasoning_effort };
  }

  it("feeds the picker and the wire from the served template", async () => {
    const found = await fetchReasoningCapabilities(baseUrl, {
      fetchImpl: llamaServer(GRADED_TEMPLATE),
      modelId: model
    });
    const capability = found.get(model);
    expect(capability?.source).toBe("template");

    const variants = resolveThinkingVariants({ modelId: model, discovered: capability! });
    expect(variants.levels.map((level) => level.id)).toEqual(["none", "low", "high"]);
    expect(variants.defaultId).toBe("high");

    // The template's own variables, in kwargs; no top-level effort it might reject.
    expect(wireOf({ enable_thinking: false })).toEqual({
      kwargs: { reasoning_effort: "none" },
      effort: undefined
    });
    expect(wireOf({ enable_thinking: true, reasoning_effort: "low" })).toEqual({
      kwargs: { reasoning_effort: "low", preserve_thinking: true },
      effort: undefined
    });
  });

  it("switches an on/off template through its own boolean", async () => {
    await fetchReasoningCapabilities(baseUrl, {
      fetchImpl: llamaServer(ON_OFF_TEMPLATE),
      modelId: model
    });
    expect(wireOf({ enable_thinking: false }).kwargs).toEqual({ enable_thinking: false });
    expect(wireOf({ enable_thinking: true, reasoning_effort: "high" }).kwargs).toEqual({
      enable_thinking: true,
      preserve_thinking: true
    });
  });

  it("never probes a hosted endpoint's template", async () => {
    const asked: string[] = [];
    await fetchReasoningCapabilities("https://api.provider.example/v1", {
      fetchImpl: async (url: string) => {
        asked.push(url);
        return new Response("{}");
      },
      modelId: model
    });
    expect(asked.some((url) => url.includes("/props"))).toBe(false);
  });
});
