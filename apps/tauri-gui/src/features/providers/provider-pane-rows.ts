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
import { slotDisplayName } from "./provider-settings-model.js";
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
        isLive: false
      }
    ];
  });
  return [...rows, ...added];
}

function kindWord(kind: ConnectedProviderKind, device: string): string {
  switch (kind) {
    case "apiKey":
      return uiText("providerPane.kind.apiKey");
    case "local":
      return uiText("providerPane.kind.local", { device });
    case "custom":
      return uiText("providerPane.kind.custom");
    case "plan":
      return uiText("providerPane.kind.plan");
  }
}

/**
 * The second line of a list row: kind and models, or the problem in words.
 * A credential problem outranks reachability, which outranks "Choose models".
 */
export function providerLine(
  row: ConnectedProviderRow,
  status: ProviderCatalogStatusRow | undefined,
  /** "this PC" / "this computer": where a local server runs. `now` and `locale` exist for tests. */
  context: { device: string; now?: number; locale?: string }
): ProviderLine {
  const { now = Date.now(), locale } = context;
  const count = row.enabledModelCount;
  const kind = kindWord(row.kind, context.device);
  if (row.credential === "rejected") {
    return {
      text:
        count > 0
          ? uiText("providerPane.line.keyRejected", { count })
          : uiText("providerPane.line.keyRejectedBare"),
      tone: "danger",
      dot: true
    };
  }
  if (row.credential === "expired") {
    return {
      text:
        count > 0
          ? uiText("providerPane.line.signInExpired", { count })
          : uiText("providerPane.line.signInExpiredBare"),
      tone: "danger",
      dot: true
    };
  }
  if (row.credential === "missing") {
    if (row.kind === "plan") {
      return { text: uiText("providerPane.line.notSignedIn"), tone: "warning", dot: true };
    }
    return {
      text:
        count > 0
          ? uiText("providerPane.line.needsKeyPaused", { count })
          : uiText("providerPane.line.needsKey"),
      tone: "warning",
      dot: true
    };
  }
  if (status?.state === "unreachable") {
    return { text: uiText("providerPane.line.unreachable", { kind }), tone: "danger", dot: true };
  }
  if (status?.state === "stale") {
    return { text: providerStatusLabel(status, now, locale), tone: "warning", dot: true };
  }
  if (count === 0) {
    return { text: uiText("providerPane.line.chooseModels"), tone: "accent", dot: true };
  }
  return { text: uiText("providerPane.line.models", { kind, count }), tone: "normal", dot: false };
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
  locale?: string
): ProviderLine {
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
    case "stale":
      return { text, tone: "warning", dot: true };
    case "unchecked":
      return { text, tone: "normal", dot: false };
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
