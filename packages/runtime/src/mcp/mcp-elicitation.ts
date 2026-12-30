/**
 * Map MCP `elicitation/create` onto Mokun's existing HITL pause
 * (`pendingUserInput`). Sequential steps — one schema property per step —
 * reuse the ask-user bar instead of minting a second questionnaire plane.
 */
import { randomUUID } from "node:crypto";
import type { ElicitRequest, ElicitResult } from "@modelcontextprotocol/client";
import type { NormalizedUserInputStep, UserInputStepKind } from "../tools/user-input-request.js";
import type { McpToolBridge } from "./mcp-tool-bridge.js";
import { currentShellTaskOwner } from "../tools/shell/shell-task-owner.js";
import { asRecord } from "../utils/unknown-record.js";
import { phrase, renderBasePhrase, textPhrase } from "../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import type { UserInputStepPhrases } from "../contracts/user-input-request.js";
import {
  phrasedQuestion,
  type PhrasedQuestionFields
} from "../display-catalog/user-input-phrases.js";

const MAX_ELICIT_STEPS = 8; // @provenance cap
const MAX_QUESTION_CHARS = 1_000; // @provenance cap
const MAX_ENUM_OPTIONS = 12; // @provenance cap

export interface UserInputParkRequest {
  id: string;
  steps: Array<{
    id: string;
    kind?: string;
    question: string;
    reason?: string;
    options: Array<{ id: string; label: string; description?: string }>;
    allowFreeform: boolean;
    placeholder?: string;
    tree?: unknown;
    allowFiles?: boolean;
    allowDirectories?: boolean;
    formFields?: unknown;
    phrases?: UserInputStepPhrases;
  }>;
}

export interface UserInputParkAnswer {
  stepId: string;
  answer: string;
  optionId?: string;
}

export type ParkUserInput = (
  request: UserInputParkRequest
) => Promise<{ answers: UserInputParkAnswer[] } | null>;

type PrimitiveProperty = {
  type?: string;
  title?: string;
  description?: string;
  enum?: unknown[];
  enumNames?: unknown[];
};

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

type ElicitParams = ElicitRequest["params"];

function isUrlElicitation(params: ElicitParams): params is Extract<ElicitParams, { mode: "url" }> {
  return "mode" in params && params.mode === "url";
}

function formSchema(params: ElicitParams): Record<string, unknown> | undefined {
  if (isUrlElicitation(params)) return undefined;
  return asRecord(params.requestedSchema);
}

export function elicitationToUserInputSteps(
  params: ElicitParams,
  serverId?: string
): NormalizedUserInputStep[] {
  // The server's message, titles and enum names are its data, shown as is.
  const serverMessage =
    typeof params.message === "string" && params.message.trim()
      ? textPhrase(params.message.trim())
      : phrase("ask.mcp.needs_decision");
  const message =
    serverId && serverId.trim()
      ? phrase("ask.mcp.from_server", { server: serverId.trim(), message: serverMessage })
      : serverMessage;

  if (isUrlElicitation(params)) {
    const url = typeof params.url === "string" ? params.url : "";
    return [
      confirmStep(url ? phrase("ask.layout.paragraphs", { first: message, rest: url }) : message)
    ];
  }

  const schema = formSchema(params);
  const properties = asRecord(schema?.properties) ?? {};
  const required = new Set(stringList(schema?.required));
  const keys = Object.keys(properties).slice(0, MAX_ELICIT_STEPS);

  if (keys.length === 0) return [confirmStep(message)];

  return keys.map((key, index) => {
    const prop = asRecord(properties[key]) as PrimitiveProperty | undefined;
    const title = textPhrase(
      (typeof prop?.title === "string" && prop.title.trim()) ||
        (typeof prop?.description === "string" && prop.description.trim()) ||
        key
    );
    const question =
      index === 0
        ? phrase("ask.layout.paragraphs", { first: message, rest: title })
        : required.has(key)
          ? phrase("ask.mcp.required", { title })
          : title;
    return propertyToStep(key, prop, question);
  });
}

/** A question capped at the length the GUI shows (a cut one keeps its base text). */
function capped(fields: PhrasedQuestionFields): PhrasedQuestionFields {
  return fields.question.length <= MAX_QUESTION_CHARS
    ? fields
    : { ...fields, question: fields.question.slice(0, MAX_QUESTION_CHARS) };
}

function confirmStep(question: DisplayPhrase): NormalizedUserInputStep {
  return {
    id: "confirm",
    kind: "choice",
    ...capped(
      phrasedQuestion({
        question,
        options: [
          { id: "accept", label: phrase("ask.mcp.continue") },
          { id: "decline", label: phrase("ask.mcp.decline") }
        ]
      })
    ),
    allowFreeform: false
  };
}

