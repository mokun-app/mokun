/**
 * One connection's view of the state: the shared snapshot with its display
 * text in that connection's UI language (`contracts/ui-locale.json`).
 * Every other field is the shared value itself, so the patch differ sees
 * them unchanged; the base language returns the snapshot as it is.
 */

import { renderStepPhrase } from "../display-catalog/step-phrases.js";
import type { AgentsStatusWire } from "../agent/agent-runs/agents-wire.js";
import type { AgentState } from "../contracts/agent-state.js";
import { projectIpcResultForTier } from "./companion-projection.js";
import type { IpcClientAuthTier } from "./method-risk-map.js";
import { resolveGenerationResumePolicy } from "../agent/generation-resume-policy.js";
import {
  BASE_DISPLAY_LOCALE,
  isDisplayLocale,
  type DisplayLocale
} from "../utils/display-locale.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import type { UserInputStepPhrases } from "../contracts/user-input-request.js";
import type { PermissionPromptPhrases } from "../contracts/permission-presentation.js";
import {
  WIRE_LOCALIZERS,
  localizeLiveTurn,
  localizeWireMessages,
  type WireLocalizers
} from "../agent/presentation/localize-wire.js";
import { localizeThinkingVariants } from "../display-catalog/thinking-display.js";
import {
  permissionCardPhrases,
  renderPermissionCard
} from "../agent/presentation/permission-card.js";
import { permissionAskFlags } from "../agent/permission/permission-ask-flags.js";
import { LITTLE_MEMORY_PHRASE, knownFailurePhrase } from "../local-engine/engine-failure-text.js";
import { localizeDesignPackResult } from "../design/design-output-type-copy.js";
import type { StateSnapshot } from "./state-snapshot-types.js";
import { CATALOG_RESULT_METHODS, localizeCatalogResult } from "./localized-catalog-result.js";
import { withAgentsTray } from "../agent/agent-runs/tray-summary.js";
import { withAgentWireText } from "../agent/agent-runs/agent-wire-text.js";
import type { CompanionPathScope } from "./companion-path-scrub.js";
import { projectSnapshotForCompanion } from "./companion-snapshot.js";

/**
 * Phrases behind snapshot scalars, read from the store beside the snapshot —
 * runtime-only, so the base-language frame stays byte-identical.
 */
export interface SnapshotDisplayPhrases {
  generationNotice?: DisplayPhrase | undefined;
  resumeUnavailableReason?: DisplayPhrase | undefined;
  harnessInlineNotice?: DisplayPhrase | undefined;
  /** The shown question step's phrases (`PendingUserInputStep.phrases`). */
  pendingUserInput?: UserInputStepPhrases | undefined;
  /** The shown permission dialog's phrases. */
  pendingPermission?: PermissionPromptPhrases | undefined;
}

export function snapshotDisplayPhrases(state: AgentState): SnapshotDisplayPhrases {
  const resume = resolveGenerationResumePolicy(state).unavailablePhrase;
  const question = state.pendingUserInput;
  const questionPhrases = question?.steps[question.stepIndex]?.phrases;
  const permissionPhrases = state.pendingPermission && {
    ...state.pendingPermission.phrases,
    card: permissionCardPhrases(state.pendingPermission)
  };
  return {
    ...(questionPhrases ? { pendingUserInput: questionPhrases } : {}),
    ...(permissionPhrases ? { pendingPermission: permissionPhrases } : {}),
    ...(state.generationNoticePhrase ? { generationNotice: state.generationNoticePhrase } : {}),
    ...(resume ? { resumeUnavailableReason: resume } : {}),
    ...(state.harnessInlineNoticePhrase
      ? { harnessInlineNotice: state.harnessInlineNoticePhrase }
      : {})
  };
}

