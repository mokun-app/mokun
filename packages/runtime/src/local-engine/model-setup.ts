/** What a client shows while a user customizes a model: the choices, and what they come to on this computer. */

import { existsSync } from "node:fs";

import { isSlowDrive } from "./drive-speed.js";
import type { LocalEngine } from "./local-engine.js";
import { AUTOMATIC_IDLE_MINUTES } from "./local-engine.js";
import type { LocalEngineSettings, LocalModelChoices } from "./local-engine-settings.js";
import { fitOf } from "./local-library-rows.js";
import type { LocalEngineFile, LocalModelSetup } from "./local-library-types.js";
import { MIN_CONTEXT_TOKENS } from "./memory-plan.js";
import type { InstalledModel } from "./model-store.js";
import { modelTitle } from "./model-title.js";
import { readStartOptions } from "./start-options.js";

export async function modelSetup(
  engine: LocalEngine,
  model: InstalledModel,
  choices: LocalModelChoices,
  downloadBytes?: number
): Promise<LocalModelSetup> {
  const { contextTokens: _length, ...others } = choices;
  const [opening, sameLength, untouched] = await Promise.all([
    engine.openingWith(model, choices, downloadBytes),
    engine.openingWith(model, others, downloadBytes),
    engine.openingWith(model, {})
  ]);
  const { plan, trainedTokens, line, eyesMiB } = opening;
  const tableMiB = line ? line.tableMiB + (line.loadedTableMiB ?? 0) : 0;
  const [first] = model.version.files;
  const slowDrive = tableMiB > 0 && first && (await isSlowDrive(model.file, first.size));
  const { layers } = model.header;
  const { refused } = readStartOptions(choices.startOptions);
  return {
    id: model.id,
    name: modelTitle(model.repo),
    repo: model.repo,
    version: model.version.label,
    source: model.root.kind,
    choices,
    contextTokens: plan.contextTokens,
    shortestTokens: Math.min(MIN_CONTEXT_TOKENS, trainedTokens),
    trainedTokens,
    automatic: {
      contextTokens: sameLength.plan.contextTokens,
      idleMinutes: AUTOMATIC_IDLE_MINUTES,
      tableOnDisk: (untouched.line?.tableMiB ?? 0) > 0
    },
    ...(line
      ? {
          need: {
            fit: fitOf(plan, trainedTokens),
            budgetMiB: plan.budgetMiB + eyesMiB,
            modelMiB: plan.need.modelMiB - (line.loadedTableMiB ?? 0) + eyesMiB,
            tableMiB: line.loadedTableMiB ?? 0,
            conversationMiB: plan.need.contextMiB + plan.need.computeMiB,
            longestTokens: plan.longestTokens
          }
        }
      : {}),
    ...(tableMiB > 0
      ? {
          wordTable: {
            sizeMiB: tableMiB,
            onDisk: line!.tableMiB > 0,
            ...(slowDrive ? { slowDrive } : {})
          }
        }
      : {}),
    ...(layers ? { layers } : {}),
    images: model.projector !== undefined,
    ...(refused ? { refusedOption: refused } : {})
  };
}

/** The user's own engine, if one is chosen. */
export function engineFileOf(settings: LocalEngineSettings | undefined): LocalEngineFile | null {
  const file = settings?.engineFile?.trim();
  return file ? { path: file, found: existsSync(file) } : null;
}
