import { latinEquivalentCutIndex, latinEquivalentLength } from "../../utils/text-segmentation.js";
import { access } from "node:fs/promises";
import path from "node:path";

import { neutralizeControlMarkers } from "../../utils/control-marker-neutralizer.js";
import { outcomeHeader, type SubAgentResultOutcome } from "./sub-agent-partial.js";
import { isPathInsideRoot } from "../../utils/path-inside-root.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

interface SubAgentResultCapsule {
  status?: string | undefined;
  summary?: string | undefined;
  files_changed?: string[];
  tests_run?: string[];
  risks?: string[];
  next_steps?: string[];
}

/** Report body kept in parent history (the report was already capped at run end). */
export const REPORT_BODY_CHARS = 12_000;
const CAPSULE_BLOCK_RE = /```(?:sub_agent_result|json)\s*[\s\S]*?```/i;
/** The capsule as it streams, its fence not closed yet. */
const OPEN_CAPSULE_RE = /\n*`{3}sub_agent_result[\s\S]*$/i;

export class SubAgentResultCompactor {
  /**
   * Parent-history form of a sub-agent report: the harness header (outcome,
   * id, type, observed writes), the report prose the sub-agent wrote for the
   * main agent, and the result capsule rendered as short lists. Only
   * `capsule.files_changed` is listed as claimed files — free prose
   * mentions are never booked as workspace mutations.
   */
  compact(fullResult: string, outcome: SubAgentResultOutcome = "completed"): string {
    const lines = fullResult.split("\n");
    const hasHeader = lines[0]?.startsWith("[sub-agent ") === true;
    // Several reports handed over as one may start with a note instead.
    const header = hasHeader ? lines[0]! : outcomeHeader(outcome);
    // The body is the sub-agent model's words: it reaches the parent as a tool
    // result or a system notice, so a marker inside it must not read as the app.
    const bodyText = neutralizeControlMarkers((hasHeader ? lines.slice(1) : lines).join("\n"));
    const capsule = this.extractCapsule(bodyText);
    const prose = bodyText.replace(CAPSULE_BLOCK_RE, "").trim();
    const parts: string[] = [header];
    const writtenLine = lines[1]?.startsWith("Files written:") ? lines[1] : undefined;
    if (writtenLine) parts.push(writtenLine);
    const body = writtenLine ? prose.replace(writtenLine, "").trim() : prose;
    if (body) {
      parts.push("");
      parts.push(
        latinEquivalentLength(body) > REPORT_BODY_CHARS
          ? `${body.slice(0, latinEquivalentCutIndex(body, REPORT_BODY_CHARS))}\n…[report truncated]`
          : body
      );
    }
    const filesChanged = [...(capsule?.files_changed ?? [])].filter(
      (filePath, index, all) => filePath.length > 0 && all.indexOf(filePath) === index
    );
    if (filesChanged.length > 0) {
      parts.push("");
      parts.push(`Files created/modified (${filesChanged.length}):`);
      for (const file of filesChanged) parts.push(`  - \`${file}\``);
    }
    this.appendList(parts, "Tests/checks run:", capsule?.tests_run);
    this.appendList(parts, "Risks:", capsule?.risks);
    this.appendList(parts, "Next steps:", capsule?.next_steps);
    return parts.join("\n");
  }

  /**
   * Files the sub-agent CLAIMS it changed: its capsule's `files_changed` only
   * Report prose, reading lists and next steps are never claims — they
   * would book read-only mentions as workspace mutations.
   */
  claimedFiles(fullResult: string): string[] {
    const files = this.extractCapsule(fullResult)?.files_changed ?? [];
    return files.filter((file, index) => file.trim().length > 0 && files.indexOf(file) === index);
  }

  private extractCapsule(text: string): SubAgentResultCapsule | undefined {
    const match = text.match(/```(?:sub_agent_result|json)\s*([\s\S]*?)```/i);
    if (!match?.[1]) return undefined;
    try {
      const parsed = JSON.parse(match[1]) as Record<string, unknown>;
      return {
        status: typeof parsed.status === "string" ? parsed.status : undefined,
        summary: typeof parsed.summary === "string" ? parsed.summary : undefined,
        files_changed: this.asStringArray(parsed.files_changed),
        tests_run: this.asStringArray(parsed.tests_run),
        risks: this.asStringArray(parsed.risks),
        next_steps: this.asStringArray(parsed.next_steps)
      };
    } catch (error) {
      noteSuppressedError("sub-agent-results.extractCapsule", error, "probe");
      return undefined;
    }
  }

  private appendList(parts: string[], label: string, values: string[] | undefined): void {
    if (!values || values.length === 0) return;
    parts.push("");
    parts.push(label);
    for (const value of values) {
      parts.push(`  - ${value.slice(0, 200)}`);
    }
  }

  private asStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is string => typeof item === "string" && item.length > 0);
  }
}

/** A claimed file counts only inside the workspace: `../x` or an absolute path elsewhere is never booked as the run's write. */
export async function verifyFilesExist(
  workspaceRoot: string,
  files: Set<string>
): Promise<{ missing: string[] }> {
  const missing: string[] = [];
  const root = path.resolve(workspaceRoot);
  for (const file of files) {
    const fullPath = path.resolve(root, file);
    if (!isPathInsideRoot(root, fullPath)) {
      missing.push(file);
      continue;
    }
    try {
      await access(fullPath);
    } catch {
      missing.push(file);
    }
  }
  return { missing };
}

/**
 * The report as a person reads it. The header is written for the main agent; clients have the
 * run's name, type and outcome as fields.
 */
export function readableReport(fullResult: string, outcome: SubAgentResultOutcome): string {
  const [, ...body] = new SubAgentResultCompactor().compact(fullResult, outcome).split("\n");
  return body.join("\n").trim();
}

/** An agent's closing message as it streams: its prose, without the capsule meant for the main agent. */
export function withoutStreamingCapsule(text: string): string {
  return text.replace(OPEN_CAPSULE_RE, "");
}
