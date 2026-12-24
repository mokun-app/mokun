/**
 * Mokun's own engine as the clients see it: the models on this computer, what
 * is being downloaded, what the hub offers and which model suits. One per
 * runtime; engine and downloads behind it are shared by all of them.
 */

import os from "node:os";

import { renderStepPhrase } from "../agent/presentation/display-catalog/step-phrases.js";
import { BASE_DISPLAY_LOCALE } from "../utils/display-locale.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { LITTLE_MEMORY_PHRASE, knownFailurePhrase } from "./engine-failure-text.js";
import { fasterEngineHint, thisMachine } from "./faster-engines.js";
import { hasDownloads } from "./download-notes.js";
import type { DownloadState } from "./model-downloads.js";
import { localModelId, readGgufRepository } from "./gguf-files.js";
import { goodPicks } from "./good-picks.js";
import { withHubAccess, type HubAccount } from "./hub-account.js";
import {
  hubOpens,
  hubRepository,
  parseHubReference,
  searchHub,
  HubError,
  type HubFetch,
  type HubModel,
  type HubRepository
} from "./hub-library.js";
import { hubMakers, type HubMaker } from "./hub-makers.js";
import { measureHubVersion } from "./hub-measure.js";
import { makerOf } from "./hub-names.js";
import { localEngine, type LocalEngine } from "./local-engine.js";
import {
  readModelChoices,
  modelChoices,
  withModelChoices,
  withModelFolder,
  type LocalEngineSettings,
  type ModelFolderUse
} from "./local-engine-settings.js";
import type {
  LocalEngineStatus,
  LocalLibraryView,
  LocalModelRow,
  LocalModelSetup,
  LocalRepositoryView,
  LocalSearchRow
} from "./local-library-types.js";
import { downloadRow, fitOf, memoryOf, suggestionRows } from "./local-library-rows.js";
import { machineMemory, type MachineMemory } from "./memory-measure.js";
import { measuredView, repositoryView, sampleOf } from "./local-repository.js";
import { totalOf } from "./memory-plan.js";
import { modelRoots, otherAppsRoots, ownModelsDir } from "./model-roots.js";
import { installedModels, type InstalledModel } from "./model-store.js";
import { checkedFolder, modelFolders } from "./model-folders.js";
import { modelTitle } from "./model-title.js";
import { engineFileOf, modelSetup } from "./model-setup.js";
import { readStartOptions, RefusedStartOption } from "./start-options.js";
import { removeModel } from "./remove-model.js";
import { searchRows } from "./search-rows.js";

/** Models measured side by side; each starts two short programs.
 * @provenance design */
const MEASURE_LANES = 3;

