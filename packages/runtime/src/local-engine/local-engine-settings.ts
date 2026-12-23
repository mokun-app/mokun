/** What the user chose for Mokun's own engine (`AppSettings.localEngine`); everything absent is automatic. */

import { asRecord } from "../utils/unknown-record.js";

export interface LocalModelChoices {
  /** Conversation length in tokens. */
  contextTokens?: number;
  /** Whether the word table is read from the disk instead of being kept in memory. */
  tableOnDisk?: boolean;
  /** Unused this long, the model leaves the memory; 0 = it stays. */
  idleMinutes?: number;
  /** Goes out with every request instead of the maker's own values. */
  temperature?: number;
  /** Layers on the graphics chip; the others stay with the processor. */
  gpuLayers?: number;
  /** Bits per number of the conversation's memory. */
  cacheBits?: 8 | 16;
  /** False leaves out the part that sees images. */
  images?: boolean;
  /** More start options, as typed (`start-options.ts` says which). */
  startOptions?: string;
}

export interface LocalEngineSettings {
  /** Folder new models go to; Mokun's own when absent. */
  modelsDir?: string;
  /** Also offer the models other apps on this computer already downloaded. */
  useOtherAppsModels?: boolean;
  /** A `llama-server` of the user's own instead of the bundled one. */
  engineFile?: string;
  /** Faster engines the user does not want to hear about again (`faster-engines.ts`). */
  hiddenEngines?: string[];
  /** Per model id. */
  models?: Record<string, LocalModelChoices>;
}

/** The wire id of Mokun's own engine among the providers. */
export const LOCAL_ENGINE_PROVIDER_ID = "mokun";

/** The choices in a record from a settings file or a client; what makes no sense counts as automatic. */
export function readModelChoices(value: unknown): LocalModelChoices {
  const row = asRecord(value) ?? {};
  const number = (key: keyof LocalModelChoices, least: number) => {
    const found = row[key];
    return typeof found === "number" && Number.isFinite(found) && found >= least
      ? { [key]: found }
      : {};
  };
  const whole = (key: keyof LocalModelChoices, least: number) =>
    Number.isInteger(row[key]) ? number(key, least) : {};
  const flag = (key: keyof LocalModelChoices) =>
    typeof row[key] === "boolean" ? { [key]: row[key] } : {};
  const startOptions = typeof row.startOptions === "string" ? row.startOptions.trim() : "";
  return {
    ...whole("contextTokens", 1),
    ...flag("tableOnDisk"),
    ...number("idleMinutes", 0),
    ...number("temperature", 0),
    ...whole("gpuLayers", 0),
    ...(row.cacheBits === 8 || row.cacheBits === 16 ? { cacheBits: row.cacheBits } : {}),
    ...flag("images"),
    ...(startOptions ? { startOptions } : {})
  };
}

export const modelChoices = (
  settings: LocalEngineSettings | undefined,
  modelId: string
): LocalModelChoices => readModelChoices(settings?.models?.[modelId]);

/** The settings with new choices for a model; without any, the model is automatic again. */
export function withModelChoices(
  settings: LocalEngineSettings | undefined,
  modelId: string,
  choices: LocalModelChoices
): LocalEngineSettings {
  const { [modelId]: _former, ...others } = settings?.models ?? {};
  const models = Object.keys(choices).length > 0 ? { ...others, [modelId]: choices } : others;
  return { ...settings, models };
}
