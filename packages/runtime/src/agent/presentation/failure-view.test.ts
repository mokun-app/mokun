import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AgentStore } from "../store/agent-store.js";
import { migrateTurnPresentations } from "./turn-presentation-migrate.js";
import type { ProviderFailureKind } from "../../contracts/provider-failure.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import { providerErrorNoticePhrase, formatProviderError } from "../../provider/provider-errors.js";
import {
  PROVIDER_FAILURE_REMEDY,
  failureNoticeExtras
} from "../../provider/provider-failure-remedy.js";
import { DISPLAY_LOCALES, type DisplayLocale } from "../../utils/display-locale.js";
import {
  MAX_NOTICE_TITLE_WIDTH,
  MIN_NOTICE_TITLE_WIDTH,
  noticeDisplayWidth,
  splitNoticeTitle,
  withFailureView
} from "./failure-view.js";
import { WIRE_LOCALIZERS, localizeWireMessages } from "./localize-wire.js";
import { renderStepPhrase } from "../../display-catalog/step-phrases.js";
import { errorCopy } from "../../provider/provider-error-copy.js";
import { phrase } from "../../display-catalog/render-phrase.js";

const contract = JSON.parse(
  readFileSync(new URL("../../../../../contracts/run-presentation.json", import.meta.url), "utf8")
) as {
  minTitleWidth: number;
  maxTitleWidth: number;
  displayWidth: Array<{ text: string; width: number }>;
  splitTitle: Array<{ text: string; title: string | null; detail: string | null }>;
};

describe("split rules of contracts/run-presentation.json", () => {
  it("keeps the bounds and widths", () => {
    expect([MIN_NOTICE_TITLE_WIDTH, MAX_NOTICE_TITLE_WIDTH]).toEqual([
      contract.minTitleWidth,
      contract.maxTitleWidth
    ]);
    for (const { text, width } of contract.displayWidth) {
      expect(noticeDisplayWidth(text), text).toBe(width);
    }
  });

  it.each(contract.splitTitle)("splits $text", ({ text, title, detail }) => {
    const split = splitNoticeTitle(text);
    expect(split?.title ?? null).toBe(title);
    expect(split?.detail ?? null).toBe(detail);
  });
});

const KINDS = Object.keys(PROVIDER_FAILURE_REMEDY) as ProviderFailureKind[];

/** A `run_failed` row as the composer writes it, for a copy of the kind's own shape. */
function runFailed(kind: ProviderFailureKind): StoreMessage {
  const copy = errorCopy(kind, "error.title.request_failed", phrase("error.detail.request_failed"));
  const noticePhrase = phrase("error.notice", {
    title: copy.titlePhrase,
    detail: copy.detailPhrase
  });
  const store = new AgentStore();
  store.applyNotice("run_failed", {
    errorKind: kind,
    detail: `${copy.title}: ${copy.detail}`,
    ...failureNoticeExtras(kind, noticePhrase)
  });
  return store.getState().messages[0]!;
}

function shown(message: StoreMessage, locale: DisplayLocale) {
  const [wire] = localizeWireMessages([message], locale, WIRE_LOCALIZERS) as StoreMessage[];
  return wire!.noticeArgs!;
}

