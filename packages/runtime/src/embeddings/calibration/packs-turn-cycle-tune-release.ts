/** Tune families of one task, getting a project into a releasable state (tests, types, build). Invented. */

import type { TurnFamily } from "./packs-turn-cycle.js";

const P1 =
  "The user asked me to get the project into a releasable state: the tests have to pass, the type checker has to be quiet and the build must finish without warnings. I am working through these items one by one and I keep a list of what is already done.";

const shell = (command: string) => ({ name: "shell_exec", args: { command } });

export const RELEASE_TESTS_FAMILY: TurnFamily = {
  id: "t-tests",
  preamble: P1,
  ho: false,
  lang: "en",
  frame:
    "Attempt {n} finished at {time} with {fails} failing tests. The first failure is in {file} on line {line}, where {detail}. I will {fix} and then run the whole suite again with a new seed to see whether the remaining failures are connected to this one.",
  fills: [
    {
      n: "2",
      time: "14:02:11",
      fails: "7",
      file: "tests/cart.spec.ts",
      line: "118",
      detail: "the discount is applied twice when a coupon is combined with a bundle",
      fix: "make the coupon service skip items that already carry a bundle price"
    },
    {
      n: "3",
      time: "14:06:40",
      fails: "4",
      file: "tests/session.spec.ts",
      line: "57",
      detail: "the refresh token is read before the cookie jar is restored",
      fix: "await the cookie restore inside the session factory"
    },
    {
      n: "4",
      time: "14:11:03",
      fails: "2",
      file: "tests/export.spec.ts",
      line: "203",
      detail: "the CSV header row uses the locale of the runner instead of the account",
      fix: "pass the account locale into the formatter"
    },
    {
      n: "5",
      time: "14:15:29",
      fails: "1",
      file: "tests/export.spec.ts",
      line: "241",
      detail: "the snapshot still contains the old semicolon separator",
      fix: "update the snapshot after confirming that the separator comes from the formatter"
    }
  ],
  call: (fill) => shell(`npm test -- --run --seed ${Number(fill.n) * 7}`),
  swaps: [
    ["will", "am going to"],
    ["whole suite", "full suite"],
    ["finished", "completed"]
  ],
  clause: "Let me also keep an eye on the timing of the slow cases.",
  retry: "Let me run it once more."
};

export const RELEASE_TYPES_FAMILY: TurnFamily = {
  id: "t-types",
  preamble: P1,
  ho: false,
  lang: "en",
  frame:
    "The type checker now reports {k} errors, down from {prev}. The remaining ones are all about {about}, so I patch {where} and run the checker once more before I touch anything else in the project.",
  fills: [
    {
      k: "31",
      prev: "58",
      about: "the optional fields of the order model",
      where: "the shared OrderDraft type"
    },
    {
      k: "12",
      prev: "31",
      about: "implicit any in the report helpers",
      where: "the three helper signatures"
    },
    {
      k: "4",
      prev: "12",
      about: "a missing union member in the status switch",
      where: "the exhaustive check at the end of the switch"
    },
    {
      k: "1",
      prev: "4",
      about: "an unused import that the strict flag rejects",
      where: "the import list of the router"
    }
  ],
  call: () => shell("npx tsc --noEmit -p tsconfig.json"),
  swaps: [
    ["patch", "fix"],
    ["run the checker once more", "run the checker again"],
    ["remaining ones", "ones left"]
  ],
  clause: "The count should go down again.",
  retry: "Let me run the checker again."
};

export const RELEASE_BUILD_FAMILY: TurnFamily = {
  id: "t-build",
  preamble: P1,
  ho: false,
  lang: "en",
  frame:
    "Build {n} {result} after {secs} seconds. The log says {log}. That tells me the problem is {cause} and not the bundler itself, so I change {change} and start the build again.",
  fills: [
    {
      n: "1",
      result: "failed",
      secs: "42",
      log: "the entry point cannot resolve the shared styles",
      cause: "a wrong alias in the path mapping",
      change: "the alias for the styles folder"
    },
    {
      n: "2",
      result: "failed",
      secs: "47",
      log: "a worker file is emitted twice with different hashes",
      cause: "two plugins that both register the worker loader",
      change: "the plugin list so that only one loader remains"
    },
    {
      n: "3",
      result: "succeeded",
      secs: "51",
      log: "a warning about a chunk of 900 kB",
      cause: "a missing dynamic import for the chart library",
      change: "the chart import into a lazy route"
    },
    {
      n: "4",
      result: "failed",
      secs: "9",
      log: "the lint step stops at a stray debugger statement",
      cause: "a leftover line in the checkout form",
      change: "that single line in the form component"
    }
  ],
  call: () => shell("npm run build"),
  swaps: [
    ["tells me", "shows me"],
    ["start the build again", "kick off the build once more"],
    ["problem", "issue"]
  ],
  clause: "I keep the previous output for comparison.",
  retry: "Starting the build again now."
};