/** A snapshot scalar in `locale`, where it still holds its phrase's base rendering. */
function localizedScalar(
  value: string | undefined,
  phrase: DisplayPhrase | undefined,
  locale: DisplayLocale
): string | undefined {
  if (!phrase || renderStepPhrase(BASE_DISPLAY_LOCALE, phrase) !== value) return value;
  return renderStepPhrase(locale, phrase) ?? value;
}

type WireUserInput = NonNullable<StateSnapshot["pendingUserInput"]>;
type WirePermission = NonNullable<StateSnapshot["pendingPermission"]>;

/**
 * Per language, the localized dialog for each shared one — the same object
 * while the dialog stays, so the patch differ sees no change.
 */
function localizedOnce<T extends object>(
  caches: Map<DisplayLocale, WeakMap<T, T>>,
  locale: DisplayLocale,
  wire: T,
  localize: () => T
): T {
  let cache = caches.get(locale);
  if (!cache) caches.set(locale, (cache = new WeakMap()));
  let localized = cache.get(wire);
  if (!localized) cache.set(wire, (localized = localize()));
  return localized;
}

const userInputCache = new Map<DisplayLocale, WeakMap<WireUserInput, WireUserInput>>();
const permissionCache = new Map<DisplayLocale, WeakMap<WirePermission, WirePermission>>();

function localizedPermission(
  wire: StateSnapshot["pendingPermission"],
  phrases: PermissionPromptPhrases | undefined,
  locale: DisplayLocale
): StateSnapshot["pendingPermission"] {
  if (!wire || !phrases) return wire;
  return localizedOnce(permissionCache, locale, wire, () => ({
    ...wire,
    ...(phrases.card
      ? {
          presentation: {
            ...renderPermissionCard(phrases.card, locale),
            ...(wire.presentation.diff ? { diff: wire.presentation.diff } : {}),
            ...permissionAskFlags(wire)
          }
        }
      : {}),
    reason: localizedScalar(wire.reason, phrases.reason, locale) ?? wire.reason,
    ...(wire.safetyWarning !== undefined
      ? {
          safetyWarning:
            localizedScalar(wire.safetyWarning, phrases.safetyWarning, locale) ?? wire.safetyWarning
        }
      : {})
  }));
}

function localizedUserInput(
  wire: StateSnapshot["pendingUserInput"],
  phrases: UserInputStepPhrases | undefined,
  locale: DisplayLocale
): StateSnapshot["pendingUserInput"] {
  if (!wire || !phrases) return wire;
  const text = (value: string, phrase: DisplayPhrase | undefined) =>
    localizedScalar(value, phrase, locale) ?? value;
  return localizedOnce(userInputCache, locale, wire, () => ({
    ...wire,
    question: text(wire.question, phrases.question),
    ...(wire.reason !== undefined ? { reason: text(wire.reason, phrases.reason) } : {}),
    ...(wire.placeholder !== undefined
      ? { placeholder: text(wire.placeholder, phrases.placeholder) }
      : {}),
    options: wire.options.map((option) => {
      const optionPhrases = phrases.options?.[option.id];
      if (!optionPhrases) return option;
      return {
        ...option,
        label: text(option.label, optionPhrases.label),
        ...(option.description !== undefined
          ? { description: text(option.description, optionPhrases.description) }
          : {})
      };
    })
  }));
}

type WireLocalEngine = NonNullable<StateSnapshot["localEngine"]>;
const localEngineCache = new Map<DisplayLocale, WeakMap<WireLocalEngine, WireLocalEngine>>();

function localizedLocalEngine(
  wire: StateSnapshot["localEngine"],
  locale: DisplayLocale
): StateSnapshot["localEngine"] {
  const { failureText, loadingText } = wire ?? {};
  if (!wire || !(failureText || loadingText)) return wire;
  const said = (key: "failureText" | "loadingText", phrase: DisplayPhrase | undefined) => {
    const text = wire[key];
    return text ? { [key]: localizedScalar(text, phrase, locale) ?? text } : {};
  };
  return localizedOnce(localEngineCache, locale, wire, () => ({
    ...wire,
    ...said("failureText", knownFailurePhrase(wire.failure)),
    ...said("loadingText", LITTLE_MEMORY_PHRASE)
  }));
}

