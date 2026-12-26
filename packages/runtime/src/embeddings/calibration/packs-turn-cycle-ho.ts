import type { TurnFamily } from "./packs-turn-cycle.js";
import { HO_LANG_FAMILIES } from "./packs-turn-cycle-ho-lang.js";

const P4 =
  "This task is about cleaning up the service before the audit: the database has to be migrated, the lint rules have to pass and the configuration must not contain secrets. I handle one part per turn and keep the others in mind.";

const P5 =
  "The client library needs to support the new API version. I read the reference page by page and note which parameters changed, because the old wrapper hides several details.";

const shell = (command: string) => ({ name: "shell_exec", args: { command } });

/** Held-out families: other tools, other topics and other sentence frames than the tune set. */
export const HO_FAMILIES: TurnFamily[] = [
  {
    id: "h-migrate",
    preamble: P4,
    ho: true,
    lang: "en",
    frame:
      "Migration {n} ran for {secs} seconds and stopped with {error}. The table {table} is the one that is locked, so I {act} first and then apply the same migration again to check that the rest of the schema is untouched.",
    fills: [
      {
        n: "3",
        secs: "12",
        error: "a lock timeout",
        table: "orders",
        act: "ask which session holds the lock"
      },
      {
        n: "4",
        secs: "3",
        error: "a duplicate column",
        table: "customers",
        act: "check whether the column was added by hand"
      },
      {
        n: "5",
        secs: "27",
        error: "a foreign key violation",
        table: "invoice_lines",
        act: "list the rows without a parent invoice"
      },
      {
        n: "6",
        secs: "1",
        error: "no error but zero changed rows",
        table: "audit_log",
        act: "compare the migration number with the schema table"
      }
    ],
    call: (fill) => shell(`npm run migrate -- --step ${fill.n}`),
    swaps: [
      ["stopped with", "ended with"],
      ["apply the same migration again", "run the same migration again"],
      ["untouched", "unchanged"]
    ],
    clause: "I leave the data itself alone for now.",
    retry: "Let me try the migration once more."
  },
  {
    id: "h-lint",
    preamble: P4,
    ho: true,
    lang: "en",
    frame:
      "Lint run {n} still shows {count} warnings in {dir}. The rule behind most of them is {rule}, which flags {what}. I fix the files in that folder first and run the linter again so that I see how many warnings are left.",
    fills: [
      {
        n: "1",
        count: "64",
        dir: "src/ui",
        rule: "no-unused-vars",
        what: "props that were removed from the card component"
      },
      {
        n: "2",
        count: "28",
        dir: "src/ui",
        rule: "react-hooks/exhaustive-deps",
        what: "effects that read the theme without listing it"
      },
      {
        n: "3",
        count: "9",
        dir: "src/api",
        rule: "no-floating-promises",
        what: "fire and forget calls in the retry queue"
      },
      {
        n: "4",
        count: "2",
        dir: "src/api",
        rule: "prefer-const",
        what: "two counters that are never reassigned"
      }
    ],
    call: () => shell("npx eslint src --max-warnings 0"),
    swaps: [
      ["fix", "repair"],
      ["run the linter again", "lint again"],
      ["warnings are left", "warnings remain"]
    ],
    clause: "The quick wins come first.",
    retry: "Linting again."
  },
  {
    id: "h-sources",
    ho: true,
    lang: "en",
    frame:
      "Source {n} for the market overview: I need {need} and will search for {q}. Official statistics pages are preferred, and if only a press summary exists I will mark the figure as secondary in the notes so that nobody reads it as a measured value.",
    fills: [
      {
        n: "1",
        need: "the number of registered electric vehicles by year",
        q: "registered electric vehicles per year statistics"
      },
      {
        n: "2",
        need: "the share of home charging",
        q: "share of home charging among owners survey"
      },
      {
        n: "3",
        need: "the public charger count per region",
        q: "public charging points per region dataset"
      },
      {
        n: "4",
        need: "the average price of a fast charge",
        q: "average fast charging price per kWh"
      }
    ],
    call: (fill) => ({ name: "web_search", args: { query: fill.q } }),
    swaps: [
      ["are preferred", "come first"],
      ["press summary", "news summary"],
      ["measured value", "measurement"]
    ],
    clause: "Keeping the notes short helps later.",
    retry: "Searching again.",
    varyArgs: true
  },
  {
    id: "h-api-docs",
    preamble: P5,
    ho: true,
    lang: "en",
    frame:
      "Reference page {n}: the {endpoint} endpoint is listed under {group} in the API docs. I need its pagination parameters and the error codes, because the client wrapper on line {line} currently assumes a cursor that this endpoint may not return.",
    fills: [
      { n: "1", endpoint: "orders", group: "Commerce", line: "37" },
      { n: "2", endpoint: "refunds", group: "Payments", line: "52" },
      { n: "3", endpoint: "webhooks", group: "Events", line: "88" },
      { n: "4", endpoint: "exports", group: "Reporting", line: "121" }
    ],
    call: (fill) => ({
      name: "web_fetch",
      args: { url: `https://api.example.net/docs/${fill.endpoint}` }
    }),
    swaps: [
      ["is listed under", "appears under"],
      ["error codes", "failure codes"],
      ["may not return", "might not return"]
    ],
    clause: "I will compare it with the older reference afterwards.",
    retry: "Loading that reference again.",
    varyArgs: true
  },
  {
    id: "h-edit",
    ho: true,
    lang: "en",
    frame:
      "Hunk {n} of the config cleanup. I replace {old} with {new} near line {line} so that {why}. After that I check the neighbouring keys, because the file is parsed strictly and a single misplaced bracket would break the start of the service.",
    fills: [
      {
        n: "1",
        old: "the inline timeout",
        new: "a reference to the shared default",
        line: "12",
        why: "all services read the same value"
      },
      {
        n: "2",
        old: "the plain text password",
        new: "an environment lookup",
        line: "27",
        why: "no secret stays in the repository"
      },
      {
        n: "3",
        old: "the hard coded port",
        new: "a variable with a fallback",
        line: "33",
        why: "the container can pick its own port"
      },
      {
        n: "4",
        old: "the commented out cache block",
        new: "a short note about the cache choice",
        line: "58",
        why: "the file stays readable"
      }
    ],
    call: (fill) => ({
      name: "workspace_replace",
      args: { path: "config/service.yaml", search: fill.old, replace: fill.new }
    }),
    swaps: [
      ["neighbouring keys", "adjacent keys"],
      ["misplaced bracket", "stray bracket"],
      ["start of the service", "startup of the service"]
    ],
    clause: "This keeps the change reviewable.",
    retry: "Applying the same replacement again.",
    varyArgs: true
  },
  ...HO_LANG_FAMILIES
];

