/**
 * Mokun's own engine as a runtime sees it: which models there are, how each
 * would be opened on this computer, and borrowing one for a request.
 */

import { existsSync } from "node:fs";
import path from "node:path";

import { lineOfSibling } from "./choose-version.js";
import { EngineClient, type EngineLease } from "./engine-client.js";
import { EngineFailureError, type ModelStates } from "./engine-types.js";
import { llamaCppLaunch, llamaCppProgram } from "./llama-cpp.js";
import {
  modelChoices,
  type LocalEngineSettings,
  type LocalModelChoices
} from "./local-engine-settings.js";
import {
  allMemoryMiB,
  cacheRoomMiB,
  machineMemory,
  memoryLineOf,
  plainNeedMiB,
  programRuns,
  type MachineMemory
} from "./memory-measure.js";
import {
  AUTOMATIC_CONTEXT_TOKENS,
  MIN_CONTEXT_TOKENS,
  planMemory,
  totalOf,
  type MemoryLine,
  type MemoryPlan
} from "./memory-plan.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { repoOfModelId } from "./gguf-files.js";
import { modelRoots } from "./model-roots.js";
import { installedModels, type InstalledModel } from "./model-store.js";
import { SavedStates, stateOwner } from "./saved-states.js";
import { engineArgs, estimatorArgs } from "./start-options.js";
import { SuggestionDesk } from "./suggestion-desk.js";

/** An unused model leaves the memory after this long; the next question loads it again.
 * @provenance design */
export const AUTOMATIC_IDLE_MINUTES = 30;
/** @provenance derived */
const MS_PER_MINUTE = 60_000;
/** @provenance derived */
const BYTES_PER_MIB = 1024 * 1024;

export interface LocalEngineDeps {
  client?: EngineClient;
  program?: () => string | null;
  models?: (
    settings: LocalEngineSettings | undefined,
    onlyRepo?: string
  ) => Promise<InstalledModel[]>;
  memory?: (engineFile?: string) => Promise<MachineMemory>;
  /** Whether a program starts on this system. */
  runs?: (program: string) => Promise<boolean>;
  line?: (
    model: InstalledModel,
    choices: LocalModelChoices,
    engineFile?: string
  ) => Promise<MemoryLine | null>;
}

/** How a model would be opened with certain choices. */
export interface ModelOpening {
  plan: MemoryPlan;
  trainedTokens: number;
  /** Absent when the engine cannot tell what the model needs. */
  line?: MemoryLine;
  /** Memory for the part that sees images; the plan's needs leave it out. */
  eyesMiB: number;
}

/** Without an estimate: the shortest useful length, so the model opens at all; the engine shrinks on its own. */
function unmeasuredPlan(trainedTokens: number, chosenTokens: number | undefined): MemoryPlan {
  const contextTokens = Math.min(chosenTokens ?? MIN_CONTEXT_TOKENS, trainedTokens);
  return {
    contextTokens,
    longestTokens: contextTokens,
    need: { modelMiB: 0, contextMiB: 0, computeMiB: 0 },
    fits: true,
    budgetMiB: 0
  };
}

/** A model that is loaded and ours to use. */
export interface BorrowedModel extends EngineLease {
  /** Absent where nothing it reads is kept on disk. */
  states?: ModelStates;
}

/** The file that lets the model see images, unless the user left it out. */
export const projectorFor = (model: InstalledModel, choices: LocalModelChoices) =>
  choices.images === false ? undefined : model.projector;

export class LocalEngine {
  readonly client: EngineClient;
  /** Which model Mokun suggests here. */
  readonly suggestions = new SuggestionDesk();
  /** What the engine opened per model and planned length. */
  private readonly opened = new Map<string, number>();
  private readonly deps: Required<Omit<LocalEngineDeps, "client">>;
  private present: boolean | undefined;
  /** The start of the engine each chat was last answered by. */
  private readonly startOfChat = new Map<string, string>();