describe("failure notice view args", () => {
  it.each(KINDS)("%s has a title, summary and icon in every language", (kind) => {
    const row = runFailed(kind);
    for (const locale of DISPLAY_LOCALES) {
      const args = shown(row, locale);
      expect(args.title).toBe(renderStepPhrase(locale, phrase("error.title.request_failed")));
      expect(args.summary).toBe(renderStepPhrase(locale, phrase("error.detail.request_failed")));
      expect(["alert", "offline", "unloaded"]).toContain(args.icon);
      expect(args.remedy).toBe(PROVIDER_FAILURE_REMEDY[kind] ?? undefined);
    }
  });

  it("picks the icon from the failure kind", () => {
    expect(runFailed("model_unloaded").noticeArgs?.icon).toBe("unloaded");
    expect(runFailed("stream_stalled").noticeArgs?.icon).toBe("offline");
    expect(runFailed("rate_limited").noticeArgs?.icon).toBe("alert");
  });

  it("keeps unknown provider text out of the title", () => {
    const error = new Error("Lighthouse: the harbour is closed");
    const store = new AgentStore();
    store.applyNotice("run_failed", {
      errorKind: "unknown",
      detail: formatProviderError(error),
      ...failureNoticeExtras("unknown", providerErrorNoticePhrase(error))
    });
    const args = store.getState().messages[0]!.noticeArgs!;
    expect(args.title).toBe("Provider request failed");
    expect(args.summary).toBe("Lighthouse: the harbour is closed");
  });

  it("splits a cut notice without its copy", () => {
    const view = withFailureView("en", "run_failed", {
      errorKind: "provider_rejected",
      detail: "Provider rejected request: the lantern list is too long... [truncated]"
    });
    expect(view.title).toBe("Provider rejected request");
    expect(view.summary).toBe("the lantern list is too long... [truncated]");
  });

  it.each(DISPLAY_LOCALES)("%s titles the other failures from the catalog", (locale) => {
    const error = "Harbour: the gate stayed shut";
    const rows: Array<[string, Record<string, string>]> = [
      ["start_failed", { source: "stream", detail: error }],
      ["compaction_failed", { error }],
      ["mcp_prompt_failed", { command: "tide", error }]
    ];
    for (const [kind, args] of rows) {
      const view = withFailureView(locale, kind, args);
      expect(view.title, kind).toBeTruthy();
      expect(view.title, kind).not.toContain("Harbour");
      expect(view.summary, kind).toBe(error);
      expect(view.icon, kind).toBe("alert");
    }
  });

  it("takes the stock title where the catalog sentence is no title", () => {
    const command = "tide_table_for_every_harbour_on_the_coast";
    const view = withFailureView("en", "mcp_prompt_failed", { command, error: "no folder" });
    expect(view.title).toBe("Response failed");
    expect(view.summary).toBe(`MCP prompt /${command} failed: no folder`);
  });

  it("reads a JSON body's message and caps long error text", () => {
    const json = withFailureView("en", "compaction_failed", {
      error: 'HTTP 500 {"error":{"message":"the pier is under repair"}}'
    });
    expect(json.summary).toBe("the pier is under repair");
    const long = withFailureView("en", "compaction_failed", { error: "tide ".repeat(80) });
    expect(String(long.summary)).toHaveLength(150);
  });

  it("leaves other notices alone", () => {
    const args = { command: "tide" };
    expect(withFailureView("en", "command_unavailable", args)).toBe(args);
  });
});

describe("failure notices stored without view args", () => {
  const stored = (over: Pick<StoreMessage, "noticeKind" | "noticeArgs">): StoreMessage => ({
    id: "n1",
    role: "system",
    text: "Error: Too many requests: Wait.",
    createdAt: 1,
    order: 1,
    ...over
  });

  it("gets them once, on restore", () => {
    const old = stored({
      noticeKind: "run_failed",
      noticeArgs: { errorKind: "rate_limited", detail: "Too many requests: Wait." }
    });
    const migrated = migrateTurnPresentations([old]);
    expect(migrated.changed).toBe(true);
    expect(migrated.messages[0]!.noticeArgs).toMatchObject({
      title: "Too many requests",
      summary: "Wait.",
      icon: "alert"
    });
    expect(migrateTurnPresentations(migrated.messages).changed).toBe(false);
  });

  it("leaves a row without a notice kind as plain text", () => {
    const migrated = migrateTurnPresentations([stored({})]);
    expect(migrated.messages[0]!.noticeArgs).toBeUndefined();
    expect(migrated.changed).toBe(false);
  });
});
