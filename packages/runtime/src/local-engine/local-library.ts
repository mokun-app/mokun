/**
 * Mokun's own engine as the clients see it: the models on this computer, what
 * is being downloaded, what the hub offers and which model suits. One per
 * runtime; engine and downloads behind it are shared by all of them.
 */

import { existsSync } from "node:fs";
import { statfs } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  chooseVersion,
  judge,
  lineOfSibling,
  mainVersions,
  sensibleVersions,
  type Judgement
} from "./choose-version.js";
import { hasDownloads, type DownloadState } from "./model-downloads.js";
import { localModelId, readGgufRepository, repoOfModelId, type GgufVersion } from "./gguf-files.js";
import { goodPicks } from "./good-picks.js";
import { hubRepository, searchHub, HubError } from "./hub-library.js";
import { measureHubVersion } from "./hub-measure.js";
import { localEngine, type LocalEngine } from "./local-engine.js";
import {
  readModelChoices,
  modelChoices,
  type LocalEngineSettings,
  type LocalModelChoices
} from "./local-engine-settings.js";
import type {
  LocalEngineStatus,
  LocalLibraryView,
  LocalModelRow,
  LocalModelSetup,
  LocalRepositoryView,
  LocalSearchRow,
  LocalVersionRow
} from "./local-library-types.js";
import {
  downloadRow,
  fitOf,
  memoryOf,
  packerOf,
  searchRow,
  suggestionRows
} from "./local-library-rows.js";
import { machineMemory, type MachineMemory } from "./memory-measure.js";
import { AUTOMATIC_CONTEXT_TOKENS, totalOf } from "./memory-plan.js";
import { otherAppsRoots, ownModelsDir } from "./model-roots.js";
import { installedModels, type InstalledModel } from "./model-store.js";
import { modelTitle } from "./model-title.js";
import { engineFileOf, modelSetup } from "./model-setup.js";
import { readStartOptions, RefusedStartOption } from "./start-options.js";
import { removeModel } from "./remove-model.js";

/** Models measured side by side; each starts two short programs.
 * @provenance design */
const MEASURE_LANES = 3;

export interface LocalLibraryDeps {
  settings: () => LocalEngineSettings | undefined;
  /** Puts a model that has arrived into the chat menu. */
  offer: (modelId: string) => Promise<void>;
  /** Takes a deleted one out of it. */
  withdraw: (modelId: string) => Promise<void>;
  /** Keeps what the user chose for a model; nothing chosen makes it automatic again. */
  choose: (modelId: string, choices: LocalModelChoices) => Promise<void>;
  onChange: () => void;
  engine?: LocalEngine;
  machine?: () => Promise<MachineMemory>;
  hub?: {
    search: typeof searchHub;
    picks: typeof goodPicks;
    repository: typeof hubRepository;
    measure: typeof measureHubVersion;
  };
}

async function inLanes<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  const queue = [...items.entries()];
  const lane = async () => {
    for (let next = queue.shift(); next; next = queue.shift())
      results[next[0]] = await work(next[1]);
  };
  await Promise.all(Array.from({ length: MEASURE_LANES }, lane));
  return results;
}

export class LocalLibrary {
  private readonly engine: LocalEngine;
  private readonly machine: () => Promise<MachineMemory>;
  private readonly hub: NonNullable<LocalLibraryDeps["hub"]>;
  private downloading: readonly string[] = [];
  /** Kept until something changes: every state frame reads it. */
  private current: LocalEngineStatus | undefined;
  private usedMiB: number | undefined;
  private suggestionsAsked = false;
  private watchedDir: string | undefined;

  constructor(private readonly deps: LocalLibraryDeps) {
    this.engine = deps.engine ?? localEngine();
    this.machine = deps.machine ?? machineMemory;
    this.hub = deps.hub ?? {
      search: searchHub,
      picks: goodPicks,
      repository: hubRepository,
      measure: measureHubVersion
    };
    this.engine.client.onState(({ phase, model }) => {
      this.usedMiB = undefined;
      this.changed();
      if (phase === "ready" && model) void this.noteUse(model);
    });
    this.engine.client.onDownloads((downloads) => {
      this.changed();
      void this.offerArrived(downloads);
    });
    this.engine.suggestions.onChange(() => this.changed());
  }

  /** What changes by itself; undefined in a build without an engine. */
  status(): LocalEngineStatus | undefined {
    if (!this.engine.available()) return undefined;
    this.current ??= this.readStatus();
    return this.current;
  }

  private changed(): void {
    this.current = undefined;
    this.deps.onChange();
  }

  private readStatus(): LocalEngineStatus {
    const { phase, model, failure } = this.engine.client.state();
    return {
      phase,
      ...(model ? { model } : {}),
      ...(this.usedMiB ? { usedMiB: this.usedMiB } : {}),
      ...(failure ? { failure: failure.code } : {}),
      downloads: this.engine.client.downloads().map(downloadRow),
      ...(this.suggestionsAsked
        ? { suggestions: suggestionRows(this.engine.suggestions.current()) }
        : {})
    };
  }

