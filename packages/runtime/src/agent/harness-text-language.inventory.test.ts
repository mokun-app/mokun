import { describe, expect, it } from "vitest";

import { compactToolDefinitions } from "../tools/compact-tool-schemas.js";
import {
  ARTIFACT_CRAFT_FAMILIES,
  getArtifactCraftDoctrine
} from "../design/artifact-craft-policy.js";
import { detectTextLanguage } from "../utils/chat-language-quality.js";
import { buildSystemPrompt } from "./prompts/system-prompts.js";
import { createSubAgentToolDescriptors } from "./spawn-sub-agent-tool.js";
import { getStaticSubAgentPrompt } from "./sub-agent/prompts.js";
import { EXTRACTION_FEW_SHOTS } from "../memory/extraction-recipe.js";
import { BUILTIN_TOOLS } from "../tools/agent-tools.js";

/**
 * AGENTS.md "One harness for every language": the harness speaks one language
 * to the model, and the user's message decides the reply. An example written
 * in another language is not neutral — German example files in the tool cards
 * and a German worked example in the dashboard craft turned English design
 * briefs into German pages and answers (D7, 2026-10-09, Qwen3.6-35B-A3B).
 */
function stringsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (!value || typeof value !== "object") return [];
  return Object.values(value).flatMap(stringsOf);
}

const MODEL_FACING_TEXT: Array<[string, string]> = [
  ...stringsOf(BUILTIN_TOOLS).map((text): [string, string] => ["builtin tool", text]),
  ...stringsOf(compactToolDefinitions(BUILTIN_TOOLS)).map((text): [string, string] => [
    "compact tool card",
    text
  ]),
  ...stringsOf(createSubAgentToolDescriptors()).map((text): [string, string] => [
    "sub-agent tool",
    text
  ]),
  [
    "chat system prompt",
    buildSystemPrompt({ workspaceSummary: "[MOKUN_CHAT_MODE]", cavemanLevel: "off" })
  ],
  [
    "code system prompt",
    buildSystemPrompt({ workspaceSummary: "root: /tmp/p", cavemanLevel: "off" })
  ],
  ["explore sub-agent prompt", getStaticSubAgentPrompt("explore", 50)],
  ["general sub-agent prompt", getStaticSubAgentPrompt("general", 50)],
  ...ARTIFACT_CRAFT_FAMILIES.map((family): [string, string] => [
    `${family} craft`,
    getArtifactCraftDoctrine(family)
  ]),
  ["memory extraction few-shots", EXTRACTION_FEW_SHOTS]
];

/** Quoted example values whose language the detector can tell and is not English. */
function foreignQuotedExamples(text: string): string[] {
  return [...text.matchAll(/"([^"\n]{2,})"|“([^”\n]{2,})”|'([^'\n]{2,})'/gu)]
    .map((match) => match[1] ?? match[2] ?? match[3] ?? "")
    .filter((quoted) => {
      const language = detectTextLanguage(quoted);
      return language !== undefined && language !== "en";
    });
}

/**
 * Example document names the model reads in tool cards and doctrine. File
 * names carry too few words for the detector, so they are pinned: a new
 * example name is added here on purpose, in English.
 */
const EXAMPLE_DOCUMENT_NAMES = [
  "2025.pdf",
  "Appendix.pdf",
  "Budget.xlsx",
  "Contract.docx",
  "Deck.pptx",
  "Licenses.xlsx",
  "Report.pdf",
  "Scan.pdf",
  "brief.pptx",
  "costs.xlsx",
  "data.csv",
  "export.xlsx",
  "price-list.docx"
];

describe("harness text language inventory", () => {
  it("finds quoted examples in another language (the check has teeth)", () => {
    expect(
      foreignQuotedExamples(
        '{"title":"Tarif B ist für 3.500 kWh am günstigsten"} · {"copy":"Le tarif B est le moins cher pour la maison"}'
      )
    ).toHaveLength(2);
    expect(foreignQuotedExamples('{"title":"Tariff B is cheapest at 3,500 kWh"}')).toEqual([]);
  });

  it("writes every quoted example in model-facing text in English", () => {
    const offenders = MODEL_FACING_TEXT.flatMap(([where, text]) =>
      foreignQuotedExamples(text).map((quoted) => `${where}: ${quoted}`)
    );
    expect(offenders).toEqual([]);
  });

  it("names only the pinned English example documents", () => {
    const names = new Set<string>();
    for (const [, text] of MODEL_FACING_TEXT) {
      for (const match of text.matchAll(/[\p{L}\p{N}_-]+\.(?:xlsx|csv|pdf|docx|pptx)\b/gu)) {
        names.add(match[0]);
      }
    }
    expect([...names].sort()).toEqual(EXAMPLE_DOCUMENT_NAMES);
  });
});