type WireCatalogRows = StateSnapshot["providerCatalogStatus"];
const catalogRowCache = new Map<DisplayLocale, WeakMap<WireCatalogRows, WireCatalogRows>>();

function localizedCatalogRows(wire: WireCatalogRows, locale: DisplayLocale): WireCatalogRows {
  if (!wire?.some((row) => row.errorPhrase)) return wire;
  return localizedOnce(catalogRowCache, locale, wire, () =>
    wire.map((row) =>
      row.lastError === null
        ? row
        : {
            ...row,
            lastError: localizedScalar(row.lastError, row.errorPhrase, locale) ?? row.lastError
          }
    )
  );
}

export function localizeStateSnapshot(
  snapshot: StateSnapshot,
  locale: string,
  localizers: WireLocalizers = WIRE_LOCALIZERS,
  phrases: SnapshotDisplayPhrases = {}
): StateSnapshot {
  if (locale === BASE_DISPLAY_LOCALE || !isDisplayLocale(locale)) return snapshot;
  return {
    ...snapshot,
    uiLocale: locale,
    agentsStatus: snapshot.agentsStatus
      ? withAgentsTray(snapshot.agentsStatus, locale)
      : snapshot.agentsStatus,
    generationNotice: localizedScalar(snapshot.generationNotice, phrases.generationNotice, locale),
    resumeUnavailableReason: localizedScalar(
      snapshot.resumeUnavailableReason,
      phrases.resumeUnavailableReason,
      locale
    ),
    harnessInlineNotice:
      localizedScalar(
        snapshot.harnessInlineNotice ?? undefined,
        phrases.harnessInlineNotice,
        locale
      ) ?? snapshot.harnessInlineNotice,
    pendingPermission: localizedPermission(
      snapshot.pendingPermission,
      phrases.pendingPermission,
      locale
    ),
    pendingUserInput: localizedUserInput(
      snapshot.pendingUserInput,
      phrases.pendingUserInput,
      locale
    ),
    localEngine: localizedLocalEngine(snapshot.localEngine, locale),
    providerCatalogStatus: localizedCatalogRows(snapshot.providerCatalogStatus, locale),
    messages: localizeWireMessages(snapshot.messages, locale, localizers),
    liveTurnPresentation: localizeLiveTurn(snapshot.liveTurnPresentation, locale, localizers)
  };
}

/** IPC actions whose results carry display text for the caller's language (`contracts/ui-locale.json`). */
export const LOCALIZED_ACTION_METHODS = [
  "fetchOlderMessages",
  "fetchMessageDetails",
  "fetchSubAgentChat",
  "fetchTurnDetails",
  "getThinkingVariants",
  "getDesignPack"
] as const;

/** A `{ text }` note of a result list in `locale`, where it still holds its phrase's base text. */
function localizedNote(note: unknown, phrase: unknown, locale: DisplayLocale): unknown {
  if (typeof note !== "object" || note === null || !("text" in note)) return note;
  const { text } = note;
  if (typeof text !== "string") return note;
  return { ...note, text: localizedScalar(text, phrase as DisplayPhrase, locale) ?? text };
}

/**
 * An action result's runtime-only `displayPhrases` (field → phrase): always
 * removed from the wire; outside the base language each named top-level field
 * shows its phrase's rendering where it still holds the base text. A field
 * that is a list of `{ text }` notes takes a list of phrases, one per note.
 */
