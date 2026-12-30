/**
 * The expanded body of a tool row (`MessagePresentation.detail`), derived in
 * one place for every tool: labelled facts from the result's known keys, the
 * verbatim output of shell / search / MCP / browser reads, the whole failure
 * text and the pictures the step touched. A tool with nothing beyond what its
 * row already says gets no detail, so the row has no chevron.
 *
 * Callers: the default dual channel (live results), `fetchMessageDetails`
 * (the whole output of a cut one) and the restore-time backfill of older
 * sessions. Display data only — never model history.
 */

import { resolveEffectiveArtifactToolName } from "../../tools/artifact/artifact-actions.js";
import { toolDisplayCard } from "../../tools/builtin-tool-display.js";
import type { ToolDisplayCard } from "../../tools/definitions/tool-display-card.js";
import type { StepDetail } from "../../contracts/step-detail-types.js";
import { browserDetail, verifyDetail } from "./display-detail-browser.js";
import { cardDetail } from "./display-detail-card.js";
import { factsOfRecord } from "./display-detail-facts.js";
import { sealStepDetail } from "./display-detail-gate.js";
import { mcpDetailList, readableFields } from "./display-detail-list.js";
import { researchDetail, webSearchDetail, withPageRecords } from "./display-detail-web.js";
import { testRunDetail, testRunNeedsLook, testRunReport } from "./test-run-step.js";
import { readStepResult, type StepDetailInput } from "./display-step-result.js";
import { collectStepImages } from "./display-detail-images.js";
import {
  failureText,
  mcpOutput,
  plainTextOutput,
  recordOutput,
  searchOutput,
  shellOutput
} from "./display-detail-output.js";

/**
 * Default `output.preview` size: the row's expanded block is a glance, the whole
 * output comes from `fetchMessageDetails`. Matches the light wire's tool-text cap.
 * @provenance design
 */
export const STEP_DETAIL_PREVIEW_CHARS = 480;

export type { StepDetailInput } from "./display-step-result.js";

function isMcpTool(toolName: string): boolean {
  return toolName.startsWith("mcp_") || toolName === "call_mcp_tool";
}

/** Readable scalars of an MCP record that lists nothing: the default view is not empty. @provenance cap */
const MAX_MCP_RECORD_FACTS = 6;

function mcpDetail(
  body: string,
  record: Record<string, unknown> | null,
  previewChars: number
): StepDetail | undefined {
  const output = mcpOutput(body, record, previewChars);
  const list = mcpDetailList(body);
  const facts = !list && record ? readableFields(record, MAX_MCP_RECORD_FACTS) : [];
  if (!output && !list && facts.length === 0) return undefined;
  return {
    ...(facts.length > 0 ? { facts } : {}),
    ...(list ? { list } : {}),
    ...(output ? { output } : {})
  };
}

function ownedDetail(
  input: StepDetailInput,
  body: string,
  record: Record<string, unknown> | null,
  previewChars: number
): StepDetail | undefined {
  const { toolName, args } = input;
  if (toolName === "browser") return browserDetail(record, args, previewChars);
  if (toolName === "workspace_browser_verify") return verifyDetail(record, input.failed);
  if (toolName === "web_search") return webSearchDetail(body);
  if (toolName === "deep_research") return researchDetail(body);
  const output = searchOutput(body, previewChars);
  return output ? { output } : undefined;
}

function genericDetail(
  body: string,
  record: Record<string, unknown> | null,
  previewChars: number
): StepDetail | undefined {
  if (!record) {
    const output = plainTextOutput(body, previewChars);
    return output ? { output } : undefined;
  }
  const output = recordOutput(record, previewChars);
  const facts = factsOfRecord(record);
  // A lone path repeats what the row already names.
  const kept = facts.length === 1 && facts[0]?.labelPhrase?.key === "detail.path" ? [] : facts;
  const detail: StepDetail = {
    ...(kept.length > 0 ? { facts: kept } : {}),
    ...(output ? { output } : {})
  };
  return Object.keys(detail).length > 0 ? detail : undefined;
}

function successDetail(
  input: StepDetailInput,
  card: ToolDisplayCard | undefined,
  body: string,
  record: Record<string, unknown> | null,
  previewChars: number
): StepDetail | undefined {
  if (isMcpTool(input.toolName)) return mcpDetail(body, record, previewChars);
  if (card?.kind === "owned") return ownedDetail(input, body, record, previewChars);
  if (card?.kind === "program") {
    const output = shellOutput(input.toolName, body, record, input.args, previewChars);
    return output ? { output } : undefined;
  }
  if (card) return withPageRecords(input, record, cardDetail(card, body, record, previewChars));
  return genericDetail(body, record, previewChars);
}

/**
 * The detail of one result, or undefined when there is nothing to add.
 * `previewChars` bounds `output.preview`; pass `Infinity` for the whole output.
 */
export function deriveStepDetail(
  given: StepDetailInput,
  previewChars: number = STEP_DETAIL_PREVIEW_CHARS
): StepDetail | undefined {
  const toolName = resolveEffectiveArtifactToolName(given.toolName, given.args ?? {});
  const input = toolName === given.toolName ? given : { ...given, toolName };
  const result = readStepResult(input.output);
  if (!result) return undefined;
  const { body, record, refs } = result;
  const tests = testRunReport(input, result);
  if (tests && testRunNeedsLook(tests)) return testRunDetail(tests, body, input.args, previewChars);
  const card = toolDisplayCard(input.toolName);
  // A verify run keeps its verdict, checks and screenshot when it did not pass; a fields card
  // keeps its facts and findings, which matter most when the run failed.
  const ownsFailure = input.toolName === "workspace_browser_verify";
  const keepsBody = ownsFailure || card?.kind === "fields";
  const detail: StepDetail =
    input.failed && !keepsBody
      ? { failure: failureText(body, record) }
      : (successDetail(input, card, body, record, previewChars) ?? {});
  const checkSaysWhy = detail.checks?.some((check) => !check.passed && check.note) === true;
  if (input.failed && !detail.failure && !checkSaysWhy) detail.failure = failureText(body, record);
  if (!detail.failure) delete detail.failure;
  if (!input.failed || ownsFailure) {
    const images = collectStepImages({ toolName: input.toolName, args: input.args, record, refs });
    if (images.length > 0) detail.images = images;
    // A vision read has no text of its own: its body is the markers around the pictures.
    if (images.length > 0 && input.toolName === "workspace_read") delete detail.output;
  }
  const sealed = sealStepDetail(detail, card, previewChars);
  return Object.keys(sealed).length > 0 ? sealed : undefined;
}
