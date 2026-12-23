/**
 * Keeps the suggested model at hand: looking for one takes up to half a minute
 * on a slow line, so it starts before anybody asks to see it, runs once, and
 * the answer is kept for a day.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { getGlobalConfigDirFromEnv } from "@mokun/core";

import { refreshModelList } from "../models/models-dev-model-list.js";
import { writeFileAtomicAsync } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";
import type { Machine } from "./choose-version.js";
import { machineMemory } from "./memory-measure.js";
import { memorySpeed } from "./memory-speed.js";
import { ModelAdvisor, type ModelSuggestion } from "./recommend-model.js";

export interface Suggestions {
  best?: ModelSuggestion;
  smaller?: ModelSuggestion;
}

export type SuggestionState =
  | { phase: "looking" }
  /** `best` is absent when no good model fits this computer; `complete` once the smaller one was looked for too. */
  | ({ phase: "ready"; complete: boolean } & Suggestions)
  /** Hugging Face could not be reached. */
  | { phase: "failed" };

/** New models and test results appear by the day.
 * @provenance design */
const KEPT_MS = 24 * 60 * 60_000;
/** The list is some megabytes.
 * @provenance cap */
const LIST_TIMEOUT_MS = 15_000;

export interface SuggestionDeskDeps {
  machine?: () => Promise<Machine>;
  advisor?: () => Pick<ModelAdvisor, "best" | "smaller">;
  refresh?: () => Promise<void>;
  file?: string;
  now?: () => number;
}

async function thisMachine(): Promise<Machine> {
  const { budgetMiB, expertRoomMiB } = await machineMemory();
  return { budgetMiB, expertRoomMiB, memorySpeed: await memorySpeed() };
}

export class SuggestionDesk {
  private state: SuggestionState | undefined;
  private keptUntil = 0;
  private looking: Promise<void> | undefined;
  private readonly listeners = new Set<(state: SuggestionState) => void>();
  private readonly deps: Required<SuggestionDeskDeps>;

  constructor(deps: SuggestionDeskDeps = {}) {
    this.deps = {
      machine: deps.machine ?? thisMachine,
      advisor: deps.advisor ?? (() => new ModelAdvisor()),
      refresh: deps.refresh ?? (() => refreshModelList({ timeoutMs: LIST_TIMEOUT_MS })),
      file:
        deps.file ?? path.join(getGlobalConfigDirFromEnv(), "local-engine", "suggested-model.json"),
      now: deps.now ?? Date.now
    };
  }

  /** What this computer gives a model. */
  machine(): Promise<Machine> {
    return this.deps.machine();
  }

  /** What is known now. The status asks with every step of a download, so asking starts nothing. */
  known(): SuggestionState {
    return this.state ?? { phase: "looking" };
  }

  /** Looks for a suggestion when there is none, it is old, or the last look failed. */
  look(): void {
    if (!this.looking && (!this.state || this.deps.now() > this.keptUntil)) {
      this.looking = this.find()
        .catch((error: unknown) => {
          noteSuppressedError("suggestion-desk.look", error, "best-effort");
          this.keptUntil = 0;
          this.set({ phase: "failed" });
        })
        .finally(() => {
          this.looking = undefined;
        });
      if (this.state?.phase !== "ready") this.state = { phase: "looking" };
    }
  }

  onChange(listener: (state: SuggestionState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(state: SuggestionState): void {
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }

  private async find(): Promise<void> {
    const machine = await this.deps.machine();
    const kept = await this.read(machine);
    if (kept) return this.set({ phase: "ready", complete: true, ...kept });
    await this.deps.refresh();
    const advisor = this.deps.advisor();
    const best = await advisor.best(machine);
    if (best) this.set({ phase: "ready", complete: false, best });
    const smaller = best && (await advisor.smaller(best, machine));
    const found: Suggestions = { ...(best ? { best } : {}), ...(smaller ? { smaller } : {}) };
    this.keptUntil = this.deps.now() + KEPT_MS;
    this.set({ phase: "ready", complete: true, ...found });
    const record = { budgetMiB: machine.budgetMiB, until: this.keptUntil, found };
    await writeFileAtomicAsync(this.deps.file, JSON.stringify(record), { durable: false });
  }

  /** The kept answer, when it is recent and was found for a computer with this much memory. */
  private async read({ budgetMiB }: Machine): Promise<Suggestions | undefined> {
    let record: Record<string, unknown> | null | undefined;
    try {
      record = asRecord(JSON.parse(await readFile(this.deps.file, "utf8")));
    } catch (error) {
      noteSuppressedError("suggestion-desk.read", error, "probe");
      return undefined;
    }
    if (record?.budgetMiB !== budgetMiB || typeof record.until !== "number") return undefined;
    if (record.until <= this.deps.now()) return undefined;
    this.keptUntil = record.until;
    return record.found as Suggestions;
  }
}
