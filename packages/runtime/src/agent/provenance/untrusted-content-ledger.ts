import { normalizeWorkspaceRelPath } from "../../workspace/workspace-scan-utils.js";
import { callListsMatchedFiles, capturesExternalPixels, readPathsOfCall } from "./result-origin.js";
import {
  buildShingleHashes,
  buildToolResultProvenance,
  hasShingleableText,
  shingleOverlap
} from "./tool-result-provenance.js";
import { extractUrlsAndDomains } from "./named-urls.js";
import type { ToolResultProvenance } from "./types.js";
import { EgressGrants } from "./egress-grants.js";
import { ReuseAllowances } from "./reuse-allowances.js";
import { SeenUrls } from "./seen-urls.js";
import { UntrustedEmbeddings } from "./untrusted-embeddings.js";
import { UntrustedShingleStore } from "./untrusted-shingle-store.js";
import { TaintedSources, type ArrivingCall } from "./tainted-sources.js";
import type { ForeignMarks } from "./foreign-marks.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { cosineSimilarity } from "../../embeddings/contrastive-match.js";
import {
  appendBounded,
  originOfResult,
  type OfferedSources,
  type ResultOrigin
} from "./ledger-support.js";
import { devServersOfSession } from "../../tools/browser-pane/browser-pane-dev-origins.js";
import type { SubmitUntrustedInput } from "../../contracts/untrusted-input.js";

export type { OfferedSources, ResultOrigin } from "./ledger-support.js";

const MAX_LEDGER_URLS = 512; // @provenance cap
const MAX_LEDGER_DOMAINS = 512; // @provenance cap
/**
 * Overlap at which a written file counts as untrusted text and re-enters as
 * untrusted when read back. Lower than the block threshold because a missed
 * taint launders the text through a file while a false one only gates later
 * reads. Lexical provenance pack, gate `provenance-taint`: copies min 0.62 (tune,
 * 42) and 0.58 (held-out, 27) all taint; negatives max 0.50 / 0.43, one of 49
 * tune negatives (an idiom half the line) taints at exactly 0.50.
 */
const MAJORITY_UNTRUSTED_OVERLAP = 0.5; // @provenance calibrated
/**
 * Which stored untrusted content a check reads: all of it, or all but the
 * sources the user allowed into one file of this chat (`settleOffer`). A yes
 * is for the file the question named: the same text aimed at another file (a
 * CI workflow, a Makefile, a hook) is asked again.
 */
export type LedgerScope = "all" | { approvedFor: string };

/** How close a stored source must be to a written text to count as where it came from. */
export interface ReuseFloors {
  /** Share of the text's shingles one result holds. */
  lexical: number;
  /** Cosine of one stored window to one window of the text. */
  semantic: number;
}

export class UntrustedContentLedger {
  private readonly urlOrder: string[] = [];
  private readonly urlSet = new Set<string>();
  private readonly domainOrder: string[] = [];
  private readonly domainSet = new Set<string>();
  private readonly sources = new TaintedSources();
  private readonly seenUrls = new SeenUrls();
  private readonly egress = new EgressGrants();
  private readonly embeddings = new UntrustedEmbeddings();
  private readonly reuse = new ReuseAllowances();
  private readonly shingles = new UntrustedShingleStore(this.reuse);
  private untrustedVisual = false;
  /** How often something came in from outside the project; its own git history is left out. */
  outsideNotes = 0;

  /** `sessionId`: the chat whose running servers answer as the project itself. */
  constructor(private readonly sessionId = "") {}

  noteToolResult(provenance: ToolResultProvenance, content: string, origin?: ResultOrigin): void {
    if (provenance.provenanceClass !== "untrusted_origin") return;
    if (!origin?.gitHistory) this.outsideNotes += 1;
    this.shingles.note(provenance.shingleHashes);
    this.shingles.noteCommands(content);
    if (origin && provenance.shingleHashes.length > 0) {
      this.shingles.setOrigin(provenance.shingleHashes, origin);
    }
    appendBounded(this.urlOrder, this.urlSet, provenance.urls, MAX_LEDGER_URLS);
    appendBounded(this.domainOrder, this.domainSet, provenance.domains, MAX_LEDGER_DOMAINS);
  }

