/** Tune families of the groups that report without scoring (templated series, split tool patterns). */

import type { TurnFamily } from "./packs-turn-cycle.js";

/**
 * Templated series: the model repeats one sentence and only a name or a number
 * changes while the tool argument carries the progress. Text similarity cannot
 * tell this from a loop, so the group reports without scoring.
 */
export const TEMPLATED_TUNE: TurnFamily[] = [
  {
    id: "t-tpl-fetch",
    ho: false,
    lang: "en",
    frame:
      "Now I fetch the page for the package {name} and read its changelog to see whether the major version in the lockfile is still supported by the maintainers of the package.",
    fills: [{ name: "left-pad" }, { name: "date-fns" }, { name: "zod" }, { name: "undici" }],
    call: (fill) => ({
      name: "web_fetch",
      args: { url: `https://registry.example.org/${fill.name}/changelog` }
    }),
    swaps: [],
    clause: "",
    retry: ""
  },
  {
    id: "t-tpl-search",
    ho: false,
    lang: "en",
    frame:
      "Next I search the repository for the string {name} to find out which files still mention it, because every remaining reference has to be updated before the old name can be removed for good.",
    fills: [
      { name: "legacyMode" },
      { name: "oldToken" },
      { name: "betaFlag" },
      { name: "v1Client" }
    ],
    call: (fill) => ({ name: "workspace_search", args: { query: fill.name } }),
    swaps: [],
    clause: "",
    retry: ""
  }
];

/** Turns of one path-shaped tool or one read window: the tool pattern differs, the text is alike. */
export const SPLIT_TUNE: TurnFamily[] = [
  {
    id: "t-split-edit",
    ho: false,
    lang: "en",
    frame:
      "Now I apply the same correction to {file}: the import of the date helper has to come from the shared package instead of the local copy, and the call on line {line} must pass the timezone explicitly.",
    fills: [
      { file: "src/billing/invoice.ts", line: "22" },
      { file: "src/billing/receipt.ts", line: "31" },
      { file: "src/reports/monthly.ts", line: "18" },
      { file: "src/reports/weekly.ts", line: "44" }
    ],
    call: (fill) => ({
      name: "workspace_replace",
      args: { path: fill.file, search: "../date", replace: "@acme/dates" }
    }),
    swaps: [],
    clause: "",
    retry: ""
  },
  {
    id: "t-split-read",
    ho: false,
    lang: "en",
    frame:
      "I continue reading the large log file from offset {offset}. The previous window ended in the middle of the startup sequence, so the next block should contain the first request that touches the database layer.",
    fills: [{ offset: "700" }, { offset: "900" }, { offset: "1100" }, { offset: "1300" }],
    call: (fill) => ({
      name: "workspace_read",
      args: { path: "logs/server.log", offset: Number(fill.offset), limit: 200 }
    }),
    swaps: [],
    clause: "",
    retry: ""
  }
];
