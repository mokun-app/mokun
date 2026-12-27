/**
 * What the Providers list and the provider header say: per connected row (the
 * runtime's `connectedProviders`) the state in words.
 * Pure; the pane draws what this returns.
 */

import type {
  ConnectedProviderKind,
  ConnectedProviderRow
} from "../../domain/connected-providers.js";
import type { ProviderCatalogStatusRow } from "../../domain/provider-catalog-status.js";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import { uiText } from "../../i18n/ui-text.js";
import { LOCAL_ENGINE_NAME, LOCAL_ENGINE_PROVIDER } from "../local-models/local-model-actions.js";
import { readSettingString, slotDisplayName } from "./provider-settings-model.js";
import type { SettingsRecord } from "./provider-settings-model.js";
import type { ProviderEntry } from "./provider-catalog.js";
import { providerStatusLabel } from "./provider-status-presentation.js";

export type LineTone = "normal" | "warning" | "danger" | "accent";

export interface ProviderLine {
  text: string;
  tone: LineTone;
  /** A small dot before a problem state: colour never stands alone. */
  dot: boolean;
}

const isCustomId = (id: string): boolean => id === "custom" || id.startsWith("custom:");

function kindOf(entry: ProviderEntry): ConnectedProviderKind {
  if (isCustomId(entry.id)) return "custom";
  if (entry.signIn) return "plan";
  return entry.isLocal ? "local" : "apiKey";
}

function labelOf(entry: ProviderEntry, settings: SettingsRecord | null): string {
  return isCustomId(entry.id) ? slotDisplayName(settings, entry.id, entry.name) : entry.name;
}

/** Rows the user just added (a key is still to come) that the runtime does not list yet. */
export function withPendingProviders(
  rows: ReadonlyArray<ConnectedProviderRow>,
  pendingIds: ReadonlyArray<string>,
  providers: ReadonlyArray<ProviderEntry>,
  settings: SettingsRecord | null
): ConnectedProviderRow[] {
  const listed = new Set(rows.map((row) => row.provider));
  const added = pendingIds.flatMap((id) => {
    const entry = providers.find((candidate) => candidate.id === id);
    if (!entry || listed.has(id)) return [];
    const kind = kindOf(entry);
    return [
      {
        provider: id,
        label: labelOf(entry, settings),
        kind,
        enabledModelCount: 0,
        credential:
          kind === "apiKey" || kind === "plan" ? ("missing" as const) : ("notRequired" as const),
        isLive: false,
        selfHosted: kind === "local"
      }
    ];
  });
  return [...rows, ...added];
}

/** Mokun's own engine leads the list wherever this build has it, also before its first model. */
export function withLocalEngine(
  rows: ReadonlyArray<ConnectedProviderRow>,
  present: boolean
): ConnectedProviderRow[] {
  if (!present) return [...rows];
  const listed = rows.find((row) => row.provider === LOCAL_ENGINE_PROVIDER);
  const engine: ConnectedProviderRow = listed ?? {
    provider: LOCAL_ENGINE_PROVIDER,
    label: LOCAL_ENGINE_NAME,
    kind: "local",
    enabledModelCount: 0,
    credential: "notRequired",
    isLive: false,
    selfHosted: true
  };
  return [engine, ...rows.filter((row) => row !== listed)];
}

/** Nothing chats could run on: no provider, or only the engine without a model. */
export function nothingSetUp(rows: ReadonlyArray<ConnectedProviderRow>): boolean {
  return rows.every((row) => row.provider === LOCAL_ENGINE_PROVIDER && row.enabledModelCount === 0);
}

/** What the list row says in place of the model count; `offline` also dims the row. */
export interface ProviderListStatus {
  line: ProviderLine | null;
  offline: boolean;
}

const NO_STATUS: ProviderListStatus = { line: null, offline: false };

type ProblemKey =
  | "providerPane.line.keyRejected"
  | "providerPane.line.signInExpired"
  | "providerPane.line.needsKey"
  | "providerPane.line.notSignedIn"
  | "providerPane.status.notSetUp"
  | "providerPane.line.offline";

function problem(key: ProblemKey, tone: LineTone): ProviderListStatus {
  return { line: { text: uiText(key), tone, dot: true }, offline: false };
}

/**
 * The status word that replaces a list row's model count, or none. A credential
 * problem outranks Offline, which outranks "Choose models"; a stale or unchecked
 * catalog says nothing.
 */