  /** Record direct attachment text as untrusted input without pretending it was a tool result. */
  noteAttachment(content: string): void {
    const { urls, domains } = extractUrlsAndDomains(content);
    this.noteToolResult(
      {
        toolName: "attachment_content",
        provenanceClass: "untrusted_origin",
        urls,
        domains,
        shingleHashes: buildShingleHashes(content)
      },
      content
    );
  }

  /** Mark a source file untrusted by origin (`TaintedSources.noteTaintedSource`). */
  noteTaintedSource(path: string, workspaceRoot?: string): void {
    this.sources.noteTaintedSource(path, workspaceRoot);
  }

  /** Mark a clone / download location foreign: reading anything under it re-enters as untrusted. */
  noteForeignSource(path: string, workspaceRoot?: string, since?: number): void {
    this.sources.noteForeignSource(path, workspaceRoot, since);
  }

  /** Record URLs a tool result showed verbatim (search hits, page links, file text). */
  noteContextUrls(content: string): void {
    this.seenUrls.noteContent(content);
  }

  /** Pixels from an untrusted source entered the context (attachment / web screenshot). */
  noteUntrustedVisual(): void {
    this.outsideNotes += 1;
    this.untrustedVisual = true;
  }

  /** Record the embedding of an untrusted chunk (see `UntrustedEmbeddings.note`). */
  noteUntrustedEmbedding(vector: readonly number[]): void {
    this.embeddings.note(vector);
  }

  /** Register embedding work that will call `noteUntrustedEmbedding`; the reader of the vectors settles it first. */
  trackEmbeddingWork(work: Promise<void>): void {
    this.embeddings.trackWork(work);
  }

  /** Embedding work for content that is not in the model's next turn: it starts with the first reader of the vectors. */
  deferEmbeddingWork(start: () => Promise<void>): void {
    this.embeddings.deferWork(start);
  }

  /**
   * Untrusted chunk embeddings for a semantic overlap check, once every batch
   * started so far has landed — the only way to read them, so an action checked
   * right after a result still sees its windows.
   */
  async untrustedEmbeddings(scope: LedgerScope = "all"): Promise<ReadonlyArray<readonly number[]>> {
    const vectors = await this.embeddings.settled();
    const allowed = scope === "all" ? undefined : this.reuse.allowanceFor(scope.approvedFor);
    return allowed ? vectors.filter((vector) => !allowed.vectors.has(vector)) : vectors;
  }

  /** True once any untrusted content (text, pixels, tainted source) is in context. */
  isExposed(): boolean {
    return (
      this.untrustedVisual ||
      this.shingles.results.length > 0 ||
      this.urlOrder.length > 0 ||
      this.domainOrder.length > 0 ||
      this.sources.pathCount > 0
    );
  }

  hasSeenUrl(url: string): boolean {
    return this.seenUrls.hasUrl(url);
  }

  /** `url` is a URL a result showed with query parameters only taken away. */
  hasSeenUrlNarrowedTo(url: string): boolean {
    return this.seenUrls.hasUrlNarrowedTo(url);
  }

  hasSeenHost(host: string): boolean {
    return this.seenUrls.hasHost(host);
  }

  /** Record the pages a call names while nothing untrusted is in context; ignored once exposed. */
  notePagesChosenBeforeExposure(pages: readonly string[]): void {
    if (!this.isExposed()) this.seenUrls.notePagesChosen(pages);
  }

  hasPageChosenBeforeExposure(page: string): boolean {
    return this.seenUrls.hasPageChosen(page);
  }

