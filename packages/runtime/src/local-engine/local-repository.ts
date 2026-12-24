/** What a repository on the hub holds for this computer: its versions and what each needs here. */

import {
  chooseVersion,
  judge,
  lineOfSibling,
  mainVersions,
  sensibleVersions,
  type Judgement,
  type Machine
} from "./choose-version.js";
import { localModelId, type GgufRepository, type GgufVersion } from "./gguf-files.js";
import type { HubRepository } from "./hub-library.js";
import type { MeasuredVersion } from "./hub-measure.js";
import { ownerOf } from "./hub-names.js";
import { fitOf, memoryOf } from "./local-library-rows.js";
import type { LocalRepositoryView, LocalVersionRow } from "./local-library-types.js";
import { AUTOMATIC_CONTEXT_TOKENS } from "./memory-plan.js";
import { modelTitle } from "./model-title.js";

export interface RepositoryFacts {
  repository: HubRepository;
  packed: GgufRepository;
  /** Ids of the versions that are on this computer. */
  installed: ReadonlySet<string>;
}

/** The version that is measured for all of them. */
export const sampleOf = (versions: readonly GgufVersion[]): GgufVersion | undefined =>
  sensibleVersions(versions)[0] ?? versions[0];

export function repositoryView({
  repository: { repo, gated },
  packed: { versions, projectors },
  installed
}: RepositoryFacts): LocalRepositoryView {
  const main = mainVersions(versions);
  return {
    repo,
    name: modelTitle(repo),
    packer: ownerOf(repo),
    gated,
    images: projectors.length > 0,
    versions: versions.map((version): LocalVersionRow => ({
      version: version.label,
      ...(version.quant ? { quant: version.quant } : {}),
      ...(version.bits ? { bits: version.bits } : {}),
      main: main.has(version),
      downloadBytes: version.size + (projectors[0]?.size ?? 0),
      installed: installed.has(localModelId(repo, version.label))
    }))
  };
}

/** Adds what each version needs here, worked out from the measured `sample`. */
export function measuredView(
  view: LocalRepositoryView,
  { versions, projectors }: GgufRepository,
  {
    sample,
    measured,
    machine
  }: { sample: GgufVersion; measured: MeasuredVersion; machine: Machine }
): LocalRepositoryView {
  const trainedTokens = measured.header.contextTokens ?? AUTOMATIC_CONTEXT_TOKENS;
  const projectorBytes = projectors[0]?.size ?? 0;
  const judged = new Map<GgufVersion, Judgement>();
  const needs = versions.map((version) => {
    const line = lineOfSibling(measured.line, sample.size, version.size);
    const judgement = judge(line, machine, { trainedTokens, projectorBytes });
    judged.set(version, judgement);
    return {
      fit: fitOf(judgement.plan, trainedTokens),
      memory: memoryOf(judgement.plan.need, line.tableMiB),
      contextTokens: judgement.plan.contextTokens,
      ...(judgement.quick ? {} : { slow: true as const })
    };
  });
  const choice = chooseVersion(versions, (version) => judged.get(version)!)?.version;
  const main = mainVersions(versions, choice);
  return {
    ...view,
    trainedTokens,
    ...(choice ? { recommended: choice.label } : {}),
    versions: view.versions.map((row, index) => ({
      ...row,
      ...needs[index]!,
      main: main.has(versions[index]!)
    }))
  };
}
