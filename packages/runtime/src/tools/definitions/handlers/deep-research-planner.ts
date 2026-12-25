/**
 * The deep-research planner's side: the plan and gap prompts, the reply
 * grammars, and the parsing of what the planner answers.
 */

import { parseJsonLenient } from "../../../agent/dialect/json-repair.js";
import type { ResearchPlanner } from "../../web/web-digest.js";

const PLAN_SYSTEM_PROMPT = `You plan web research, in depth. /no_think Do not reason at length.
Given a research topic and today's date, plan focused search queries that attack the topic from genuinely different angles: core facts; primary/official sources and the subject's OWN sites, profiles, or filings; comparisons and alternatives; recency and news (use the current year, never an outdated one); criticism, risks, or controversy. Prefer specific over generic phrasings. Write the queries in the topic's language; when that is not English, make one or two of them English to reach international and primary sources.
The topic is an assistant's paraphrase; when the user's request is given, it is the authority. If the topic adds assumptions the request does not make (a time span, place, definition, list of names) or could use a term differently than authoritative sources do, do not build on them.
Match the kind of sources to the request: scholarly work (papers, theses, citations) needs journals, books and university repositories; products need specifications and independent tests; current events need news.
Reply with ONLY one JSON object, keys in this order:
- "user_terms": every name or term of the user's request that the topic changes, guesses at or leaves out — a misspelled or unfamiliar name included — each {"term": the user's exact spelling, "query": a search query that contains it}; [] when the topic keeps every term of the request or no request is given
- "queries": 4-5 search queries (strings)
No prose.`;

const GAP_SYSTEM_PROMPT = `You review deep-research coverage and push it further. /no_think Do not reason at length.
Given the user's request (when known), a research topic, today's date, the queries already run and the findings collected so far, decide whether important aspects are still under-covered — including angles the first pass missed (primary/official sources, the subject's own projects or sites, named people/products/entities discovered in the findings, dates, numbers, recent developments, criticism).
Preserve every proper noun from the user's request exactly. A name only the topic adds is the assistant's assumption: keep it only where the findings confirm it. Never treat similar-looking names as aliases or substitute a different person, company, or product.
Check the framing: the topic is an assistant's paraphrase. If the user's request or the findings show it rests on a wrong assumption (sources place, date or define the subject differently, or the request means something else), add "reframe" with the topic as the request and the sources define it, and aim the queries at that.
Reply with ONLY one JSON object, keys in this order:
- "uncovered": every aspect of the user's request (or of the topic) the findings do not answer yet, each a short searchable phrase that names the subject; [] when every aspect is answered
- "done": true only when "uncovered" is [] and further searching would plausibly add nothing new
- "queries": 1-4 NEW search queries for the uncovered aspects or newly discovered entities (never repeat or rephrase a query already run); [] when done
- "reframe" (only when the framing is wrong): the corrected one-line topic`;

/** Decoding grammars for the plan and gap replies; key order is the order the prompts show. */
const PLAN_REPLY_SCHEMA = {
  name: "research_plan",
  schema: {
    type: "object",
    properties: {
      user_terms: {
        type: "array",
        items: {
          type: "object",
          properties: { term: { type: "string" }, query: { type: "string" } },
          required: ["term", "query"]
        }
      },
      queries: { type: "array", items: { type: "string" } }
    },
    required: ["user_terms", "queries"]
  }
};

const GAP_REPLY_SCHEMA = {
  name: "research_gaps",
  schema: {
    type: "object",
    properties: {
      uncovered: { type: "array", items: { type: "string" } },
      done: { type: "boolean" },
      queries: { type: "array", items: { type: "string" } },
      reframe: { type: "string" }
    },
    required: ["uncovered", "done", "queries"]
  }
};

export function askPlan(planner: ResearchPlanner, brief: string): Promise<string | null> {
  return planner(PLAN_SYSTEM_PROMPT, brief, { replySchema: PLAN_REPLY_SCHEMA });
}

export function askGaps(planner: ResearchPlanner, brief: string): Promise<string | null> {
  return planner(GAP_SYSTEM_PROMPT, brief, { replySchema: GAP_REPLY_SCHEMA });
}

export function parsePlannerJson(raw: string): unknown {
  const result = parseJsonLenient(raw, { extractFromProse: true, expectRoot: "any" });
  return result.ok ? result.value : null;
}

export function asQueryList(parsed: unknown, max: number): string[] {
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { queries?: unknown })?.queries)
      ? (parsed as { queries: unknown[] }).queries
      : [];
  return list
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .map((entry) => entry.trim().slice(0, 200))
    .slice(0, max);
}