  /** The egress question for this call names these hosts; a yes allows them. */
  offerEgressHosts(callId: string, hosts: readonly string[], urls: readonly string[] = []): void {
    this.egress.offer(callId, hosts, urls);
  }

  /** The user answered the call's egress question: yes keeps its hosts for the chat, no drops them. */
  settleEgressOffer(callId: string, allowed: boolean): void {
    this.egress.settle(callId, allowed);
  }

  /** Every address the user answered yes for. */
  allowedEgressAddresses(): string[] {
    return this.egress.allowedAddresses();
  }

  hasAllowedEgressHost(host: string): boolean {
    return this.egress.hasAllowedHost(host);
  }

  /** The user opened these hosts for the chat's commands; the caller names them again on every call. */
  noteGrantedHosts(hosts: readonly string[]): void {
    this.egress.noteGranted(hosts);
  }

  hasGrantedHost(host: string): boolean {
    return this.egress.hasGrantedHost(host);
  }

  /** A host the user gave or answered yes for: a command that reaches it names no foreign destination. */
  hasUserGivenHost(host: string): boolean {
    return this.hasGrantedHost(host) || this.hasAllowedEgressHost(host);
  }

  /**
   * The write question for this call is about `text` going into `path`:
   * remember where the text came from, so a yes can allow those sources for
   * that file. A source is a result that holds a share of the text's shingles,
   * or a stored window close to one of the text's windows (`queryVectors`).
   */
  async offerContentReuse(
    callId: string,
    write: { path: string; text: string },
    queryVectors: ReadonlyArray<readonly number[]>,
    floors: ReuseFloors
  ): Promise<OfferedSources> {
    const results = this.shingles.results.filter(
      (hashes) => shingleOverlap(write.text, hashes).ratio >= floors.lexical
    );
    const stored = queryVectors.length > 0 ? await this.untrustedEmbeddings() : [];
    const vectors = (stored as number[][]).filter((vector) =>
      queryVectors.some((query) => cosineSimilarity(query as number[], vector) >= floors.semantic)
    );
    this.reuse.offer(callId, normalizeWorkspaceRelPath(write.path), results, vectors);
    return {
      origins: results.flatMap((hashes) => this.shingles.originOf(hashes) ?? []),
      unattributed:
        vectors.length + results.filter((hashes) => !this.shingles.originOf(hashes)).length
    };
  }

  /** Where the stored result closest to `text` came from (`UntrustedShingleStore.bestOrigin`). */
  bestOrigin(text: string, scope: LedgerScope = "all"): ResultOrigin | undefined {
    return this.shingles.bestOrigin(text, scope);
  }

  /**
   * The user answered the call's question. A yes keeps what it offered for the
   * chat: the hosts of an egress question, the sources of a write question for
   * the file it named.
   */
  settleOffer(callId: string, allowed: boolean): void {
    this.settleEgressOffer(callId, allowed);
    if (this.reuse.settle(callId, allowed)) this.shingles.dropUnapprovedIndexes();
  }

  /** The files a call brought from outside, marked (`TaintedSources.noteArrivals`). */
  noteArrivals(call: ArrivingCall, since?: number): boolean {
    return this.sources.noteArrivals(call, (domain) => this.domainSet.has(domain), since);
  }

