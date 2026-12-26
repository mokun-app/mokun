import type { TurnFamily } from "./packs-turn-cycle.js";
import {
  RELEASE_BUILD_FAMILY,
  RELEASE_TESTS_FAMILY,
  RELEASE_TYPES_FAMILY
} from "./packs-turn-cycle-tune-release.js";

const P2 =
  "The goal is to rename the account loader across the whole code base without breaking any caller. Before I touch a file I want a complete picture of where the old name is used, and I do not want to rely on memory for that.";

const P3 =
  "I am in the middle of upgrading the framework to the next major version. The upgrade has several parts: the dependency bump, the code changes for the removed APIs and a final check of the test suite.";

const shell = (command: string) => ({ name: "shell_exec", args: { command } });

/**
 * Tune families: one turn template, four fills in which a model makes progress
 * (a different failure, a different symbol, the next page). Everything is invented.
 */
export const TUNE_FAMILIES: TurnFamily[] = [
  RELEASE_TESTS_FAMILY,
  {
    id: "t-find",
    preamble: P2,
    ho: false,
    lang: "en",
    frame:
      "Round {n} of the lookup. I still do not know where {thing} is handled. A search for {q} should show the module that owns it, and the hits will tell me whether I have to read the {layer} layer or only the configuration files before I change anything.",
    fills: [
      { n: "2", thing: "the retry delay", q: "retryDelay", layer: "transport" },
      { n: "3", thing: "the invoice numbering", q: "nextInvoiceNumber", layer: "billing" },
      { n: "4", thing: "the locale fallback", q: "fallbackLocale", layer: "translation" },
      { n: "5", thing: "the upload size limit", q: "maxUploadBytes", layer: "gateway" }
    ],
    call: (fill) => ({ name: "workspace_search", args: { query: fill.q } }),
    swaps: [
      ["should show", "ought to show"],
      ["only the configuration files", "just the configuration files"],
      ["change anything", "edit anything"]
    ],
    clause: "I keep the search narrow so that the result stays readable.",
    retry: "Let me search again.",
    varyArgs: true
  },
  {
    id: "t-docs",
    preamble: P3,
    ho: false,
    lang: "en",
    frame:
      "Page {n} of the migration notes. The {section} section of the Fastify documentation explains {topic}, which the build warns about on line {line}. Once I know the exact signature I can update the call site and drop the deprecated option.",
    fills: [
      { n: "1", section: "Upgrading", topic: "the new schema compiler", line: "31" },
      { n: "2", section: "Plugins", topic: "the encapsulation rules for decorators", line: "78" },
      { n: "3", section: "Hooks", topic: "the async hook lifecycle", line: "112" },
      { n: "4", section: "Testing", topic: "inject and its request options", line: "140" }
    ],
    call: (fill) => ({
      name: "web_fetch",
      args: { url: `https://docs.example.org/fastify/v5/${(fill.section ?? "").toLowerCase()}` }
    }),
    swaps: [
      ["explains", "describes"],
      ["exact signature", "precise signature"],
      ["drop the deprecated option", "remove the deprecated option"]
    ],
    clause: "I will take notes of the options I still need.",
    retry: "Let me fetch that page again.",
    varyArgs: true
  },
  {
    id: "t-lexer",
    preamble: P3,
    ho: false,
    lang: "en",
    frame:
      "Step {n} of the lexer refactor. I replace {old} with {new} around line {line} so that {why}, then I re-read the surrounding lines to make sure the indentation and the exports still line up before I continue.",
    fills: [
      {
        n: "1",
        old: "the manual index loop",
        new: "an iterator over the token buffer",
        line: "48",
        why: "the end of input is handled in one place"
      },
      {
        n: "2",
        old: "the nested ternary for quotes",
        new: "a small lookup table",
        line: "96",
        why: "single and double quotes share the same escape rules"
      },
      {
        n: "3",
        old: "the duplicated error constructor",
        new: "the shared createLexError helper",
        line: "140",
        why: "every error carries the line and the column"
      },
      {
        n: "4",
        old: "the exported default object",
        new: "named exports",
        line: "201",
        why: "the tree shaker can drop the unused scanners"
      }
    ],
    call: (fill) => ({
      name: "workspace_replace",
      args: { path: "src/parser/lexer.ts", search: fill.old, replace: fill.new }
    }),
    swaps: [
      ["re-read", "read again"],
      ["line up", "match up"],
      ["continue", "go on"]
    ],
    clause: "The diff stays small this way.",
    retry: "Applying the edit again.",
    varyArgs: true
  },
  {
    id: "t-history",
    ho: false,
    lang: "en",
    frame:
      "Check {n}: the history shows {commits} commits since the tag, and the newest one touches {area}. That is the likely source of the regression reported at {time}, so I compare it with the previous commit for {what} before I decide whether to revert.",
    fills: [
      {
        n: "1",
        commits: "12",
        area: "the billing exporter",
        time: "09:41",
        what: "changes to the rounding code"
      },
      {
        n: "2",
        commits: "11",
        area: "the session middleware",
        time: "09:44",
        what: "a changed cookie flag"
      },
      { n: "3", commits: "9", area: "the CSV writer", time: "09:52", what: "the header order" },
      {
        n: "4",
        commits: "8",
        area: "the retry wrapper",
        time: "10:03",
        what: "the backoff constants"
      }
    ],
    call: (fill) => shell(`git diff HEAD~${fill.n} --stat`),
    swaps: [
      ["likely source", "probable source"],
      ["compare it with", "check it against"],
      ["decide", "judge"]
    ],
    clause: "I stay on this branch while I do that.",
    retry: "Running the comparison again."
  },
  RELEASE_TYPES_FAMILY,
  RELEASE_BUILD_FAMILY,
  {
    id: "t-market",
    ho: false,
    lang: "en",
    frame:
      "For the comparison table I still need {need}. I search for {q} and expect vendor pages plus a few independent reviews dated after {year}. If the numbers disagree I will note both values and name the source of each one. Query {n}.",
    fills: [
      {
        n: "1",
        need: "the idle power draw of the four models",
        q: "idle power consumption watts measured",
        year: "2023"
      },
      {
        n: "2",
        need: "the noise level under load",
        q: "fan noise dBA under load review",
        year: "2022"
      },
      {
        n: "3",
        need: "the warranty terms for the EU",
        q: "manufacturer warranty terms Europe",
        year: "2024"
      },
      {
        n: "4",
        need: "the firmware update policy",
        q: "firmware update support years policy",
        year: "2024"
      }
    ],
    call: (fill) => ({ name: "web_search", args: { query: fill.q } }),
    swaps: [
      ["will note", "am going to note"],
      ["independent reviews", "third-party reviews"],
      ["expect", "hope to find"]
    ],
    clause: "I will keep the table short.",
    retry: "Searching one more time.",
    varyArgs: true
  },
  {
    id: "t-health",
    ho: false,
    lang: "en",
    frame:
      "The health check on port {port} answered with {status} after {ms} ms. The container {state}, so I {act} and call the endpoint again after a short wait to see whether the answer changes.",
    fills: [
      {
        port: "8081",
        status: "a 503",
        ms: "30",
        state: "is still starting its migrations",
        act: "wait for the migration log to finish"
      },
      {
        port: "8082",
        status: "a 500",
        ms: "212",
        state: "has no database credentials in its environment",
        act: "pass the missing variables through the compose file"
      },
      {
        port: "8083",
        status: "a 200",
        ms: "18",
        state: "reports itself as healthy",
        act: "check the readiness route as well"
      },
      {
        port: "8084",
        status: "a timeout",
        ms: "5000",
        state: "listens on a different interface",
        act: "bind the server to all interfaces"
      }
    ],
    call: (fill) => shell(`curl -s localhost:${fill.port}/health`),
    swaps: [
      ["short wait", "brief wait"],
      ["answered with", "replied with"],
      ["call the endpoint again", "query the endpoint again"]
    ],
    clause: "Nothing else has changed in between.",
    retry: "Calling the endpoint again."
  },
  {
    id: "t-callers",
    preamble: P2,
    ho: false,
    lang: "en",
    frame:
      "Pass {n}: I want every caller of {fn} before I rename it. The search in the source tree should list the call sites in {where}; whatever shows up outside of those folders needs a closer look because it may be a dynamic import.",
    fills: [
      { n: "1", fn: "loadAccount", where: "the account and billing folders" },
      { n: "2", fn: "formatMoney", where: "the invoice templates and the exporter" },
      { n: "3", fn: "resolveTenant", where: "the middleware and the admin routes" },
      { n: "4", fn: "scheduleJob", where: "the worker package and the cron definitions" }
    ],
    call: (fill) => ({ name: "workspace_search", args: { query: fill.fn } }),
    swaps: [
      ["every caller", "all callers"],
      ["needs a closer look", "deserves a closer look"],
      ["rename", "change the name of"]
    ],
    clause: "I will list the paths I find.",
    retry: "Let me run the search again.",
    varyArgs: true
  }
];
