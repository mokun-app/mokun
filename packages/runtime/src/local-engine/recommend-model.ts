/**
 * The model Mokun suggests for this computer: the strongest one in public tests
 * that fits its memory and answers quickly enough. Everything is looked up and
 * measured when asked, so there is no list of recommended models to keep.
 */

import { ratedOpenModels, type RatedModel } from "../models/model-ratings.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  chooseVersion,
  judge,
  LEAST_BITS,
  quickEnough,
  lineOfSibling,
  sensibleVersions,
  type Machine,
  type VersionChoice
} from "./choose-version.js";
import { readGgufRepository, type GgufFile, type GgufVersion } from "./gguf-files.js";
import { ggufRepositoryOf, HubError, hubRepository, type HubModel } from "./hub-library.js";
import { glanceAtHubVersion, measureHubVersion, type MeasuredVersion } from "./hub-measure.js";
import { AUTOMATIC_CONTEXT_TOKENS, type MemoryLine } from "./memory-plan.js";

export interface ModelSuggestion extends VersionChoice {
  model: RatedModel;
  repo: string;
  commit: string;
  license?: string;
  projector?: GgufFile;
  line: MemoryLine;
  /** Everything that would be downloaded. */
  downloadBytes: number;
}

export interface SuggestDeps {
  rated?: () => RatedModel[];
  find?: (baseModel: string, options: { signal?: AbortSignal }) => Promise<HubModel | undefined>;
  repository?: typeof hubRepository;
  glance?: typeof glanceAtHubVersion;
  measure?: typeof measureHubVersion;
}

/** Models measured for one suggestion; behind the first ones on a slow computer all are slow.
 * @provenance cap */
const MAX_MEASURED = 8;
/** Repositories asked for side by side.
 * @provenance design */
const LANES = 4;
/** @provenance derived */
const BYTES_PER_MIB = 1024 * 1024;

/** Rated models good enough to suggest whose weights could fit here, strongest first. */
export function suitableModels(models: readonly RatedModel[], machine: Machine): RatedModel[] {
  return goodEnough(models).filter(({ parameters = 0 }) =>
    mayFit((parameters * LEAST_BITS) / 8, machine)
  );
}

/** Whether weights of that size could fit: up to half of them may be a table that stays on the disk. */
const mayFit = (bytes: number, machine: Machine) => fits(bytes / 2, machine, true);

const fits = (bytes: number, { budgetMiB, expertRoomMiB = 0 }: Machine, mixture: boolean) =>
  bytes <= (budgetMiB + (mixture ? expertRoomMiB : 0)) * BYTES_PER_MIB;

/** The better half: a weak model fails at tools, and then the cloud is the honest advice. */
function goodEnough(models: readonly RatedModel[]): RatedModel[] {
  return models.slice(0, Math.ceil(models.length / 2));
}

/** A model's files as they lie on the hub. */
interface PackedModel {
  model: RatedModel;
  repo: string;
  commit: string;
  license?: string;
  projector?: GgufFile;
  /** Those worth offering, the largest first. */
  versions: GgufVersion[];
  /** Whether it may be quick here; the measurement decides. */
  hopeful: boolean;
}

const sizeOf = ({ projector }: PackedModel, version: GgufVersion) =>
  version.size + (projector?.size ?? 0);

export class ModelAdvisor {
  private readonly deps: Required<SuggestDeps>;
  /** Fetching a header takes seconds, and the smaller suggestion looks at the same models again. */
  private readonly measured = new Map<string, MeasuredVersion | null>();

  constructor(deps: SuggestDeps = {}) {
    this.deps = {
      rated: deps.rated ?? ratedOpenModels,
      find: deps.find ?? ggufRepositoryOf,
      repository: deps.repository ?? hubRepository,
      glance: deps.glance ?? glanceAtHubVersion,
      measure: deps.measure ?? measureHubVersion
    };
  }

  /** The suggestion; undefined when nothing good enough fits. */
  best(machine: Machine, signal?: AbortSignal): Promise<ModelSuggestion | undefined> {
    return this.suggest(machine, Infinity, signal);
  }

  /** For a slow line or a full disk: at most half the download of `best`. */
  smaller(
    best: ModelSuggestion,
    machine: Machine,
    signal?: AbortSignal
  ): Promise<ModelSuggestion | undefined> {
    return this.suggest(machine, best.downloadBytes / 2, signal);
  }

