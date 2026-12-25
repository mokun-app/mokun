/**
 * One connection's view of the state: the shared snapshot with its display
 * text in that connection's UI language (`contracts/ui-locale.json`).
 * Every other field is the shared value itself, so the patch differ sees
 * them unchanged; the base language returns the snapshot as it is.
 */

import { renderStepPhrase } from "../agent/presentation/display-catalog/step-phrases.js";
import type { AgentsStatusWire } from "../agent/agent-runs/agents-wire.js";
import type { AgentState } from "../agent/store/agent-store-types.js";
import { projectIpcResultForTier } from "./companion-projection.js";
import type { IpcClientAuthTier } from "./method-risk-map.js";
import { resolveGenerationResumePolicy } from "../agent/generation-resume-policy.js";
import {
  BASE_DISPLAY_LOCALE,
  isDisplayLocale,
  type DisplayLocale
} from "../utils/display-locale.js";
import type {
  DisplayPhrase,
  PermissionPromptPhrases,
  UserInputStepPhrases
} from "../contracts/presentation-types.js";
import {
  WIRE_LOCALIZERS,
  localizeLiveTurn,
  localizeWireMessages,
  type WireLocalizers
} from "../agent/presentation/localize-wire.js";
import { localizeThinkingVariants } from "../agent/presentation/display-catalog/thinking-display.js";
import {
  permissionCardPhrases,
  renderPermissionCard
} from "../agent/presentation/permission-card.js";
import { LITTLE_MEMORY_PHRASE, knownFailurePhrase } from "../local-engine/engine-failure-text.js";
import { localizeDesignPackResult } from "../design/design-output-type-copy.js";
import type { StateSnapshot } from "./state-broadcaster.js";
import { CATALOG_RESULT_METHODS, localizeCatalogResult } from "./localized-catalog-result.js";
import { withAgentsTray } from "../agent/agent-runs/tray-summary.js";
import {
  companionPathLabel,
  companionPathScope,
  scrubCompanionValue,
  scrubCompanionValueOnce,
  type CompanionPathScope
} from "./companion-path-scrub.js";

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
    ...(phrases.card ? { presentation: renderPermissionCard(phrases.card, locale) } : {}),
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
    messages: localizeWireMessages(snapshot.messages, locale, localizers),
    liveTurnPresentation: localizeLiveTurn(snapshot.liveTurnPresentation, locale, localizers)
  };
}

/** IPC actions whose results carry display text for the caller's language (`contracts/ui-locale.json`). */
export const LOCALIZED_ACTION_METHODS = [
  "fetchOlderMessages",
  "fetchMessageDetails",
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
  if (!(LOCALIZED_ACTION_METHODS as readonly string[]).includes(method)) return result;
  if (method === "getThinkingVariants") return localizeThinkingVariants(result, locale);
  if (method === "getDesignPack") return localizeDesignPackResult(result, locale);
  if (typeof result !== "object" || result === null) return result;
  const record = result as Record<string, unknown>;
  const localized: Record<string, unknown> = { ...record };
  if (Array.isArray(record.messages)) {
    localized.messages = localizeWireMessages(record.messages, locale, localizers);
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

const companionDialogs = new WeakMap<object, { signature: string; result: object }>();

/** The companion form of one dialog object, the same object while the dialog stays (the patch differ compares identity). */
function projectedOnce<T extends object>(
  dialog: T,
  scope: CompanionPathScope,
  project: (dialog: T, scope: CompanionPathScope) => T
): T {
  const held = companionDialogs.get(dialog);
  if (held && held.signature === scope.signature) return held.result as T;
  const result = project(dialog, scope);
  companionDialogs.set(dialog, { signature: scope.signature, result });
  return result;
}

/** What the phone's approval chip reads: the ask's text without a Mac location, a remember target as a label. */
function companionPermission(
  ask: NonNullable<StateSnapshot["pendingPermission"]>,
  scope: CompanionPathScope
): NonNullable<StateSnapshot["pendingPermission"]> {
  const { rememberPathPrefix, ...rest } = ask;
  const scrubbed = scrubCompanionValue(rest, scope);
  if (rememberPathPrefix === undefined) return scrubbed;
  const label = companionPathLabel(rememberPathPrefix, scope);
  // The phone sends the folder back as the label it saw (`companion-remember.ts`).
  return {
    ...scrubbed,
    rememberPathPrefix: label,
    presentation: {
      ...scrubbed.presentation,
      alwaysOptions: scrubbed.presentation.alwaysOptions.map((option) =>
        option.kind === "path" ? { ...option, value: label } : option
      )
    }
  };
}

/** A question without its folder tree or file pickers: the phone cannot pick a Mac path. */
function companionUserInput(
  ask: NonNullable<StateSnapshot["pendingUserInput"]>,
  scope: CompanionPathScope
): NonNullable<StateSnapshot["pendingUserInput"]> {
  const { tree: _tree, allowFiles: _files, allowDirectories: _directories, ...rest } = ask;
  return scrubCompanionValue(rest, scope);
}

/** Snapshot fields the companion projection shapes by hand; the rest only pass the scrubber. */
const COMPANION_SHAPED_FIELDS: ReadonlySet<string> = new Set([
  "workspaceRoot",
  "workingFolder",
  "workspaceSummary",
  "gitStrip",
  "pendingPermission",
  "pendingUserInput",
  "agentsStatus"
]);

/**
 * The snapshot a companion client reads: the state of the focused chat with no
 * Mac location in it. Fields that ARE a location are named by their folder;
 * the ask dialogs keep what a chip needs (command, segments, prefixes, safety,
 * purpose) with a label as the remember target; every other field passes the
 * structural scrubber (known roots only), once per object so unchanged fields
 * stay identical for the patch differ.
 */
export function projectSnapshotForCompanion(
  snapshot: StateSnapshot,
  scope: CompanionPathScope = companionPathScope([])
): StateSnapshot {
  const out: StateSnapshot = { ...snapshot };
  for (const [key, value] of Object.entries(snapshot)) {
    if (COMPANION_SHAPED_FIELDS.has(key) || typeof value !== "object" || value === null) continue;
    const scrubbed: unknown = Array.isArray(value)
      ? scrubArrayOnce(value, scope)
      : scrubCompanionValueOnce<unknown>(value, scope);
    Object.assign(out, { [key]: scrubbed });
  }
  const { gitStrip, pendingPermission, pendingUserInput } = snapshot;
  return {
    ...out,
    workspaceRoot: companionPathLabel(snapshot.workspaceRoot, scope),
    workingFolder:
      snapshot.workingFolder === null ? null : companionPathLabel(snapshot.workingFolder, scope),
    workspaceSummary: scrubCompanionValue(snapshot.workspaceSummary, scope),
    gitStrip: gitStrip ? { ...gitStrip, root: gitStrip.repoName } : gitStrip,
    pendingPermission:
      pendingPermission && projectedOnce(pendingPermission, scope, companionPermission),
    pendingUserInput: pendingUserInput && projectedOnce(pendingUserInput, scope, companionUserInput)
  };
}

/** A list field (the transcript) row by row, so one new message scrubs one row. */
function scrubArrayOnce(list: readonly unknown[], scope: CompanionPathScope): readonly unknown[] {
  let changed = false;
  const mapped = list.map((item) => {
    const next = scrubCompanionValueOnce(item, scope);
    if (next !== item) changed = true;
    return next;
  });
  return changed ? mapped : list;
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
