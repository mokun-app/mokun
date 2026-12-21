import type { ResultRendering } from "../../models/model-runtime-profile.js";
import { NOT_EXECUTED_CODE } from "./compatibility-shim.js";
import { isLossNote, noteSaying } from "./normalization-kinds.js";
import type {
  AirlockInputReport,
  FidelityReport,
  HarnessAnswer,
  OutcomeNote,
  ToolOutcome
} from "./types.js";

/** The head of every harness line the model reads about a call's outcome; never user text. */
export const TOOL_OUTCOME_HEAD = "[TOOL OUTCOME]";

function renderFields(fields: Record<string, string | number> | undefined): string {
  return Object.entries(fields ?? {})
    .map(([key, value]) => ` ${key}=${typeof value === "number" ? value : JSON.stringify(value)}`)
    .join("");
}

/** The one writer of a head for a call the harness answered itself (`not_run`). */
export function renderHarnessAnswer(answer: HarnessAnswer): string {
  const head = `${TOOL_OUTCOME_HEAD} status=${answer.status} code=${answer.code}${renderFields(answer.fields)}`;
  return answer.body ? `${head}\n${answer.body}` : head;
}

type NoteFields = Record<string, string | number>;

/** What the model should know about a note; the note's fields carry the data. */
const NOTE_SAYING: Readonly<Record<string, (fields: NoteFields) => string | undefined>> = {
  host_upgrade: () =>
    "The path already existed: the host wrote your content as a full-file overwrite (no workspace_replace needed).",
  skill_output_tmp_write: ({ path, target }) =>
    `A full HTML deliverable was written to \`${path}\` — \`tmp/\` is scratch only, not the build input.\n` +
    `NEXT: \`workspace_create\` the same content at the source path SKILL.md names (e.g. \`${target}\`), then run the skill build step from the package root.\n` +
    'Shell: use `"$MOKUN_SKILL_OUTPUT"/<file>` (quoted: the path holds spaces) — workspace tools keep the `skill_output/...` path.\n' +
    "Do NOT run `find` across $HOME — use `workspace_ls skill_output` or `workspace_read`.",
  path_redirected: ({ from, to, via }) => {
    if (via === "project-library") {
      return `\`${from}\` is a file this chat kept in the project. Wrote \`${to}\` — its place in the project library; keep editing it there.`;
    }
    if (via === "name-taken") {
      return `\`${from}\` already exists and was not written by Mokun — kept it and wrote \`${to}\` instead.`;
    }
    if (via === "working-folder") {
      return `Wrote \`${to}\` in this chat's working folder instead of \`${from}\`. Keep new files inside the working folder unless the user asks for a Mokun artifact under artifacts/.`;
    }
    return (
      "Durable chat outputs must live under `artifacts/`. " +
      `Wrote \`${to}\` instead of \`${from}\` — mention the artifacts path (not the workspace-root folder). ` +
      "Do not recreate or move the file outside `artifacts/` — that is where the user sees it; Mokun remaps off-scope creates automatically."
    );
  }
};

function renderNote(note: OutcomeNote): string {
  const head = `${TOOL_OUTCOME_HEAD} status=ok note=${note.code}${renderFields(note.fields)}`;
  const saying = NOTE_SAYING[note.code]?.(note.fields ?? {});
  return saying ? `${head}\n${saying}` : head;
}

/**
 * Model-facing rendering of a tool outcome. The raw output stays
 * authoritative for post-effects and machine parsing; this suffix is what the
 * model reads, so a narrowed or coerced result can never pose as a clean
 * success. Compact rendering keeps wire cost low for local models; full
 * rendering carries the whole fidelity report.
 */
export function renderModelContent(
  rawContent: string,
  outcome: ToolOutcome,
  input: AirlockInputReport,
  rendering: ResultRendering
): string {
  // The refusal text already says what to do; a code line beside it adds nothing.
  if (outcome.status === "error" && outcome.error.code === NOT_EXECUTED_CODE) return rawContent;
  if (outcome.status === "error") {
    const retryable = outcome.error.retryable ? " retryable=true" : "";
    return `${rawContent}\n\n${TOOL_OUTCOME_HEAD} status=error code=${outcome.error.code}${retryable}`;
  }
  const said = [
    ...new Set(input.normalizations.flatMap((note) => noteSaying(note) ?? [])),
    ...(outcome.notes ?? []).map(renderNote)
  ];
  const lost = input.normalizations.filter(isLossNote);
  if (outcome.status === "ok_partial") {
    return [rawContent, renderFidelity(outcome.fidelity, rendering), ...said].join("\n\n");
  }
  if (lost.length === 0 && said.length === 0) return rawContent;
  const lines: string[] = [];
  if (lost.length > 0) {
    const canonical =
      rendering === "full" && input.canonicalArguments && input.canonicalArguments.length <= 600
        ? `\ncanonical_arguments: ${input.canonicalArguments}`
        : "";
    lines.push(
      `${TOOL_OUTCOME_HEAD} status=ok args_normalized=${lost.join(",")}${canonical}\nThe canonical form was executed; emit arguments in that shape next time.`
    );
  }
  return [rawContent, ...lines, ...said].join("\n\n");
}

function renderFidelity(report: FidelityReport, rendering: ResultRendering): string {
  // Only a note that declares loss is shown; how the call was read is not.
  const fidelity = { ...report, normalizations: report.normalizations.filter(isLossNote) };
  if (rendering === "full") {
    return `${TOOL_OUTCOME_HEAD} status=ok_partial\n${JSON.stringify({ fidelity }, null, 2)}`;
  }
  const units = [
    ...new Set([...Object.keys(fidelity.requested), ...Object.keys(fidelity.delivered)])
  ];
  const counts = units
    .map((unit) => {
      const requested = fidelity.requested[unit] ?? fidelity.delivered[unit] ?? 0;
      const delivered = fidelity.delivered[unit] ?? requested;
      return `${unit}=${delivered}/${requested}`;
    })
    .join(" ");
  const lines = [`${TOOL_OUTCOME_HEAD} status=ok_partial delivered/requested ${counts}`.trimEnd()];
  for (const item of fidelity.dropped) {
    lines.push(`- dropped ${item.what}: ${item.why} → ${item.remedy}`);
  }
  if (fidelity.normalizations.length > 0) {
    lines.push(`- args_normalized: ${fidelity.normalizations.join(",")}`);
  }
  const narrowed = units.some(
    (unit) => (fidelity.delivered[unit] ?? Infinity) < (fidelity.requested[unit] ?? 0)
  );
  if (narrowed || fidelity.dropped.length > 0) {
    lines.push(
      "Treat the missing units as NOT delivered — fix and re-send before building on this result."
    );
  }
  return lines.join("\n");
}
