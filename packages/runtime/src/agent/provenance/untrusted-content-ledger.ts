import { normalizeWorkspaceRelPath } from "../../tools/workspace/workspace-scan-utils.js";
import { foreignSourcePathsFromCall } from "./foreign-source-paths.js";
import { listedFileBlocks } from "./listed-file-blocks.js";
import { callListsMatchedFiles, capturesExternalPixels, readPathsOfCall } from "./result-origin.js";
import {
  buildShingleHashes,
  buildToolResultProvenance,
  extractUrlsAndDomains,
  hasShingleableText,
  shingleOverlap
} from "./tool-result-provenance.js";
import type { ToolResultProvenance } from "./types.js";
import { EgressGrants } from "./egress-grants.js";
import { ReuseAllowances } from "./reuse-allowances.js";
import { SeenUrls } from "./seen-urls.js";
import { UntrustedEmbeddings } from "./untrusted-embeddings.js";
import { downloadedPathsFromToolResult } from "./shell-retrieval.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";
import { cosineSimilarity } from "../../embeddings/contrastive-match.js";
import {
  appendBounded,
  rootRelativePath,
  singlePageOf,
  type OfferedSources,
  type ResultOrigin
} from "./ledger-support.js";
import { trimTrailing } from "../../utils/char-trim.js";

export type { OfferedSources, ResultOrigin } from "./ledger-support.js";

/**
 * Shingle hashes kept per run: 4 bytes each, 512 KiB, and the merged index a
 * lookup searches is the same size again, so 1.0 MiB in all (the 16,384 hashes
 * of 64 bytes this replaces were 1.0 MB). A result keeps up to 32,768
 * (`tool-result-provenance.ts`), so this holds four of the longest, seven pages
 * of 200,000 characters and five hundred results of ordinary length (3,000
 * characters, 250 shingles). The oldest results go first. Measured with 126,000
 * hashes: rebuilding the index after a change 3.3 ms, scoring a candidate against
 * it 1.6 ms, noting a result of 40,000 characters and scoring 16 ms.
 * @provenance measured
 */
const MAX_LEDGER_SHINGLES = 131_072;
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

/** What a submit's starter declares as outside content: prose, files, and folders whose contents are foreign. */
export interface SubmitUntrustedInput {
  text?: string;
  sourcePaths?: readonly string[];
  foreignRoots?: readonly string[];
}

export class UntrustedContentLedger {
  /** Shingle hashes of each untrusted result, oldest first. */
  private readonly shingleResults: Uint32Array[] = [];
  private shingleTotal = 0;
  /** Where each stored result came from (absent for attachments and re-read files); leaves with its result. */
  private readonly originOfResult = new WeakMap<Uint32Array, ResultOrigin>();
  /** Every stored hash, ascending; rebuilt when a lookup follows a change. */
  private shingleIndex: Uint32Array | null = null;
  private readonly urlOrder: string[] = [];
  private readonly urlSet = new Set<string>();
  private readonly domainOrder: string[] = [];
  private readonly domainSet = new Set<string>();
  private readonly taintedPaths = new Set<string>();
  /** Directories and files a clone or download filled with other people's content (read-only taint: running them is not gated). */
  private readonly foreignRoots = new Set<string>();
  private readonly seenUrls = new SeenUrls();
  private readonly egress = new EgressGrants();
  private readonly embeddings = new UntrustedEmbeddings();
  private readonly reuse = new ReuseAllowances();
  private untrustedVisual = false;
  /** Per file: the merged index without its allowed results; emptied with `shingleIndex`. */
  private readonly unapprovedShingleIndex = new Map<string, Uint32Array>();

  noteToolResult(provenance: ToolResultProvenance, _content: string, origin?: ResultOrigin): void {
    if (provenance.provenanceClass !== "untrusted_origin") return;
    this.noteShingles(provenance.shingleHashes);
    if (origin && provenance.shingleHashes.length > 0) {
      this.originOfResult.set(provenance.shingleHashes, origin);
    }
    appendBounded(this.urlOrder, this.urlSet, provenance.urls, MAX_LEDGER_URLS);
    appendBounded(this.domainOrder, this.domainSet, provenance.domains, MAX_LEDGER_DOMAINS);
  }

  private noteShingles(hashes: Uint32Array): void {
    if (hashes.length === 0) return;
    this.shingleResults.push(hashes);
    this.shingleTotal += hashes.length;
    while (this.shingleTotal > MAX_LEDGER_SHINGLES && this.shingleResults.length > 1) {
      this.shingleTotal -= this.shingleResults.shift()!.length;
    }
    this.shingleIndex = null;
    this.unapprovedShingleIndex.clear();
  }