  constructor(deps: LocalEngineDeps = {}) {
    this.client = deps.client ?? new EngineClient();
    this.deps = {
      program: deps.program ?? (() => llamaCppProgram("llama-server")),
      models:
        deps.models ?? ((settings, onlyRepo) => installedModels(modelRoots(settings), onlyRepo)),
      memory: deps.memory ?? machineMemory,
      runs: deps.runs ?? programRuns,
      line:
        deps.line ??
        ((model, choices, engineFile) =>
          memoryLineOf(
            {
              files: model.version.files.map((file) => path.join(model.dir, file.path)),
              trainedTokens: model.header.contextTokens ?? AUTOMATIC_CONTEXT_TOKENS,
              expertShare: model.header.expertShare,
              tableOnDisk: choices.tableOnDisk,
              args: estimatorArgs(choices)
            },
            String(model.version.size),
            engineFile
          ))
    };
  }

  baseUrl(): string {
    return this.client.home.baseUrl();
  }

  /** Whether this build carries an engine (or the user pointed to one), and none that failed to start. */
  available(settings?: LocalEngineSettings): boolean {
    const custom = settings?.engineFile?.trim();
    if (custom && existsSync(custom)) return true;
    this.present ??= this.deps.program() !== null;
    return this.present;
  }

  /** Tries the engine once where a build does not fit every system of its kind. */
  async checked(platform: NodeJS.Platform = process.platform): Promise<boolean> {
    const program = this.deps.program();
    if (platform === "linux" && program) this.present = await this.deps.runs(program);
    return this.available();
  }