  /** Starts looking for a model that suits, if nobody has; the answer comes with the status. */
  suggest(): void {
    if (!this.engine.available()) return;
    this.suggestionsAsked = true;
    this.engine.suggestions.current();
    this.changed();
  }

  async view(): Promise<LocalLibraryView> {
    const settings = this.deps.settings();
    const available = this.engine.available();
    const [machine, models, others, folder] = await Promise.all([
      this.machine(),
      this.engine.models(settings),
      Promise.all(
        otherAppsRoots().map(async (root) => ({
          source: root.kind,
          models: (await installedModels([root])).length
        }))
      ),
      this.folder(settings)
    ]);
    if (available) await this.watch();
    const rows = await inLanes(models, (model) => this.modelRow(model, settings));
    const engine = engineFileOf(settings);
    const own = rows.filter(({ source }) => source === "own");
    return {
      available,
      computer: {
        name: machine.devices[0]?.name ?? os.cpus()[0]?.model.trim() ?? "",
        totalMiB: machine.totalMiB,
        budgetMiB: machine.budgetMiB
      },
      folder: { ...folder, usedBytes: own.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0) },
      ...(engine ? { engine } : {}),
      otherApps: others.filter(({ models: count }) => count > 0),
      models: rows
    };
  }

  /** What a model comes to with these choices, or with the saved ones; `downloadBytes`: as another version of that size. */
  async setup(id: string, choices?: unknown, downloadBytes?: number): Promise<LocalModelSetup> {
    const settings = this.deps.settings();
    const [model, { budgetMiB }] = await Promise.all([
      this.engine.model(id, settings),
      this.machine()
    ]);
    if (!model) throw new HubError("not-found", "The model is not on this computer");
    const tried = choices === undefined ? modelChoices(settings, id) : readModelChoices(choices);
    return modelSetup(this.engine, model, tried, budgetMiB, downloadBytes);
  }

  /** Saves the choices; the engine takes them when the model is next asked something. */
  async customize(id: string, choices: unknown): Promise<void> {
    const chosen = readModelChoices(choices);
    const { refused } = readStartOptions(chosen.startOptions);
    if (refused) throw new RefusedStartOption(refused);
    await this.deps.choose(id, chosen);
    this.changed();
  }

  /** What the hub has for these words; without words, the strongest models that fit. */
  async search(words: string, signal?: AbortSignal): Promise<LocalSearchRow[]> {
    const { budgetMiB } = await this.machine();
    const options = signal ? { signal } : {};
    const found = words.trim()
      ? await this.hub.search(words, options)
      : await this.hub.picks({ budgetMiB }, options);
    return found.map((model) => searchRow(model, budgetMiB));
  }

  /** The versions in a repository; `measure` adds what each would need here, which takes seconds. */
  async repository(
    repo: string,
    options: { measure: boolean; signal?: AbortSignal }
  ): Promise<LocalRepositoryView> {
    const signal = options.signal ? { signal: options.signal } : {};
    const { commit, gated, files } = await this.hub.repository(repo, signal);
    const { versions, projectors } = readGgufRepository(repo, files);
    const installed = await this.engine.installed(this.deps.settings(), repo);
    const projectorBytes = projectors[0]?.size ?? 0;
    const sample = sensibleVersions(versions)[0] ?? versions[0];
    const measured =
      options.measure && !gated && sample
        ? await this.hub.measure(repo, commit, sample, signal)
        : null;
    const rows = versions.map((version): LocalVersionRow => ({
      version: version.label,
      ...(version.quant ? { quant: version.quant } : {}),
      ...(version.bits ? { bits: version.bits } : {}),
      main: false,
      downloadBytes: version.size + projectorBytes,
      installed: installed.some(({ id }) => id === localModelId(repo, version.label))
    }));
    const markMain = (preferred?: GgufVersion) => {
      const main = mainVersions(versions, preferred);
      for (const [index, version] of versions.entries()) rows[index]!.main = main.has(version);
    };
    markMain();
    const view: LocalRepositoryView = {
      repo,
      name: modelTitle(repo),
      packer: packerOf(repo),
      gated,
      images: projectors.length > 0,
      versions: rows
    };
    if (!measured || !sample) return view;
    const trainedTokens = measured.header.contextTokens ?? AUTOMATIC_CONTEXT_TOKENS;
    const machine = await this.engine.suggestions.machine();
    const judged = new Map<GgufVersion, Judgement>();
    for (const [index, version] of versions.entries()) {
      const line = lineOfSibling(measured.line, sample.size, version.size);
      const judgement = judge(line, machine, { trainedTokens, projectorBytes });
      judged.set(version, judgement);
      Object.assign(rows[index]!, {
        fit: fitOf(judgement.plan, trainedTokens),
        memory: memoryOf(judgement.plan.need, line.tableMiB),
        contextTokens: judgement.plan.contextTokens
      } satisfies Partial<LocalVersionRow>);
    }
    const choice = chooseVersion(versions, (version) => judged.get(version)!)?.version;
    markMain(choice);
    return { ...view, trainedTokens, ...(choice ? { recommended: choice.label } : {}) };
  }

  /** Fetches a version with what belongs to it. The files are looked up here, never taken from a client. */
  async download(repo: string, label: string): Promise<string> {
    const { commit, gated, files } = await this.hub.repository(repo);
    if (gated) throw new HubError("gated", "The maker wants to be asked first");
    const { versions, projectors } = readGgufRepository(repo, files);
    const version = versions.find((candidate) => candidate.label === label);
    if (!version) throw new HubError("not-found", "The repository has no such version");
    const id = localModelId(repo, label);
    await this.engine.client.startDownload(ownModelsDir(this.deps.settings()), {
      id,
      repo,
      commit,
      files: [...projectors.slice(0, 1), ...version.files]
    });
    return id;
  }

  async resume(id: string): Promise<void> {
    await this.engine.client.resumeDownload(id);
  }

  async pause(id: string): Promise<void> {
    await this.engine.client.pauseDownload(id);
  }

  async cancel(id: string): Promise<void> {
    await this.engine.client.cancelDownload(id);
  }

  async unload(): Promise<void> {
    await this.engine.client.unload();
  }

  /** Deletes an installed model of Mokun's own folder and takes it out of the chat menu. */
  async remove(id: string): Promise<void> {
    const settings = this.deps.settings();
    const versions = await this.engine.installed(settings, repoOfModelId(id));
    const model = versions.find((candidate) => candidate.id === id);
    if (!model) return;
    if (this.engine.client.state().model === id) await this.engine.client.unload();
    const siblings = versions.filter((other) => other !== model && other.dir === model.dir);
    await removeModel(model, siblings);
    await this.deps.withdraw(id);
    this.changed();
  }

  /** Follows the downloads of the folder in use; what was left unfinished shows up as paused. */
  private async watch(): Promise<void> {
    const dir = ownModelsDir(this.deps.settings());
    if (this.watchedDir === dir && this.engine.client.isConnected()) return;
    // An engine host is started only when there is something to follow.
    if (!hasDownloads(dir)) return;
    this.watchedDir = dir;
    await this.engine.client.watchDownloads(dir);
  }

  /** What left the list and is installed now has arrived; what was cancelled is not there. */
  private async offerArrived(downloads: readonly DownloadState[]): Promise<void> {
    const now = downloads.map(({ id }) => id);
    const left = this.downloading.filter((id) => !now.includes(id));
    this.downloading = now;
    for (const id of left) {
      try {
        if (await this.engine.model(id, this.deps.settings())) await this.deps.offer(id);
      } catch (error) {
        noteSuppressedError("local-library.offer", error, "best-effort");
      }
    }
  }

  private async noteUse(modelId: string): Promise<void> {
    const settings = this.deps.settings();
    try {
      const model = await this.engine.model(modelId, settings);
      if (!model || this.engine.client.state().model !== modelId) return;
      this.usedMiB = totalOf((await this.engine.opening(model, settings)).plan.need) || undefined;
      this.changed();
    } catch (error) {
      noteSuppressedError("local-library.use", error, "best-effort");
    }
  }

  private async modelRow(
    model: InstalledModel,
    settings: LocalEngineSettings | undefined
  ): Promise<LocalModelRow> {
    const { plan, line, trainedTokens } = await this.engine.opening(model, settings);
    return {
      id: model.id,
      name: modelTitle(model.repo),
      ...(model.version.quant ? { quant: model.version.quant } : {}),
      ...(model.version.bits ? { bits: model.version.bits } : {}),
      sizeBytes: model.version.size + (model.projector?.size ?? 0),
      images: model.projector !== undefined,
      source: model.root,
      fit: fitOf(plan, trainedTokens),
      contextTokens: plan.contextTokens,
      memory: memoryOf(plan.need, line?.tableMiB ?? 0)
    };
  }

  private async folder(
    settings: LocalEngineSettings | undefined
  ): Promise<Omit<LocalLibraryView["folder"], "usedBytes">> {
    const dir = ownModelsDir(settings);
    const chosen = Boolean(settings?.modelsDir?.trim());
    const connected = !chosen || existsSync(dir);
    let existing = path.resolve(dir);
    while (!existsSync(existing) && path.dirname(existing) !== existing) {
      existing = path.dirname(existing);
    }
    let freeBytes = 0;
    try {
      const { bavail, bsize } = await statfs(existing);
      freeBytes = connected ? bavail * bsize : 0;
    } catch (error) {
      noteSuppressedError("local-library.folder", error, "best-effort");
    }
    return { path: dir, chosen, connected, freeBytes };
  }
}