  private mergedShingles(scope: LedgerScope = "all"): Uint32Array {
    // A file without an allowance reads everything.
    const allowed = scope === "all" ? undefined : this.reuse.allowanceFor(scope.approvedFor);
    const key = allowed && scope !== "all" ? scope.approvedFor : undefined;
    const cached = key === undefined ? this.shingleIndex : this.unapprovedShingleIndex.get(key);
    if (cached) return cached;
    const results = allowed
      ? this.shingleResults.filter((hashes) => !allowed.results.has(hashes))
      : this.shingleResults;
    const merged = new Uint32Array(results.reduce((sum, hashes) => sum + hashes.length, 0));
    let at = 0;
    for (const hashes of results) {
      merged.set(hashes, at);
      at += hashes.length;
    }
    merged.sort();
    if (key === undefined) this.shingleIndex = merged;
    else this.unapprovedShingleIndex.set(key, merged);
    return merged;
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

  /**
   * Mark a source file untrusted by origin (a user attachment). The shingle
   * ledger keeps one result's shingles only up to its cap; registering the path
   * means every later tool read of ANY part of it re-enters as untrusted.
   */
  noteTaintedSource(path: string): void {
    const normalizedPath = normalizeWorkspaceRelPath(path);
    if (normalizedPath) this.taintedPaths.add(normalizedPath);
  }

  /** Mark a clone / download location foreign: reading anything under it re-enters as untrusted. */
  noteForeignSource(path: string, workspaceRoot?: string): void {
    const root = rootRelativePath(path, workspaceRoot);
    if (root && root !== "." && root !== "..") this.foreignRoots.add(root);
  }

  /** Record URLs a tool result showed verbatim (search hits, page links, file text). */
  noteContextUrls(content: string): void {
    this.seenUrls.noteContent(content);
  }

  /** Pixels from an untrusted source entered the context (attachment / web screenshot). */
  noteUntrustedVisual(): void {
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
      this.shingleResults.length > 0 ||
      this.urlOrder.length > 0 ||
      this.domainOrder.length > 0 ||
      this.taintedPaths.size > 0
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
    const results = this.shingleResults.filter(
      (hashes) => shingleOverlap(write.text, hashes).ratio >= floors.lexical
    );
    const stored = queryVectors.length > 0 ? await this.untrustedEmbeddings() : [];
    const vectors = (stored as number[][]).filter((vector) =>
      queryVectors.some((query) => cosineSimilarity(query as number[], vector) >= floors.semantic)
    );
    this.reuse.offer(callId, normalizeWorkspaceRelPath(write.path), results, vectors);
    return {
      origins: results.flatMap((hashes) => this.originOfResult.get(hashes) ?? []),
      unattributed:
        vectors.length + results.filter((hashes) => !this.originOfResult.has(hashes)).length
    };
  }

  /**
   * The stored result that holds most of `text`'s shingles, and where it came
   * from; undefined when none matches or the best one has no recorded origin.
   * The same scope the assessment ran in, so an allowed source is not named.
   */
  bestOrigin(text: string, scope: LedgerScope = "all"): ResultOrigin | undefined {
    const allowed = scope === "all" ? undefined : this.reuse.allowanceFor(scope.approvedFor);
    let best: { matched: number; hashes: Uint32Array } | undefined;
    for (const hashes of this.shingleResults) {
      if (allowed?.results.has(hashes)) continue;
      const { matched } = shingleOverlap(text, hashes);
      if (matched > (best?.matched ?? 0)) best = { matched, hashes };
    }
    return best ? this.originOfResult.get(best.hashes) : undefined;
  }

  /**
   * The user answered the call's question. A yes keeps what it offered for the
   * chat: the hosts of an egress question, the sources of a write question for
   * the file it named.
   */
  settleOffer(callId: string, allowed: boolean): void {
    this.settleEgressOffer(callId, allowed);
    if (this.reuse.settle(callId, allowed)) this.unapprovedShingleIndex.clear();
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
    // A file fetched from an untrusted domain is untrusted by origin: reading it
    // re-enters as untrusted, running it needs the user (high-risk guard).
    for (const path of downloadedPathsFromToolResult(toolName, argumentsJson, content, (domain) =>
      this.domainSet.has(domain)
    )) {
      this.noteTaintedSource(path);
    }
    for (const path of foreignSourcePathsFromCall(toolName, argumentsJson, content)) {
      this.noteForeignSource(path, workspaceRoot);
    }
    this.noteContextUrls(content);
    if (
      capturesExternalPixels(toolName, parseNormalizedToolArguments(argumentsJson || "{}"), content)
    ) {
      this.noteUntrustedVisual();
    }
    const base = buildToolResultProvenance(toolName, content, argumentsJson, workspaceRoot);
    if (base.provenanceClass === "untrusted_origin") {
      const url = singlePageOf(toolName, argumentsJson, workspaceRoot);
      this.noteToolResult(base, content, { tool: toolName, ...(url ? { url } : {}) });
      return base;
    }
    const reads = readPathsOfCall(
      toolName,
      argumentsJson,
      content,
      hasShingleableText(content)
    ).map((path) => ({
      path,
      text: content,
      foreign: this.isUnderForeignRoot(path, workspaceRoot)
    }));
    if (callListsMatchedFiles(toolName, argumentsJson, content)) {
      const listed = this.untrustedListedIn(content, workspaceRoot);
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

  noteWrite(path: string, content: string): void {
    const normalizedPath = normalizeWorkspaceRelPath(path);
    if (!normalizedPath) return;
    if (this.assess(content).overlapRatio >= MAJORITY_UNTRUSTED_OVERLAP) {
      this.taintedPaths.add(normalizedPath);
    }
  }

  noteNeutralRead(
    path: string,
    content: string,
    workspaceRoot?: string
  ): ToolResultProvenance | null {
    const normalizedPath = normalizeWorkspaceRelPath(path);
    if (!normalizedPath) return null;
    if (!this.isUnderForeignRoot(path, workspaceRoot) && !this.taintedPaths.has(normalizedPath)) {
      return null;
    }
    const { urls, domains } = extractUrlsAndDomains(content);
    const shingleHashes = buildShingleHashes(content);
    const provenance: ToolResultProvenance = {
      toolName: "tainted_path_reentry",
      provenanceClass: "untrusted_origin",
      urls,
      domains,
      shingleHashes,
      reenteredFromTaintedPath: normalizedPath
    };
    this.noteToolResult(provenance, content);
    return provenance;
  }

  /**
   * The lines of a search result that belong to tainted files or foreign roots
   * (what the search read of them), found by the result's structure; null when
   * it lists none.
   */
  private untrustedListedIn(
    content: string,
    workspaceRoot?: string
  ): { path: string; text: string; foreign: boolean } | null {
    const root = workspaceRoot ? trimTrailing(normalizeWorkspaceRelPath(workspaceRoot), "/") : "";
    let first: string | undefined;
    let foreign = false;
    const texts: string[] = [];
    for (const block of listedFileBlocks(content)) {
      const relative = rootRelativePath(block.path, workspaceRoot);
      const underForeign = this.isUnderForeignRoot(block.path, workspaceRoot);
      const tainted = [
        normalizeWorkspaceRelPath(block.path),
        relative,
        root ? `${root}/${relative}` : relative
      ].find((candidate) => this.taintedPaths.has(candidate));
      if (!underForeign && tainted === undefined) continue;
      first ??= underForeign ? block.path : tainted;
      foreign ||= underForeign;
      texts.push(block.text);
    }
    return first === undefined ? null : { path: first, text: texts.join("\n"), foreign };
  }

  private isUnderForeignRoot(path: string, workspaceRoot?: string): boolean {
    const relative = rootRelativePath(path, workspaceRoot);
    return [...this.foreignRoots].some(
      (root) => relative === root || relative.startsWith(`${root}/`)
    );
  }

  hasTaintedPath(path: string): boolean {
    return this.taintedPaths.has(normalizeWorkspaceRelPath(path));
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
    const overlap = shingleOverlap(text, this.mergedShingles(scope));
    const { domains } = extractUrlsAndDomains(text);
    const matchedDomains = domains.filter((domain) => this.domainSet.has(domain));
    return {
      overlapRatio: overlap.ratio,
      matchedShingleCount: overlap.matched,
      totalShingles: overlap.total,
      matchedDomains
    };
  }

  snapshot(): {
    shingleCount: number;
    urlCount: number;
    domainCount: number;
    taintedPathCount: number;
  } {
    return {
      shingleCount: this.shingleTotal,
      urlCount: this.urlOrder.length,
      domainCount: this.domainOrder.length,
      taintedPathCount: this.taintedPaths.size
    };
  }
}