export function providerListStatus(
  row: ConnectedProviderRow,
  status: ProviderCatalogStatusRow | undefined,
  /** A custom endpoint without an address (`needsAddress`): nothing to reach yet. */
  unaddressed = false
): ProviderListStatus {
  if (unaddressed) return problem("providerPane.status.notSetUp", "warning");
  if (row.credential === "rejected") return problem("providerPane.line.keyRejected", "danger");
  if (row.credential === "expired") return problem("providerPane.line.signInExpired", "danger");
  if (row.credential === "missing") {
    return row.kind === "plan"
      ? problem("providerPane.line.notSignedIn", "warning")
      : problem("providerPane.line.needsKey", "warning");
  }
  if (status?.state === "unreachable") {
    return { ...problem("providerPane.line.offline", "danger"), offline: true };
  }
  // Mokun's own engine is listed before anyone chose it: its plain count, no call to act.
  if (row.enabledModelCount === 0 && row.provider !== LOCAL_ENGINE_PROVIDER) {
    return {
      line: { text: uiText("providerPane.line.chooseModels"), tone: "accent", dot: false },
      offline: false
    };
  }
  return NO_STATUS;
}

/** A custom endpoint nobody gave an address yet: it is not asked for anything. */
export function needsAddress(providerId: string, settings: SettingsRecord | null): boolean {
  if (!isCustomId(providerId) || !settings) return false;
  return readSettingString(settings, `slot:${providerId}:baseUrl`).trim() === "";
}

/** Where the OS keeps the keys, in words ("Windows Credential Manager"). */
export function credentialStoreName(platform: DesktopPlatform): string {
  switch (platform) {
    case "windows":
      return uiText("providerPane.store.windows");
    case "macos":
      return uiText("providerPane.store.mac");
    default:
      return uiText("providerPane.store.system");
  }
}

/** The status in the header beside "Check again". */
export function providerHeaderStatus(
  row: ConnectedProviderRow,
  status: ProviderCatalogStatusRow | undefined,
  now: number = Date.now(),
  locale?: string,
  unaddressed = false
): ProviderLine {
  if (unaddressed) {
    return { text: uiText("providerPane.status.notSetUp"), tone: "warning", dot: true };
  }
  if (row.credential === "rejected") {
    return { text: uiText("providerPane.status.keyRejected"), tone: "danger", dot: true };
  }
  if (row.credential === "expired") {
    return { text: uiText("providerPane.status.signInExpired"), tone: "danger", dot: true };
  }
  if (row.credential === "missing") {
    return { text: uiText("providerPane.status.notSetUp"), tone: "warning", dot: true };
  }
  if (!status) return { text: uiText("providers.status.unchecked"), tone: "normal", dot: false };
  const text = providerStatusLabel(status, now, locale);
  switch (status.state) {
    case "unreachable":
      return { text, tone: "danger", dot: true };
    case "unchecked":
      return { text, tone: "normal", dot: false };
    case "notSetUp":
      return { text, tone: "warning", dot: true };
    case "stale":
    case "ok":
      return {
        text:
          status.modelCount === 0
            ? text
            : uiText(
                row.kind === "apiKey"
                  ? "providerPane.status.keyWorksModels"
                  : "providerPane.status.reachableModels",
                { count: status.modelCount }
              ),
        tone: "normal",
        dot: false
      };
  }
}

/** The list row to select once `removedId` is gone: its neighbour in the list, else All models. */
export function selectionAfterRemoval(
  rows: ReadonlyArray<{ provider: string }>,
  removedId: string
): string | null {
  const at = rows.findIndex((row) => row.provider === removedId);
  const rest = rows.filter((row) => row.provider !== removedId);
  return rest[Math.min(Math.max(at, 0), rest.length - 1)]?.provider ?? null;
}

/** The catalog split the way the setup lists offer it: key providers, and the plan sign-in. */
export function splitSetupProviders(providers: ReadonlyArray<ProviderEntry>): {
  keyProviders: ProviderEntry[];
  plan: ProviderEntry | null;
} {
  return {
    keyProviders: providers.filter(
      (entry) => !entry.isLocal && !entry.signIn && !isCustomId(entry.id)
    ),
    plan: providers.find((entry) => entry.signIn !== undefined) ?? null
  };
}