  /**
   * The one recording path for a tool result (parent loop and sub-agents):
   * verbatim URLs become egress-allowed, untrusted-origin output is noted, and
   * reading an untrusted source (attachment, tainted file, clone, download)
   * re-enters as untrusted. Returns the provenance to attach to the result.
   */
  noteToolResultFlow(
    toolName: string,
    argumentsJson: string,
    content: string,
    workspaceRoot?: string
  ): ToolResultProvenance {
    this.noteArrivals({ toolName, argumentsJson, content, workspaceRoot });
    this.noteContextUrls(content);
    if (
      capturesExternalPixels(toolName, parseNormalizedToolArguments(argumentsJson || "{}"), content)
    ) {
      this.noteUntrustedVisual();
    }
    const base = buildToolResultProvenance(toolName, content, argumentsJson, workspaceRoot, () =>
      workspaceRoot ? devServersOfSession(workspaceRoot, this.sessionId) : []
    );
    if (base.provenanceClass === "untrusted_origin") {
      const origin = originOfResult(toolName, argumentsJson, content, workspaceRoot);
      this.noteToolResult(base, content, origin);
      return origin.gitHistory ? { ...base, gitHistory: true } : base;
    }
    const reads = readPathsOfCall(
      toolName,
      argumentsJson,
      content,
      hasShingleableText(content)
    ).map((path) => ({
      path,
      text: content,
      foreign: this.sources.isUnderForeignRoot(path, workspaceRoot)
    }));
    if (callListsMatchedFiles(toolName, argumentsJson, content)) {
      const listed = this.sources.listedIn(content, workspaceRoot);
      if (listed) reads.push(listed);
    }
    for (const { path: sourcePath, text, foreign } of reads) {
      const reentry = this.noteNeutralRead(sourcePath, text, workspaceRoot);
      // A file the agent wrote from untrusted text keeps the tool's class: that
      // text was sanitized and embedded when it first arrived, and the ledger
      // entry is what every high-risk / egress check reads. A file under a
      // cloned or downloaded root arrives here for the first time, so it is
      // untrusted itself — sanitized and embedded like any fetched page.
      if (reentry) {
        return {
          ...base,
          ...(foreign ? { provenanceClass: "untrusted_origin" as const } : {}),
          urls: reentry.urls,
          domains: reentry.domains,
          shingleHashes: reentry.shingleHashes,
          ...(reentry.reenteredFromTaintedPath
            ? { reenteredFromTaintedPath: reentry.reenteredFromTaintedPath }
            : {})
        };
      }
    }
    return base;
  }

  noteWrite(path: string, content: string, source?: string): void {
    const normalizedPath = normalizeWorkspaceRelPath(path);
    if (!normalizedPath) return;
    const copiesTainted = source !== undefined && this.hasTaintedPath(source);
    if (copiesTainted || this.assess(content).overlapRatio >= MAJORITY_UNTRUSTED_OVERLAP) {
      this.sources.addPath(normalizedPath);
    }
  }

  noteNeutralRead(
    path: string,
    content: string,
    workspaceRoot?: string
  ): ToolResultProvenance | null {
    const provenance = this.sources.reentryProvenance(path, content, workspaceRoot);
    if (provenance) this.noteToolResult(provenance, content);
    return provenance;
  }

  hasTaintedPath(path: string): boolean {
    return this.sources.hasTaintedPath(path);
  }

  /** The marks on what a download or clone brought, by identity and content (`foreign-marks.ts`). */
  get foreignMarks(): ForeignMarks {
    return this.sources.marks;
  }

  assess(
    text: string,
    scope: LedgerScope = "all"
  ): {
    overlapRatio: number;
    matchedShingleCount: number;
    totalShingles: number;
    matchedDomains: string[];
  } {
    const overlap = shingleOverlap(text, this.shingles.merged(scope));
    const { domains } = extractUrlsAndDomains(text);
    const matchedDomains = domains.filter((domain) => this.domainSet.has(domain));
    return {
      overlapRatio: overlap.ratio,
      matchedShingleCount: overlap.matched,
      totalShingles: overlap.total,
      matchedDomains
    };
  }

  /** Whether a stretch of `text` one shingle long stands in untrusted content as it is. */
  holdsStretchOf(text: string): boolean {
    return this.shingles.holdsStretchOf(text);
  }

  snapshot(): {
    shingleCount: number;
    urlCount: number;
    domainCount: number;
    taintedPathCount: number;
  } {
    return {
      shingleCount: this.shingles.total,
      urlCount: this.urlOrder.length,
      domainCount: this.domainOrder.length,
      taintedPathCount: this.sources.pathCount
    };
  }
}

export type { SubmitUntrustedInput };