export interface LocalLibraryDeps {
  settings: () => LocalEngineSettings | undefined;
  /** Puts a model that has arrived into the chat menu. */
  offer: (modelId: string) => Promise<void>;
  /** Takes a deleted one out of it. */
  withdraw: (modelId: string) => Promise<void>;
  /** Saves what the user chose for the engine. */
  save: (next: (settings: LocalEngineSettings | undefined) => LocalEngineSettings) => Promise<void>;
  onChange: () => void;
  account: HubAccount;
  engine?: LocalEngine;
  machine?: () => Promise<MachineMemory>;
  /** Test seam: the computer that decides which other engines run here. */
  surroundings?: typeof thisMachine;
  hub?: {
    search: typeof searchHub;
    picks: typeof goodPicks;
    repository: typeof hubRepository;
    opens: typeof hubOpens;
    measure: typeof measureHubVersion;
    makers?: typeof hubMakers;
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
  readonly account: HubAccount;
  private readonly signedInFetch: HubFetch;
  private downloading: readonly string[] = [];
  /** Kept until something changes: every state frame reads it. */
  private current: LocalEngineStatus | undefined;
  private usedMiB: number | undefined;
  private suggestionsAsked = false;
  private watched = "";

  constructor(private readonly deps: LocalLibraryDeps) {
    this.engine = deps.engine ?? localEngine();
    this.machine = deps.machine ?? machineMemory;
    this.hub = deps.hub ?? {
      search: searchHub,
      picks: goodPicks,
      repository: hubRepository,
      opens: hubOpens,
      measure: measureHubVersion
    };
    this.account = deps.account;
    this.signedInFetch = withHubAccess(this.account);
    this.account.onChange(() => this.changed());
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
    const { phase, model, failure, littleMemory } = this.engine.client.state();
    const reason = knownFailurePhrase(failure?.code);
    const loadingText = littleMemory && renderStepPhrase(BASE_DISPLAY_LOCALE, LITTLE_MEMORY_PHRASE);
    const failureText = reason && renderStepPhrase(BASE_DISPLAY_LOCALE, reason);
    return {
      phase,
      ...(model ? { model } : {}),
      ...(this.usedMiB ? { usedMiB: this.usedMiB } : {}),
      ...(loadingText ? { loadingText } : {}),
      ...(failure ? { failure: failure.code } : {}),
      ...(failureText ? { failureText } : {}),
      ...(failure?.detail ? { hasLog: true } : {}),
      downloads: this.engine.client.downloads().map(downloadRow),
      account: this.account.status(),
      ...(this.suggestionsAsked
        ? { suggestions: suggestionRows(this.engine.suggestions.known()) }
        : {})
    };
  }

  /** Starts looking for a model that suits, if nobody has; the answer comes with the status. */
  suggest(): void {
    if (!this.engine.available()) return;
    this.suggestionsAsked = true;
    this.engine.suggestions.look();
    this.changed();
  }

  async view(): Promise<LocalLibraryView> {
    const settings = this.deps.settings();
    const available = this.engine.available();
    if (available) await this.engine.client.join();
    const [machine, models, others] = await Promise.all([
      this.machine(),
      this.engine.models(settings),
      Promise.all(
        otherAppsRoots().map(async (root) => ({
          source: root.kind,
          models: (await installedModels([root])).length
        }))
      )
    ]);
    const surroundings = await (this.deps.surroundings ?? thisMachine)(machine.devices);
    if (available) await this.followDownloads();
    const rows = await inLanes(models, (model) => this.modelRow(model, settings));
    const engine = engineFileOf(settings);
    const faster = fasterEngineHint(
      surroundings,
      models.map(({ repo, header }) => ({ name: modelTitle(repo), header })),
      settings?.hiddenEngines
    );
    return {
      available,
      computer: {
        name: machine.devices[0]?.name ?? os.cpus()[0]?.model.trim() ?? "",
        totalMiB: machine.totalMiB,
        budgetMiB: machine.budgetMiB
      },
      folders: await modelFolders(settings, models),
      ...(engine ? { engine } : {}),
      otherApps: others.filter(({ models: count }) => count > 0),
      models: rows,
      savedBytes: available ? this.engine.states().bytes() : 0,
      ...(available && faster ? { faster } : {})
    };
  }

  /** What a model comes to with these choices, or with the saved ones; `downloadBytes`: as another version of that size. */
  async setup(id: string, choices?: unknown, downloadBytes?: number): Promise<LocalModelSetup> {
    const settings = this.deps.settings();
    const model = await this.engine.model(id, settings);
    if (!model) throw new HubError("not-found", "The model is not on this computer");
    const tried = choices === undefined ? modelChoices(settings, id) : readModelChoices(choices);
    return modelSetup(this.engine, model, tried, downloadBytes);
  }

  /** Saves the choices; the engine takes them when the model is next asked something. */
  async customize(id: string, choices: unknown): Promise<void> {
    const chosen = readModelChoices(choices);
    const { refused } = readStartOptions(chosen.startOptions);
    if (refused) throw new RefusedStartOption(refused);
    await this.deps.save((settings) => withModelChoices(settings, id, chosen));
    this.changed();
  }

  async useFolder(dir: string, use: ModelFolderUse): Promise<void> {
    const folder = use === "none" ? dir : checkedFolder(dir);
    await this.deps.save((settings) => withModelFolder(settings, folder, use, ownModelsDir({})));
  }

  /** What the hub has for these words; without words, the strongest models that fit. */
  async search(words: string, signal?: AbortSignal): Promise<LocalSearchRow[]> {
    const machine = await this.machine();
    const options = signal ? { signal } : {};
    const found = words.trim()
      ? await this.hub.search(words, options)
      : await this.picks(machine, options);
    return searchRows(found, machine, parseHubReference(words)?.repo);
  }

  /** The picks go by strength and memory alone; the suggestion was also judged by its speed, so it leads. */
  private async picks(
    machine: MachineMemory,
    options: { signal?: AbortSignal }
  ): Promise<HubModel[]> {
    this.engine.suggestions.look();
    const found = await this.hub.picks(machine, options);
    const known = this.engine.suggestions.known();
    const best = known.phase === "ready" ? known.best?.model.repo : undefined;
    const leads = ({ baseModel }: HubModel) => baseModel === best;
    return best ? [...found.filter(leads), ...found.filter((model) => !leads(model))] : found;
  }

  /** Names and logos of the makers the rows speak of. */
  makers(ids: readonly string[]): Promise<HubMaker[]> {
    return (this.hub.makers ?? hubMakers)(ids);
  }

  /** The versions in a repository; `measure` adds what each would need here, which takes seconds. */
  async repository(
    repo: string,
    options: { measure: boolean; signal?: AbortSignal }
  ): Promise<LocalRepositoryView> {
    const signal = options.signal ? { signal: options.signal } : {};
    const found = await this.hub.repository(repo, signal);
    const access = found.gated ? { ...signal, fetch: this.signedInFetch } : signal;
    const repository = { ...found, gated: !(await this.isOpen(found)) };
    const packed = readGgufRepository(repo, repository.files);
    const installed = await this.engine.installed(this.deps.settings(), repo);
    const view = repositoryView({
      repository,
      packed,
      installed: new Set(installed.map(({ id }) => id))
    });
    const sample = sampleOf(packed.versions);
    if (!options.measure || repository.gated || !sample) return view;
    const measured = await this.hub.measure(repo, repository.commit, sample, access);
    if (!measured) return view;
    const machine = await this.engine.suggestions.machine();
    return measuredView(view, packed, { sample, measured, machine });
  }

  /** Whether this user may fetch the files: the publisher of a gated repository decides. */
  private async isOpen({ repo, gated }: HubRepository): Promise<boolean> {
    return !gated || this.hub.opens(repo, { fetch: this.signedInFetch });
  }

  /** Fetches a version with what belongs to it. The files are looked up here, never taken from a client. */
  async download(repo: string, label: string): Promise<string> {
    const found = await this.hub.repository(repo);
    const { commit, gated, files } = found;
    if (!(await this.isOpen(found)))
      throw new HubError("gated", "The maker wants to be asked first");
    const { versions, projectors } = readGgufRepository(repo, files);
    const version = versions.find((candidate) => candidate.label === label);
    if (!version) throw new HubError("not-found", "The repository has no such version");
    const id = localModelId(repo, label);
    await this.engine.client.startDownload(ownModelsDir(this.deps.settings()), {
      id,
      repo,
      commit,
      files: [...projectors.slice(0, 1), ...version.files],
      ...(gated ? { gated } : {})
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

  /** Deletes what the engine has read and kept on disk; the next question reads it again. */
  clearSaved(): void {
    this.engine.states().clear();
  }

  /** Deletes an installed model of Mokun's own folder and takes it out of the chat menu. */
  async remove(id: string): Promise<void> {
    const settings = this.deps.settings();
    const models = await this.engine.models(settings);
    const model = models.find((candidate) => candidate.id === id);
    if (!model) return;
    await this.engine.client.unloaded(id);
    await removeModel(
      model,
      models.filter((other) => other !== model)
    );
    this.engine.states().forgetModel(model.file);
    await this.deps.withdraw(id);
    this.changed();
  }

  /** With the runtime: sees whether the engine starts here, and goes on with what was left unfinished. */
  async start(): Promise<void> {
    await this.account.load();
    const own = engineFileOf(this.deps.settings())?.found;
    if (own ? this.engine.available() : await this.engine.checked()) await this.followDownloads();
    else this.changed();
  }

  /** The engine's own last lines after a failed start. */
  log(): string {
    return this.engine.client.state().failure?.detail ?? "";
  }

  /** Follows the downloads of the folder in use and what is unfinished in those used before. */
  private async followDownloads(): Promise<void> {
    // An engine host is started only when there is something to follow.
    const dirs = modelRoots(this.deps.settings())
      .filter(({ kind, dir }) => (kind === "own" || kind === "folder") && hasDownloads(dir))
      .map(({ dir }) => dir);
    const watched = dirs.join("\0");
    if (this.watched === watched && this.engine.client.isConnected()) return;
    this.watched = watched;
    for (const dir of dirs) await this.engine.client.watchDownloads(dir);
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
      maker: makerOf(model.repo, model.header.baseModels),
      file: model.file,
      ...(model.version.quant ? { quant: model.version.quant } : {}),
      ...(model.version.bits ? { bits: model.version.bits } : {}),
      sizeBytes: model.version.size + (model.projector?.size ?? 0),
      images: model.projector !== undefined,
      source: model.root.kind,
      fit: fitOf(plan, trainedTokens),
      contextTokens: plan.contextTokens,
      memory: memoryOf(plan.need, line?.tableMiB ?? 0)
    };
  }
}