function propertyToStep(
  id: string,
  prop: PrimitiveProperty | undefined,
  question: DisplayPhrase
): NormalizedUserInputStep {
  const enumValues = stringList(prop?.enum).slice(0, MAX_ENUM_OPTIONS);
  const enumNames = stringList(prop?.enumNames);
  if (enumValues.length > 0) {
    return {
      id,
      kind: "choice",
      ...capped(
        phrasedQuestion({
          question,
          options: enumValues.map((value, index) => ({
            id: value,
            label: enumNames[index] || value
          }))
        })
      ),
      allowFreeform: false
    };
  }
  if (prop?.type === "boolean") {
    return {
      id,
      kind: "choice",
      ...capped(
        phrasedQuestion({
          question,
          options: [
            { id: "true", label: phrase("ask.mcp.yes") },
            { id: "false", label: phrase("ask.mcp.no") }
          ]
        })
      ),
      allowFreeform: false
    };
  }
  const kind: UserInputStepKind = "text";
  const numeric = prop?.type === "number" || prop?.type === "integer";
  return {
    id,
    kind,
    ...capped(
      phrasedQuestion({
        question,
        ...(numeric ? { placeholder: phrase("ask.mcp.number") } : {})
      })
    ),
    allowFreeform: true
  };
}

export function userInputAnswersToElicitResult(
  answers: UserInputParkAnswer[] | null,
  params: ElicitParams
): ElicitResult {
  if (!answers) return { action: "cancel" };

  if (isUrlElicitation(params)) {
    const first = answers[0];
    if (isDecline(first)) return { action: "decline" };
    return { action: "accept", content: {} };
  }

  const schema = formSchema(params);
  const properties = asRecord(schema?.properties) ?? {};
  const keys = Object.keys(properties);

  if (keys.length === 0) {
    const first = answers[0];
    if (isDecline(first)) return { action: "decline" };
    return { action: "accept", content: {} };
  }

  const content: Record<string, string | number | boolean> = {};
  for (const answer of answers) {
    const prop = asRecord(properties[answer.stepId]) as PrimitiveProperty | undefined;
    content[answer.stepId] = coerceElicitValue(answer, prop);
  }
  return { action: "accept", content };
}

/** Clients answer by option id; a bare answer is the base label (older clients). */
function isDecline(answer: UserInputParkAnswer | undefined): boolean {
  return (
    answer?.optionId === "decline" || answer?.answer === renderBasePhrase(phrase("ask.mcp.decline"))
  );
}

function coerceElicitValue(
  answer: UserInputParkAnswer,
  prop: PrimitiveProperty | undefined
): string | number | boolean {
  const raw = answer.optionId || answer.answer;
  if (prop?.type === "boolean") {
    return (
      raw === "true" || raw.toLowerCase() === renderBasePhrase(phrase("ask.mcp.yes")).toLowerCase()
    );
  }
  if (prop?.type === "integer") {
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (prop?.type === "number") {
    const parsed = Number.parseFloat(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return raw;
}

/**
 * The conversation an MCP server's input request belongs to. Several chats
 * share one MCP stack, and a legacy `elicitation/create` names no call:
 *  1. inside the run (a 2026 `input_required` result is fulfilled within the
 *     tool call's own async chain) the run owner names the chat exactly;
 *  2. else, while exactly one chat has a call open on that server, it is that
 *     chat's (input requests only arrive during a call);
 *  3. else (several chats calling the same server) undefined — the host asks
 *     in the chat in front of the user.
 */
export function resolveElicitationConversation(input: {
  ambientSessionId: string | undefined;
  callingSessionIds: readonly string[];
}): string | undefined {
  if (input.ambientSessionId) return input.ambientSessionId;
  return input.callingSessionIds.length === 1 ? input.callingSessionIds[0] : undefined;
}

/** {@link resolveElicitationConversation} for a live request from `serverId` on `bridge`. */
export function elicitationConversationFor(
  bridge: Pick<McpToolBridge, "conversationsCalling">,
  serverId: string
): string | undefined {
  return resolveElicitationConversation({
    ambientSessionId: currentShellTaskOwner()?.sessionId,
    callingSessionIds: bridge.conversationsCalling(serverId)
  });
}

export async function elicitViaParkedUserInput(
  park: ParkUserInput,
  params: ElicitRequest["params"],
  options?: { serverId?: string }
): Promise<ElicitResult> {
  const steps = elicitationToUserInputSteps(params, options?.serverId);
  const resolution = await park({
    id: randomUUID(),
    steps
  });
  return userInputAnswersToElicitResult(resolution?.answers ?? null, params);
}
