/**
 * Which model a spawned sub-agent runs on. The sub-agent defaults to the
 * chat's own pick; the model may choose another catalog model, but only where
 * choosing cannot move the user's data to another company or swap the chat's
 * model out of a local server's memory — those the user must have asked for.
 */

import type { MainModelPick } from "../../models/role-provider-policy.js";
import type { ModelChoice } from "../../models/model-choices.js";
import type { ProviderGateway } from "../../provider/provider-types.js";
import { latinEquivalentLength } from "../../utils/text-segmentation.js";

/** A model the chat could pick, as the picker lists it; `paused` ones are not offered. */
export type SubAgentModelChoice = Omit<ModelChoice, "paused">;

export interface SubAgentModelPick extends MainModelPick {
  /** The provider's display name, so a report can say where the run served. */
  providerLabel?: string;
  /**
   * Whether it is the provider the chat runs on, decided at spawn time: the
   * Models list never marks the chat's own (it must not change mid-session),
   * so the report is where the main agent learns it.
   */
  onChatProvider?: boolean;
  /** The window the catalog knows for it (absent: the parent's budget applies). */
  contextTokens?: number;
}

/** What a spawn needs from the host to run on a model other than the chat's. */
export interface SubAgentModelServing {
  /** Read once per conversation: the spawn description lists exactly these. */
  catalog: readonly SubAgentModelChoice[];
  /** The chat's live pick (it can change mid-session). */
  mainPick: () => MainModelPick;
  gatewayForProvider: (provider: string) => ProviderGateway;
  /** Prompt budget for a pick's served window; undefined = the parent's budget applies. */
  maxPromptTokensFor: (pick: MainModelPick) => number | undefined;
}

export type SubAgentModelResolution = { pick: SubAgentModelPick } | { error: string };

/** Shortest identifier that can count as the user naming a model. */
const MIN_NAMED_CHARS = 3; // @provenance design

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The ways the user may refer to a model: its id, the id's last path segment, its display name. */
function namingsOf(choice: SubAgentModelChoice): string[] {
  const tail = choice.model.split("/").pop() ?? "";
  return [choice.model, tail, choice.displayName ?? ""];
}

/** A whole-token occurrence: a name inside a longer word does not count. */
function occursAsToken(name: string, text: string): boolean {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`, "iu").test(text);
}

function mentioned(names: readonly string[], userTexts: readonly string[]): boolean {
  const usable = names.filter((name) => latinEquivalentLength(name) >= MIN_NAMED_CHARS);
  return userTexts.some((text) => usable.some((name) => occursAsToken(name, text)));
}

/**
 * The user named this listing: its model, and — when the id is listed under
 * several providers — also its provider, or the name would not say which one.
 */
function userNamed(
  choice: SubAgentModelChoice,
  catalog: readonly SubAgentModelChoice[],
  userTexts: readonly string[]
): boolean {
  if (!mentioned(namingsOf(choice), userTexts)) return false;
  const shared = catalog.filter((entry) => entry.model === choice.model).length > 1;
  return !shared || mentioned([choice.providerLabel, choice.provider], userTexts);
}

/** Provider id or display name, compared without case. */
function isProvider(choice: SubAgentModelChoice, name: string): boolean {
  const wanted = name.trim().toLowerCase();
  return choice.provider.toLowerCase() === wanted || choice.providerLabel.toLowerCase() === wanted;
}

/** Chat's provider, and a model that is hosted or already in memory: nothing leaves, nothing is evicted. */
function harmless(choice: SubAgentModelChoice, main: MainModelPick): boolean {
  return (
    choice.provider === main.provider && (choice.hosting === "hosted" || choice.loaded === true)
  );
}

function refusal(model: string): { error: string } {
  return {
    error:
      `[error] ${model} would run this sub-agent on another provider or load another local model, and the user did not ask for it. ` +
      "Omit `model` to use the chat's model, or ask the user."
  };
}

function definitionPick(
  definitionModel: { provider: string; id: string },
  catalog: readonly SubAgentModelChoice[]
): SubAgentModelResolution {
  const listed = catalog.filter((choice) => choice.provider === definitionModel.provider);
  if (listed.length === 0) {
    return {
      error: `[error] This agent file asks for provider ${definitionModel.provider}, which is not set up in this chat. Omit \`model\` or use another agent.`
    };
  }
  const exact = listed.find((choice) => choice.model === definitionModel.id);
  return {
    pick: {
      provider: definitionModel.provider,
      providerLabel: listed[0]!.providerLabel,
      model: definitionModel.id,
      ...(exact?.contextTokens !== undefined ? { contextTokens: exact.contextTokens } : {})
    }
  };
}

/** The single owner of the sub-agent model rule; pure. */
export function resolveSubAgentModelPick(input: {
  requested?: string | undefined;
  /** Which provider's listing of `requested` (id or display name). */
  requestedProvider?: string | undefined;
  definitionModel?: { provider: string; id: string } | undefined;
  main: MainModelPick;
  catalog: readonly SubAgentModelChoice[];
  /** What the user wrote in this conversation (never other sessions' or the harness's text). */
  userTexts: readonly string[];
}): SubAgentModelResolution {
  const { requested, requestedProvider, definitionModel, main, catalog, userTexts } = input;
  if (!requested)
    return definitionModel ? definitionPick(definitionModel, catalog) : { pick: main };
  const mainProviderAsked =
    !requestedProvider ||
    catalog.some(
      (entry) => entry.provider === main.provider && isProvider(entry, requestedProvider)
    );
  if (requested === main.model && mainProviderAsked) return { pick: main };
  const matches = catalog.filter((choice) => choice.model === requested);
  if (requestedProvider && matches.length > 0) {
    const listed = matches.find((candidate) => isProvider(candidate, requestedProvider));
    if (!listed) {
      const providers = matches.map((entry) => entry.providerLabel).join(", ");
      return {
        error: `[error] "${requested}" is not listed under ${requestedProvider}; it is listed under: ${providers}.`
      };
    }
    matches.splice(0, matches.length, listed);
  }
  const choice = matches.find((candidate) => candidate.provider === main.provider) ?? matches[0];
  if (!choice) {
    const ids = [...new Set(catalog.map((entry) => entry.model))].join(", ");
    return {
      error: `[error] Unknown model "${requested}". Available: ${ids || "none"}. Omit \`model\` to use the chat's model.`
    };
  }
  if (!harmless(choice, main) && !userNamed(choice, catalog, userTexts)) return refusal(requested);
  return {
    pick: {
      provider: choice.provider,
      providerLabel: choice.providerLabel,
      model: choice.model,
      ...(choice.contextTokens !== undefined ? { contextTokens: choice.contextTokens } : {})
    }
  };
}
