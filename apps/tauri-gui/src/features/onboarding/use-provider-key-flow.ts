/**
 * State and steps of the add-key dialog: store the key, fetch the models it
 * unlocks, check some, save them. The same flow adds an OpenAI-compatible
 * server — there the address (and an optional name) is saved as a
 * `customProviders[]` slot first, and the key is optional. Cancel takes back
 * what this flow stored for a provider that had nothing before.
 */

import { useState } from "react";
import { secretFieldForProvider } from "../../domain/provider-credentials.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { parseServerUrl } from "../providers/custom-server.js";
import type { ProviderEntry } from "../providers/provider-catalog.js";
import {
  enableCheckedModels,
  fetchProviderModels,
  forgetProviderKey,
  removeServerSlot,
  saveServerSlot,
  storeProviderKey
} from "../providers/provider-key-setup.js";
import { enabledModelsFrom, newSlotId } from "../providers/provider-settings-model.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import { uiText } from "../../i18n/ui-text.js";

/** A catalog provider that takes a key, or a new OpenAI-compatible server. */
export type KeyFlowTarget =
  | { kind: "provider"; entry: ProviderEntry; keySaved: boolean }
  /** `entry` is the runtime's `custom` row, which declares the server form. */
  | { kind: "server"; entry?: ProviderEntry | undefined };

export function useProviderKeyFlow(
  target: KeyFlowTarget,
  deps: OnboardingDeps,
  onClose: () => void,
  onSaved: (provider: string, model: string) => void
) {
  const server = target.kind === "server";
  const keySaved = target.kind === "provider" && target.keySaved;
  const [key, setKey] = useState("");
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [storedNew, setStoredNew] = useState(false);
  /** The slot this dialog created for the server. */
  const [slotId, setSlotId] = useState<string | null>(null);
  const [busy, setBusy] = useState<"fetch" | "save" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [models, setModels] = useState<string[] | null>(null);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());

  const address = server ? parseServerUrl(url) : null;
  const providerId = server ? (slotId ? `custom:${slotId}` : null) : target.entry.id;
  const canFetch = server ? address !== null : key.trim().length > 0 || keySaved || storedNew;

  /** The provider to fetch for; a server's slot is saved (or updated) first. */
  const prepare = async (): Promise<Pick<ProviderEntry, "id" | "defaultBaseUrl" | "isLocal">> => {
    if (target.kind === "provider") return target.entry;
    const id = slotId ?? newSlotId();
    const saved = await saveServerSlot(deps.setup, { id, name, baseUrl: address ?? "" });
    setSlotId(id);
    return { id: saved, defaultBaseUrl: "", isLocal: true };
  };

  const fetchModels = async (): Promise<void> => {
    setBusy("fetch");
    setError(null);
    try {
      const provider = await prepare();
      if (key.trim()) {
        await storeProviderKey(deps.setup, provider, key);
        // The OS store holds it now; the field does not keep a copy.
        setKey("");
        setStoredNew(true);
      }
      const result = await fetchProviderModels(deps.setup, provider.id);
      if (result.models.length === 0) {
        setModels(null);
        setError(result.error ?? uiText("onboarding.model.modal.noModels"));
        return;
      }
      const enabled = new Set(
        enabledModelsFrom(await deps.settings.load())
          .filter((item) => item.provider === provider.id)
          .map((item) => item.model)
      );
      const already = result.models.filter((model) => enabled.has(model));
      setModels(result.models);
      setChecked(new Set(already.length > 0 ? already : result.models.slice(0, 1)));
    } catch (err) {
      setError(unknownErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const save = async (): Promise<void> => {
    if (!models || !providerId) return;
    const first = models.find((model) => checked.has(model)) ?? null;
    setBusy("save");
    try {
      await enableCheckedModels(deps.setup, providerId, models, checked, first);
      if (first) onSaved(providerId, first);
      onClose();
    } catch (err) {
      setError(unknownErrorMessage(err));
      setBusy(null);
    }
  };

  /** Takes back what this dialog stored, or null when it stored nothing. */
  const undoStored = (): Promise<void> | null => {
    if (target.kind === "server") {
      return slotId ? removeServerSlot(deps.setup, `custom:${slotId}`, storedNew) : null;
    }
    const field = secretFieldForProvider(target.entry.id);
    // A key for a provider that had none is taken back; a key that was there stays.
    if (!storedNew || keySaved || !field || !deps.setup.credentials) return null;
    return forgetProviderKey(deps.setup, field);
  };

  const cancel = async (): Promise<void> => {
    const undo = undoStored();
    if (undo) {
      setBusy("cancel");
      await undo.catch(() => undefined);
    }
    onClose();
  };

  const edited = (): void => setModels(null);
  return {
    key,
    url,
    name,
    address,
    keyStored: keySaved || storedNew,
    setKey: (value: string) => {
      setKey(value);
      edited();
    },
    setUrl: (value: string) => {
      setUrl(value);
      edited();
    },
    setName: (value: string) => {
      setName(value);
      edited();
    },
    busy,
    error,
    models,
    checked,
    setChecked,
    canFetch,
    fetchModels,
    save,
    cancel
  };
}