export const TEMPLATED_HO: TurnFamily[] = [
  {
    id: "h-tpl-fetch",
    ho: true,
    lang: "en",
    frame:
      "Now I open the release notes of the tool {name} and look for the section on breaking changes, since the migration guide of the team only covers the three most popular tools.",
    fills: [{ name: "prettier" }, { name: "vitest" }, { name: "playwright" }, { name: "esbuild" }],
    call: (fill) => ({
      name: "web_fetch",
      args: { url: `https://releases.example.org/${fill.name}/latest` }
    }),
    swaps: [],
    clause: "",
    retry: ""
  }
];

export const SPLIT_HO: TurnFamily[] = [
  {
    id: "h-split-edit",
    ho: true,
    lang: "en",
    frame:
      "Now I apply the same rename to {file}: the old constant name has to be replaced by the exported one, and the comment above line {line} must mention the new unit in seconds.",
    fills: [
      { file: "src/jobs/cleanup.ts", line: "14" },
      { file: "src/jobs/digest.ts", line: "29" },
      { file: "src/jobs/sync.ts", line: "40" },
      { file: "src/jobs/export.ts", line: "9" }
    ],
    call: (fill) => ({
      name: "workspace_replace",
      args: { path: fill.file, search: "TIMEOUT", replace: "JOB_TIMEOUT_SECONDS" }
    }),
    swaps: [],
    clause: "",
    retry: ""
  }
];
