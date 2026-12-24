import vm from "node:vm";
import { describe, expect, it } from "vitest";

import { outputBlock } from "../agent/airlock/display-detail-output.js";
import { readStepResult } from "../agent/airlock/display-step-result.js";
import {
  attachDualChannelTrailer,
  splitDualChannelTrailer
} from "../agent/airlock/dual-channel.js";
import { normalizeWireArguments } from "../agent/airlock/wire-normalizer.js";
import { extractListedSourceCitations } from "../agent/formatters/listed-source-citations.js";
import { shortenParameterDescription } from "../agent/parameter-description-shortener.js";
import { countSearchMatchLines } from "../agent/presentation/result-evidence.js";
import { extractUrlsFromText } from "../agent/provenance/egress-destination-policy.js";
import { extractUrlsAndDomains } from "../agent/provenance/tool-result-provenance.js";
import { isInertSvgLogo } from "../design/design-svg-logo.js";
import { sniffFavicon } from "../tools/browser-pane/browser-pane-favicon-image.js";
import { extractRelevantFilePaths } from "../tools/compaction-rehydration.js";
import { htmlToText } from "../tools/document/formats/email.js";
import { linkedResultsOf } from "../tools/research-search-source.js";
import { parseWebFetchEngineNotice } from "../tools/web/web-fetch-result.js";
import { formatHtmlSkeleton } from "../tools/web/web-search-page-fetch.js";
import { markdownToPlainText } from "./markdown-plain-text.js";

/**
 * Pages, mails, tool servers and command output choose these texts, and the
 * runtime has one event loop: a pattern that backtracks over them stops every
 * chat. At this size a quadratic pass takes over ten seconds and a linear one
 * milliseconds, so the limit tells them apart on a loaded machine too.
 */
const FLOOD_CHARS = 200_000;
const LIMIT_MS = 6_000;

const flood = (start: string, unit: string) =>
  `${start}${unit.repeat(Math.ceil(FLOOD_CHARS / unit.length))}x`;

const READERS: Array<[string, (text: string) => unknown, string[]]> = [
  ["sniffFavicon", (t) => sniffFavicon(new TextEncoder().encode(t)), [flood("<!--", "--><!--")]],
  ["isInertSvgLogo", isInertSvgLogo, [flood("", "<!--"), flood("", "<a "), flood("<a ", '"')]],
  ["shortenParameterDescription", shortenParameterDescription, [flood("a", ",(e.g")]],
  ["extractRelevantFilePaths", extractRelevantFilePaths, [flood(" ", "-/"), flood(" ", "/")]],
  ["normalizeWireArguments", normalizeWireArguments, [flood("```json", " "), flood("```", "\n")]],
  ["extractUrlsAndDomains", extractUrlsAndDomains, [flood("https://a", "!")]],
  ["extractUrlsFromText", extractUrlsFromText, [flood("https://a", ",")]],
  ["extractListedSourceCitations", extractListedSourceCitations, [flood("https://a", ")")]],
  ["linkedResultsOf", linkedResultsOf, [flood("https://a", ",")]],
  ["parseWebFetchEngineNotice", parseWebFetchEngineNotice, [flood("[engine: ", "!")]],
  ["formatHtmlSkeleton", formatHtmlSkeleton, [flood("", "<a "), flood("", "<img ")]],
  ["countSearchMatchLines", countSearchMatchLines, [flood("[ ", "\t")]],
  ["htmlToText", htmlToText, [flood("", "<head"), flood("", "<"), flood("", "\t")]],
  ["readStepResult", readStepResult, [flood("", "\u001b]")]],
  ["outputBlock", (t) => outputBlock(t, 100), [flood("", "\n")]],
  [
    "attachDualChannelTrailer",
    (t) => attachDualChannelTrailer(t, { displaySummary: "Done" }),
    [flood("", "\n")]
  ],
  ["splitDualChannelTrailer", splitDualChannelTrailer, [flood("", "\n")]],
  [
    "markdownToPlainText",
    markdownToPlainText,
    [flood("a", "\t"), flood("# ", "\t"), flood("a", "`")]
  ]
];

describe("readers of outside text", () => {
  it.each(READERS)(
    "%s stays linear on a flood of one token",
    (_name, read, floods) => {
      for (const text of floods) {
        // The vm timeout interrupts a running pattern, so a regression fails instead of hanging.
        const run = () =>
          vm.runInNewContext("read()", { read: () => void read(text) }, { timeout: LIMIT_MS });
        expect(run).not.toThrow();
      }
    },
    60_000
  );
});
