/**
 * Mokun's own engine as a runtime sees it: which models there are, how each
 * would be opened on this computer, and borrowing one for a request.
 */

import path from "node:path";

import { EngineClient, type EngineLease } from "./engine-client.js";
import { EngineFailureError } from "./engine-types.js";
import { llamaCppLaunch, llamaCppProgram } from "./llama-cpp.js";
import type { LocalEngineSettings } from "./local-engine-settings.js";
import { machineMemory, memoryLineOf, type MachineMemory } from "./memory-measure.js";
import {
  AUTOMATIC_CONTEXT_TOKENS,
  MIN_CONTEXT_TOKENS,
  planMemory,
  type MemoryLine,
  type MemoryPlan
} from "./memory-plan.js";
import { repoOfModelId } from "./gguf-files.js";
import { modelRoots } from "./model-roots.js";
import { installedModels, type InstalledModel } from "./model-store.js";
import { SuggestionDesk } from "./suggestion-desk.js";

/** An unused model leaves the memory after this long; the next question loads it again.
 * @provenance design */
const IDLE_MS = 30 * 60_000;
/** @provenance derived */
const BYTES_PER_MIB = 1024 * 1024;

export interface LocalEngineDeps {
  client?: EngineClient;
  program?: () => string | null;
  models?: (
    settings: LocalEngineSettings | undefined,
    onlyRepo?: string
  ) => Promise<InstalledModel[]>;
  memory?: () => Promise<MachineMemory>;
  line?: (model: InstalledModel) => Promise<MemoryLine | null>;
}

/** Without an estimate: the shortest useful length, so the model opens at all; the engine shrinks on its own. */
function unmeasuredPlan(trainedTokens: number, chosenTokens: number | undefined): MemoryPlan {
  const contextTokens = Math.min(chosenTokens ?? MIN_CONTEXT_TOKENS, trainedTokens);
  return { contextTokens, need: { modelMiB: 0, contextMiB: 0, computeMiB: 0 }, fits: true };
}

export class LocalEngine {
  readonly client: EngineClient;
  /** Which model Mokun suggests here. */
  readonly suggestions = new SuggestionDesk();
  /** What the engine opened per model and planned length. */
  private readonly opened = new Map<string, number>();
  private readonly deps: Required<Omit<LocalEngineDeps, "client">>;
  private present: boolean | undefined;

  constructor(deps: LocalEngineDeps = {}) {
    this.client = deps.client ?? new EngineClient();
    this.deps = {
      program: deps.program ?? (() => llamaCppProgram("llama-server")),
      models:
        deps.models ?? ((settings, onlyRepo) => installedModels(modelRoots(settings), onlyRepo)),
      memory: deps.memory ?? machineMemory,
      line:
        deps.line ??
        ((model) =>
          memoryLineOf(
            {
              files: model.version.files.map((file) => path.join(model.dir, file.path)),
              trainedTokens: trainedTokensOf(model),
              expertShare: model.header.expertShare
            },
            String(model.version.size)
          ))
    };
  }

  baseUrl(): string {
    return this.client.home.baseUrl();
  }

  /** Whether this build carries an engine. */
  available(): boolean {
    this.present ??= this.deps.program() !== null;
    return this.present;
  }

  async models(settings: LocalEngineSettings | undefined): Promise<InstalledModel[]> {
    return this.available() ? this.deps.models(settings) : [];
  }

  /** The installed versions of one repository. */
  installed(settings: LocalEngineSettings | undefined, repo: string): Promise<InstalledModel[]> {
    return this.deps.models(settings, repo);
  }

  /** The model of that id; undefined when its file is not there (deleted, or its drive not connected). */
  async model(
    modelId: string,
    settings: LocalEngineSettings | undefined
  ): Promise<InstalledModel | undefined> {
    const models = await this.installed(settings, repoOfModelId(modelId));
    return models.find(({ id }) => id === modelId);
  }

  /** How the model is opened on this computer. */
  async plan(
    model: InstalledModel,
    settings: LocalEngineSettings | undefined
  ): Promise<MemoryPlan> {
    return (await this.planWithTable(model, settings)).plan;
  }

  /** The plan, and the size of a table that stays on the disk. */
  async planWithTable(
    model: InstalledModel,
    settings: LocalEngineSettings | undefined
  ): Promise<{ plan: MemoryPlan; tableMiB: number }> {
    const trainedTokens = trainedTokensOf(model);
    const chosenTokens = settings?.models?.[model.id]?.contextTokens;
    const line = await this.deps.line(model);
    if (!line) return { plan: unmeasuredPlan(trainedTokens, chosenTokens), tableMiB: 0 };
    const { budgetMiB } = await this.deps.memory();
    const eyesMiB = Math.ceil((model.projector?.size ?? 0) / BYTES_PER_MIB);
    const plan = planMemory(line, {
      budgetMiB: budgetMiB - eyesMiB,
      trainedTokens,
      chosenTokens
    });
    return { plan, tableMiB: line.tableMiB };
  }

  /** The conversation length the model has: the planned one, or what the engine really opened for it. */
  async contextTokens(
    model: InstalledModel,
    settings: LocalEngineSettings | undefined
  ): Promise<number> {
    const { contextTokens } = await this.plan(model, settings);
    return this.opened.get(openedKey(model.id, contextTokens)) ?? contextTokens;
  }

  /** Waits until the model runs and is ours to use. */
  async borrow(
    modelId: string,
    settings: LocalEngineSettings | undefined,
    signal?: AbortSignal
  ): Promise<EngineLease> {
    const program = this.deps.program();
    if (!program) throw new EngineFailureError({ code: "engine-missing", detail: "" }, modelId);
    const model = await this.model(modelId, settings);
    if (!model) throw new EngineFailureError({ code: "missing-file", detail: "" }, modelId);
    const { contextTokens } = await this.plan(model, settings);
    const launch = llamaCppLaunch(program, {
      id: model.id,
      file: model.file,
      ...(model.projector ? { projectorFile: model.projector.file } : {}),
      contextTokens,
      idleMs: IDLE_MS
    });
    const lease = await this.client.acquire(launch, signal);
    if (lease.contextTokens) {
      this.opened.set(openedKey(modelId, contextTokens), lease.contextTokens);
    }
    return lease;
  }
}

const openedKey = (modelId: string, plannedTokens: number) => `${modelId}\0${plannedTokens}`;

function trainedTokensOf(model: InstalledModel): number {
  return model.header.contextTokens ?? AUTOMATIC_CONTEXT_TOKENS;
}

let shared: LocalEngine | undefined;

/** This runtime's one connection to the engine host. */
export function localEngine(): LocalEngine {
  shared ??= new LocalEngine();
  return shared;
}