function applyResultPhrases(result: unknown, locale: string): unknown {
  if (typeof result !== "object" || result === null || !("displayPhrases" in result)) {
    return result;
  }
  const { displayPhrases, ...rest } = result as Record<string, unknown>;
  if (locale === BASE_DISPLAY_LOCALE || !isDisplayLocale(locale)) return rest;
  if (typeof displayPhrases !== "object" || displayPhrases === null) return rest;
  for (const [field, phrase] of Object.entries(displayPhrases)) {
    const value = rest[field];
    if (Array.isArray(value) && Array.isArray(phrase)) {
      rest[field] = value.map((note: unknown, index) => localizedNote(note, phrase[index], locale));
    } else if (typeof value === "string") {
      rest[field] = localizedScalar(value, phrase as DisplayPhrase, locale) ?? value;
    }
  }
  return rest;
}

/** Agent methods whose sentences are rebuilt from their codes for the caller's language. */
const AGENT_TEXT_METHODS: ReadonlySet<string> = new Set([
  "listAgents",
  "listAgentRuns",
  "listAgentInbox",
  "checkAgent",
  "runAgent"
]);

/** An action result in the caller's UI language: its `messages` / `message` / `turn` localized, the rest as is. */
export function localizeActionResult(
  method: string,
  methodResult: unknown,
  locale: string,
  localizers: WireLocalizers = WIRE_LOCALIZERS
): unknown {
  const result = applyResultPhrases(methodResult, locale);
  if (locale === BASE_DISPLAY_LOCALE) return result;
  if ((CATALOG_RESULT_METHODS as readonly string[]).includes(method)) {
    return isDisplayLocale(locale) ? localizeCatalogResult(method, result, locale) : result;
  }
  if (
    method === "getAgentsStatus" &&
    isDisplayLocale(locale) &&
    result &&
    typeof result === "object"
  ) {
    return withAgentsTray(result as AgentsStatusWire, locale);
  }
  if (AGENT_TEXT_METHODS.has(method)) return withAgentWireText(method, result, locale);
  if (!(LOCALIZED_ACTION_METHODS as readonly string[]).includes(method)) return result;
  if (method === "getThinkingVariants") return localizeThinkingVariants(result, locale);
  if (method === "getDesignPack") return localizeDesignPackResult(result, locale);
  if (typeof result !== "object" || result === null) return result;
  const record = result as Record<string, unknown>;
  const localized: Record<string, unknown> = { ...record };
  if (Array.isArray(record.messages)) {
    localized.messages = localizeWireMessages(record.messages, locale, localizers);
  }
  if (record.liveTurnPresentation) {
    localized.liveTurnPresentation = localizeLiveTurn(
      record.liveTurnPresentation,
      locale,
      localizers
    );
  }
  if (record.message !== undefined) {
    localized.message = localizeWireMessages([record.message], locale, localizers)[0];
  }
  // A finished turn's full steps (expand) read like the turn on its message.
  const turn = record.turn;
  if (typeof turn === "object" && turn !== null && "turnPresentation" in turn) {
    localized.turn = localizeWireMessages([turn], locale, localizers)[0];
  }
  return localized;
}

/**
 * The snapshot one client reads. A companion server shows its phones the same
 * agents state the action routes answer (`projectIpcResultForTier`) and the
 * companion projection (`projectSnapshotForCompanion`), not the pushed
 * original: trigger paths, grant rules and Mac folders stay on the Mac.
 */
export function localizeStateSnapshotForTier(
  snapshot: StateSnapshot,
  locale: string,
  tier: IpcClientAuthTier,
  phrases?: ReturnType<typeof snapshotDisplayPhrases>,
  scope?: CompanionPathScope
): StateSnapshot {
  const localized = localizeStateSnapshot(snapshot, locale, undefined, phrases);
  if (tier === "local") return localized;
  const projected = projectSnapshotForCompanion(localized, scope);
  if (!projected.agentsStatus) return projected;
  return {
    ...projected,
    agentsStatus: projectIpcResultForTier(
      "getAgentsStatus",
      tier,
      projected.agentsStatus,
      locale
    ) as StateSnapshot["agentsStatus"]
  };
}