  /** The first quick one in order of strength, else the first that fits. */
  private async suggest(
    machine: Machine,
    mostBytes: number,
    signal: AbortSignal | undefined
  ): Promise<ModelSuggestion | undefined> {
    const candidates = suitableModels(this.deps.rated(), machine);
    const slow: PackedModel[] = [];
    let measured = 0;
    for (let at = 0; at < candidates.length && measured < MAX_MEASURED; at += LANES) {
      const group = candidates.slice(at, at + LANES);
      const packed = await Promise.all(
        group.map((model) => this.packed(model, machine, mostBytes, signal))
      );
      for (const model of packed.filter((found) => found !== undefined)) {
        const choice = model.hopeful ? await this.choose(model, machine, signal) : undefined;
        if (model.hopeful) measured += 1;
        const quick = choice?.quick ? await this.settle(model, machine, signal) : undefined;
        if (quick) return quick;
        slow.push(model);
      }
    }
    for (const model of slow.slice(0, MAX_MEASURED)) {
      const suggestion = await this.settle(model, machine, signal);
      if (suggestion) return suggestion;
    }
    return undefined;
  }

  /** Where the model can be had and in which versions; undefined when nowhere or when all are too large. */
  private async packed(
    model: RatedModel,
    machine: Machine,
    mostBytes: number,
    signal: AbortSignal | undefined
  ): Promise<PackedModel | undefined> {
    const options = signal ? { signal } : {};
    try {
      const found = await this.deps.find(model.repo, options);
      if (!found) return undefined;
      const { repo, commit, files } = await this.deps.repository(found.repo, options);
      const { versions, projectors } = readGgufRepository(repo, files);
      const [projector] = model.images ? projectors : [];
      const packed: PackedModel = {
        model,
        repo,
        commit,
        ...(found.license ? { license: found.license } : {}),
        ...(projector ? { projector } : {}),
        versions: sensibleVersions(versions),
        hopeful: true
      };
      packed.versions = packed.versions.filter((version) => sizeOf(packed, version) <= mostBytes);
      const smallest = packed.versions.at(-1);
      if (!smallest || !mayFit(smallest.size, machine)) return undefined;
      const glance = await this.deps.glance(repo, commit, smallest, options);
      if (!glance || (!glance.table && !fits(smallest.size, machine, glance.mixture)))
        return undefined;
      const onCard = machine.expertRoomMiB !== undefined;
      packed.hopeful =
        glance.mixture || glance.table || onCard || quickEnough(smallest.size, machine);
      return packed;
    } catch (error) {
      signal?.throwIfAborted();
      // Without the hub there is nothing to suggest; one repository gone is no reason to stop.
      if (!(error instanceof HubError) || !["not-found", "gated"].includes(error.code)) throw error;
      noteSuppressedError("recommend-model.packed", error, "probe");
      return undefined;
    }
  }

  private async measure(
    { repo, commit }: PackedModel,
    version: GgufVersion,
    signal: AbortSignal | undefined
  ): Promise<MeasuredVersion | null> {
    const key = `${repo}@${commit}:${version.label}`;
    const known = this.measured.get(key);
    if (known !== undefined) return known;
    const measured = await this.deps.measure(repo, commit, version, signal ? { signal } : {});
    this.measured.set(key, measured);
    return measured;
  }

  /** Measures one version and reckons from it what the others need. */
  private async choose(
    packed: PackedModel,
    machine: Machine,
    signal: AbortSignal | undefined
  ): Promise<(VersionChoice & { line: MemoryLine }) | undefined> {
    const [largest] = packed.versions;
    const first = largest && (await this.measure(packed, largest, signal));
    if (!first) return undefined;
    const lineOf = (version: GgufVersion) =>
      this.measured.get(`${packed.repo}@${packed.commit}:${version.label}`)?.line ??
      lineOfSibling(first.line, largest.size, version.size);
    const choice = chooseVersion(packed.versions, (version) =>
      judge(lineOf(version), machine, {
        trainedTokens: first.header.contextTokens ?? AUTOMATIC_CONTEXT_TOKENS,
        projectorBytes: packed.projector?.size ?? 0
      })
    );
    return choice && { ...choice, line: lineOf(choice.version) };
  }

  /** Measures the chosen version itself, and chooses again while that changes the choice. */
  private async settle(
    packed: PackedModel,
    machine: Machine,
    signal: AbortSignal | undefined
  ): Promise<ModelSuggestion | undefined> {
    for (let round = 0; round <= packed.versions.length; round += 1) {
      const choice = await this.choose(packed, machine, signal);
      if (!choice) return undefined;
      const known = this.measured.size;
      if (!(await this.measure(packed, choice.version, signal))) return undefined;
      if (this.measured.size > known) continue;
      const { versions: _versions, ...from } = packed;
      return { ...from, ...choice, downloadBytes: sizeOf(packed, choice.version) };
    }
    return undefined;
  }
}
