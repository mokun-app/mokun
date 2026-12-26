/**
 * Boot sweep `provider-flat-fields-v1`: the flat `customProviderBaseUrl` /
 * `customProviderApiKey` of `provider-settings.json` become the default custom
 * slot of `customProviders` (created, or completed where the slot is empty),
 * values moved as stored. The clients write the nested shape; the flat fields
 * stay in the file and the runtime mirrors the slot back on every merge.
 * Everything else in the file is kept as it is; the old file is the pre-image.
 *
 * REMOVABLE-COMPAT provider-flat-fields-v1: readers of the flat fields for
 * clients that still write them (delete with this sweep's successor, together):
 * `migrateProviderCatalog` (fills empty slot parts from the flat fields, mirrors
 * the slot back), the flat fallback of `resolveCustomSlot`, the flat fallback in
 * `createGateway` (`provider-factory.ts`), and the flat keys in
 * `GLOBAL_PROVIDER_SETTING_KEYS`, `settings-reset.ts` and `settings-equivalence.ts`.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { getGlobalProviderSettingsPath } from "./global-provider-settings.js";
import { parseCustomSlotId } from "../models/custom-provider-id.js";
import { isRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { writeFileAtomic } from "../utils/atomic-write.js";

import {
  backupFileOnce,
  readMigrationJournal,
  runJournaled,
  type StartupMigrationOptions
} from "./migrations-journal.js";

export const PROVIDER_FLAT_FIELDS_MIGRATION_ID = "provider-flat-fields-v1";

const DEFAULT_SLOT_ID = parseCustomSlotId("custom");

/**
 * The stored slice with its default custom slot created or completed from the
 * flat fields (values moved as stored: only empty parts are filled), or null
 * when the slots already carry them. Other slots and keys stay as they are.
 */
function withDefaultSlotFromFlatFields(
  stored: Record<string, unknown>
): Record<string, unknown> | null {
  const flat = (key: string): string => (typeof stored[key] === "string" ? stored[key] : "");
  const flatUrl = flat("customProviderBaseUrl");
  const flatKey = flat("customProviderApiKey");
  const slots: unknown[] = Array.isArray(stored.customProviders)
    ? stored.customProviders.map((slot: unknown) => slot)
    : [];
  const index = slots.findIndex(
    (slot) =>
      isRecord(slot) &&
      (slot.id == null ||
        (typeof slot.id === "string" && (slot.id.trim() || DEFAULT_SLOT_ID) === DEFAULT_SLOT_ID))
  );
  const found = index >= 0 ? slots[index] : undefined;
  const current = isRecord(found) ? found : undefined;
  const empty = (value: unknown): boolean => typeof value !== "string" || value.trim() === "";
  const baseUrl = empty(current?.baseUrl) && !empty(flatUrl) ? flatUrl : undefined;
  const apiKey = empty(current?.apiKey) && !empty(flatKey) ? flatKey : undefined;
  if (baseUrl === undefined && apiKey === undefined) return null;
  const filled = {
    ...(baseUrl !== undefined ? { baseUrl } : {}),
    ...(apiKey !== undefined ? { apiKey } : {})
  };
  if (current) slots[index] = { ...current, ...filled };
  else slots.unshift({ id: DEFAULT_SLOT_ID, name: "Custom", baseUrl: "", ...filled });
  return { ...stored, customProviders: slots };
}

function readStoredSettings(file: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch (error) {
    noteSuppressedError("migrations-provider-fields.readStoredProviderSettings", error, "probe");
    return null;
  }
}

/** Create or complete the default slot once; an unreadable file is skipped and listed in the journal. */
export function runProviderFlatFieldsSweep(opts: StartupMigrationOptions): void {
  if (readMigrationJournal(opts.configDir).completed.includes(PROVIDER_FLAT_FIELDS_MIGRATION_ID)) {
    return;
  }
  try {
    const file = getGlobalProviderSettingsPath(opts.configDir);
    const stored = existsSync(file) ? readStoredSettings(file) : {};
    const converted = stored ? withDefaultSlotFromFlatFields(stored) : null;
    runJournaled(
      opts,
      PROVIDER_FLAT_FIELDS_MIGRATION_ID,
      converted ? [path.basename(file)] : [],
      () => {
        if (!stored) return [path.basename(file)];
        if (!converted) return;
        backupFileOnce(
          opts.configDir,
          PROVIDER_FLAT_FIELDS_MIGRATION_ID,
          path.basename(file),
          file
        );
        writeFileAtomic(file, JSON.stringify(converted, null, 2));
      }
    );
  } catch (error) {
    console.error(
      `[migrations] ${PROVIDER_FLAT_FIELDS_MIGRATION_ID} incomplete (retried next boot):`,
      error
    );
  }
}
