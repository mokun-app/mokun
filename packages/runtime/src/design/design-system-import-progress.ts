/**
 * What a design-system import is doing right now, as the client shows it
 * (`designSystemImportProgress` on the state snapshot, the same patch channel
 * as `folderIndexProgress`). Phases are ids from a closed set — the client
 * words them — and a source kind passes through a fixed plan of them, so
 * `step` / `steps` is the real position in the work, never a timer.
 * `fraction` is for a phase that counts something countable.
 */

export const DESIGN_IMPORT_PHASES = [
  "reading",
  "unpacking",
  "converting_figma",
  "converting_template",
  "rendering_layouts",
  "analyzing",
  "saving",
  "preview"
] as const;

export type DesignImportPhase = (typeof DESIGN_IMPORT_PHASES)[number];

export type DesignImportSourceKind = "folder" | "markdown" | "archive" | "figma" | "powerpoint";

export interface DesignSystemImportProgress {
  phase: DesignImportPhase;
  /** 1-based position of `phase` in this source's plan. */
  step: number;
  /** Phases this source passes through. */
  steps: number;
  /** Measured share of the phase done, 0…1; absent when the phase has nothing to count. */
  fraction?: number;
  /** The system's own title, from the phase after the source was read. */
  title?: string;
}

/** The phases only the source kind passes through, before the ones every import shares. */
const SOURCE_PHASES: Readonly<Record<DesignImportSourceKind, readonly DesignImportPhase[]>> = {
  folder: ["reading"],
  markdown: ["reading"],
  archive: ["unpacking"],
  figma: ["converting_figma"],
  powerpoint: ["converting_template", "rendering_layouts"]
};

/**
 * Resolution of a reported fraction: finer steps would only repeat the same picture.
 * @provenance design
 */
const FRACTION_STEPS = 100;

/** The importer's side: it says which source it found and which phase it is in. */
export interface DesignImportReporter {
  /** The source turned out to be this kind; its plan is known from here on. */
  source(kind: DesignImportSourceKind): void;
  phase(phase: DesignImportPhase, fraction?: number): void;
  /** The system's own title; it rides on the phases announced from here on. */
  title(title: string): void;
}

export const NO_IMPORT_REPORT: DesignImportReporter = {
  source: () => undefined,
  phase: () => undefined,
  title: () => undefined
};

/**
 * Turns the importer's calls into progress records. A phase the plan does not
 * hold (no preview step without a renderer) is not announced, and a record
 * identical to the last one is not repeated.
 */
export function createDesignImportReporter(
  emit: (progress: DesignSystemImportProgress) => void,
  options: { preview: boolean }
): DesignImportReporter {
  let plan: readonly DesignImportPhase[] | null = null;
  let title: string | undefined;
  let last: DesignSystemImportProgress | null = null;

  function announce(phase: DesignImportPhase, fraction?: number): void {
    const index = plan?.indexOf(phase) ?? -1;
    if (!plan || index < 0) return;
    const measured =
      fraction === undefined || !Number.isFinite(fraction)
        ? undefined
        : Math.floor(Math.min(1, Math.max(0, fraction)) * FRACTION_STEPS) / FRACTION_STEPS;
    const next: DesignSystemImportProgress = {
      phase,
      step: index + 1,
      steps: plan.length,
      ...(measured === undefined ? {} : { fraction: measured }),
      ...(title === undefined ? {} : { title })
    };
    if (
      last?.phase === next.phase &&
      last.fraction === next.fraction &&
      last.title === next.title
    ) {
      return;
    }
    last = next;
    emit(next);
  }

  return {
    source(kind) {
      plan = [
        ...SOURCE_PHASES[kind],
        "analyzing",
        "saving",
        ...(options.preview ? (["preview"] as const) : [])
      ];
    },
    phase: announce,
    title(value) {
      title = value;
    }
  };
}

/**
 * The one import in flight and its latest progress. A newer import takes
 * over; the older one's reports are dropped and its end leaves the newer
 * one's progress alone. `onChange` is the broadcast.
 */
export interface DesignImportProgressSlot {
  current(): DesignSystemImportProgress | null;
  run<T>(
    work: (report: DesignImportReporter) => Promise<T>,
    options: { preview: boolean }
  ): Promise<T>;
}

export function createDesignImportProgressSlot(onChange: () => void): DesignImportProgressSlot {
  let current: DesignSystemImportProgress | null = null;
  let owner: symbol | null = null;
  return {
    current: () => current,
    async run(work, options) {
      const mine = Symbol("design-import");
      owner = mine;
      const report = createDesignImportReporter((progress) => {
        if (owner !== mine) return;
        current = progress;
        onChange();
      }, options);
      try {
        return await work(report);
      } finally {
        if (owner === mine) {
          owner = null;
          current = null;
          onChange();
        }
      }
    }
  };
}