  async models(settings: LocalEngineSettings | undefined): Promise<InstalledModel[]> {
    return this.available(settings) ? this.deps.models(settings) : [];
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
  opening(model: InstalledModel, settings: LocalEngineSettings | undefined): Promise<ModelOpening> {
    return this.openingWith(
      model,
      modelChoices(settings, model.id),
      undefined,
      settings?.engineFile?.trim() || undefined
    );
  }

  /**
   * The same with these choices instead of the saved ones; with `downloadBytes`
   * for another version of the model, of which only the size is known.
   */
  async openingWith(
    model: InstalledModel,
    choices: LocalModelChoices,
    downloadBytes?: number,
    engineFile?: string
  ): Promise<ModelOpening> {
    const trainedTokens = model.header.contextTokens ?? AUTOMATIC_CONTEXT_TOKENS;
    const { contextTokens: chosenTokens } = choices;
    const eyesMiB = Math.ceil((projectorFor(model, choices)?.size ?? 0) / BYTES_PER_MIB);
    const own = await this.deps.line(model, choices, engineFile);
    const otherSize = downloadBytes && downloadBytes - (model.projector?.size ?? 0);
    const line = own && otherSize ? lineOfSibling(own, model.version.size, otherSize) : own;
    if (!line) return { plan: unmeasuredPlan(trainedTokens, chosenTokens), trainedTokens, eyesMiB };
    const { budgetMiB, expertRoomMiB } = await this.deps.memory(engineFile);
    const plan = planMemory(line, {
      budgetMiB: budgetMiB - eyesMiB,
      expertRoomMiB,
      trainedTokens,
      chosenTokens
    });
    return { plan, trainedTokens, line, eyesMiB };
  }

  /** The conversation length the model has: the planned one, or what the engine really opened for it. */
  async contextTokens(
    model: InstalledModel,
    settings: LocalEngineSettings | undefined
  ): Promise<number> {
    const { contextTokens } = (await this.opening(model, settings)).plan;
    return this.opened.get(openedKey(model.id, contextTokens)) ?? contextTokens;
  }

  /** What the engine has read, kept on disk. */
  states(): SavedStates {
    return new SavedStates(this.client.home.statesDir);
  }

  /** The chat's conversation may stay on disk when the engine stops; without this it never does. */
  async keepChat(sessionId: string): Promise<void> {
    const key = this.startOfChat.get(sessionId);
    if (key) await this.client.keepChat(key, sessionId);
  }

  /** A deleted chat leaves nothing behind. */
  async forgetChat(sessionId: string): Promise<void> {
    this.startOfChat.delete(sessionId);
    this.states().forgetChat(sessionId);
    try {
      // Only an engine that runs can still write it.
      if (this.client.home.recordedProcess()) await this.client.forgetChat(sessionId);
    } catch (error) {
      noteSuppressedError("local-engine.forget-chat", error, "best-effort");
    }
  }

  /** What the engine will save of the model, and how large it gets; undefined where its size is unknown. */
  private async statesOf(
    program: string,
    model: InstalledModel,
    choices: LocalModelChoices,
    plan: MemoryPlan
  ): Promise<ModelStates | undefined> {
    const mostBytes = plan.need.contextMiB * BYTES_PER_MIB;
    if (mostBytes === 0) return undefined;
    const eyes = projectorFor(model, choices)?.file;
    const files = [program, model.file, ...(eyes ? [eyes] : [])];
    try {
      const owner = await stateOwner(model.file, files, estimatorArgs(choices));
      return { owner, mostBytes, bytesPerToken: mostBytes / plan.contextTokens };
    } catch (error) {
      noteSuppressedError("local-engine.states", error, "probe");
      return undefined;
    }
  }

  /** Waits until the model runs and is ours to use; `chat`: the conversation the request goes on with. */
  async borrow(
    modelId: string,
    settings: LocalEngineSettings | undefined,
    signal?: AbortSignal,
    chat?: string
  ): Promise<BorrowedModel> {
    const customEngine = settings?.engineFile?.trim() || undefined;
    const program = customEngine || this.deps.program();
    if (!program) throw new EngineFailureError({ code: "engine-missing", detail: "" }, modelId);
    const model = await this.model(modelId, settings);
    if (!model) throw new EngineFailureError({ code: "missing-file", detail: "" }, modelId);
    const choices = modelChoices(settings, model.id);
    const { plan, eyesMiB } = await this.openingWith(model, choices, undefined, customEngine);
    const { contextTokens } = plan;
    const needMiB = totalOf(plan.need) + eyesMiB;
    // The engine would fill all memory and the disk behind it before it gave up.
    const memory = await this.deps.memory(customEngine);
    if (needMiB > allMemoryMiB(memory)) {
      const detail = `The model needs ${needMiB} MiB`;
      throw new EngineFailureError({ code: "out-of-memory", detail }, modelId);
    }
    const projector = projectorFor(model, choices);
    const states = await this.statesOf(program, model, choices, plan);
    const launch = llamaCppLaunch(program, {
      id: model.id,
      file: model.file,
      ...(projector ? { projectorFile: projector.file } : {}),
      contextTokens,
      idleMs: (choices.idleMinutes ?? AUTOMATIC_IDLE_MINUTES) * MS_PER_MINUTE,
      needMiB: plainNeedMiB(memory, needMiB),
      cacheMiB: cacheRoomMiB(memory, needMiB),
      options: engineArgs(choices),
      ...(states ? { states } : {})
    });
    const lease = await this.client.acquire(launch, signal, chat).catch((error: unknown) => {
      const ownStart = choices.startOptions || settings?.engineFile;
      throw ownStart ? blamingOptions(error, modelId) : error;
    });
    if (lease.contextTokens) {
      this.opened.set(openedKey(modelId, contextTokens), lease.contextTokens);
    }
    if (chat) this.startOfChat.set(chat, launch.key);
    return { ...lease, ...(states ? { states } : {}) };
  }
}

/** An unexplained end of an engine the user set up differently: that is the first thing to look at. */
function blamingOptions(error: unknown, modelId: string): unknown {
  if (!(error instanceof EngineFailureError)) return error;
  const { code, detail } = error.failure;
  const unexplained = code === "unknown" || code === "engine-missing";
  return unexplained ? new EngineFailureError({ code: "refused-options", detail }, modelId) : error;
}

const openedKey = (modelId: string, plannedTokens: number) => `${modelId}\0${plannedTokens}`;

let shared: LocalEngine | undefined;

/** This runtime's one connection to the engine host. */
export function localEngine(): LocalEngine {
  shared ??= new LocalEngine();
  return shared;
}
