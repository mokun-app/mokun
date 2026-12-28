import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import type * as Diff from "diff";
import { resolveRuntimeAssetPath } from "./runtime-asset-path.js";
import { loadOnce } from "../utils/load-once.js";

const requireOwn = createRequire(import.meta.url);
const diffLibrary = loadOnce(() => requireOwn("diff") as typeof Diff);

interface TrackedDocument {
  hashes: Uint32Array;
  anchors: string[];
  usedWords: Set<string>;
  availablePool?: string[];
}

export class AnchorStateManager {
  private static storage = new Map<string, Map<string, TrackedDocument>>();
  private static dictionary: string[] = [];
  private static readonly MAX_TRACKED_LINES = 50_000; // @provenance cap
  private static readonly MAX_TRACKED_FILES = 1024; // @provenance cap
  private static readonly MAX_TRACKED_TASKS = 50; // @provenance cap

  private static computeHashes(lines: string[]): Uint32Array {
    const hashes = new Uint32Array(lines.length);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      let h = 2_166_136_261;
      for (let j = 0; j < line.length; j++) {
        h = Math.imul(h ^ line.charCodeAt(j), 16_777_619);
      }
      hashes[i] = h >>> 0;
    }
    return hashes;
  }

  private static getDictionary(): string[] {
    if (AnchorStateManager.dictionary.length === 0) {
      const dictionaryPath = resolveRuntimeAssetPath("workspace/hash-anchors.dict");
      if (dictionaryPath) {
        AnchorStateManager.dictionary = readFileSync(dictionaryPath, "utf8")
          .split(/\r?\n/)
          .filter(Boolean);
      }
      if (AnchorStateManager.dictionary.length === 0) {
        AnchorStateManager.dictionary = ["alpha", "beta", "gamma", "delta", "epsilon"];
      }
    }
    return AnchorStateManager.dictionary;
  }

  private static refill(usedWords: Set<string>, pool: string[]): void {
    const dict = AnchorStateManager.getDictionary();
    const dictLen = dict.length;
    const newWords: string[] = [];

    let attempts = 0;
    while (newWords.length < 10_000 && attempts < 50_000) {
      const w1 = dict[Math.floor(Math.random() * dictLen)]!;
      const w2 = dict[Math.floor(Math.random() * dictLen)]!;
      const word = `${w1}${w2}`;
      if (!usedWords.has(word)) newWords.push(word);
      attempts++;
    }

    if (newWords.length < 100) {
      for (let i = 0; i < 100; i++) {
        const w1 = dict[Math.floor(Math.random() * dictLen)]!;
        const w2 = dict[Math.floor(Math.random() * dictLen)]!;
        const w3 = dict[Math.floor(Math.random() * dictLen)]!;
        const word = `${w1}${w2}${w3}`;
        if (!usedWords.has(word)) newWords.push(word);
      }
    }

    for (let i = newWords.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [newWords[i], newWords[j]] = [newWords[j]!, newWords[i]!];
    }
    pool.push(...newWords);
  }

  private static getUniqueWord(usedWords: Set<string>, pool: string[]): string {
    while (true) {
      if (pool.length === 0) AnchorStateManager.refill(usedWords, pool);
      const word = pool.pop()!;
      if (!usedWords.has(word)) return word;
    }
  }

  private static getTaskState(taskId = "default"): Map<string, TrackedDocument> {
    let state = AnchorStateManager.storage.get(taskId);
    if (!state) {
      state = new Map<string, TrackedDocument>();
      AnchorStateManager.storage.set(taskId, state);
      if (AnchorStateManager.storage.size > AnchorStateManager.MAX_TRACKED_TASKS) {
        const oldestTaskId = AnchorStateManager.storage.keys().next().value;
        if (oldestTaskId !== undefined) AnchorStateManager.storage.delete(oldestTaskId);
      }
    } else {
      AnchorStateManager.storage.delete(taskId);
      AnchorStateManager.storage.set(taskId, state);
    }
    return state;
  }

  /** The anchors of exactly these lines, without tracking or changing anything; undefined otherwise. */
  public static peek(
    absolutePath: string,
    currentLines: string[],
    taskId = "default"
  ): string[] | undefined {
    if (currentLines.length > AnchorStateManager.MAX_TRACKED_LINES) {
      return currentLines.map((_, i) => `L${i + 1}`);
    }
    const tracked = AnchorStateManager.storage.get(taskId)?.get(absolutePath);
    if (!tracked || tracked.hashes.length !== currentLines.length) return undefined;
    const hashes = AnchorStateManager.computeHashes(currentLines);
    return hashes.every((hash, i) => hash === tracked.hashes[i]) ? tracked.anchors : undefined;
  }

  public static reconcile(absolutePath: string, currentLines: string[], taskId?: string): string[] {
    if (currentLines.length > AnchorStateManager.MAX_TRACKED_LINES) {
      return currentLines.map((_, i) => `L${i + 1}`);
    }

    const state = AnchorStateManager.getTaskState(taskId);
    const currentHashes = AnchorStateManager.computeHashes(currentLines);
    let tracked = state.get(absolutePath);

    if (tracked && tracked.hashes.length === currentHashes.length) {
      let identical = true;
      for (let i = 0; i < currentHashes.length; i++) {
        if (tracked.hashes[i] !== currentHashes[i]) {
          identical = false;
          break;
        }
      }
      if (identical) {
        AnchorStateManager.updateState(absolutePath, tracked, taskId);
        return tracked.anchors;
      }
    }

    if (!tracked) {
      tracked = AnchorStateManager.freshDocument(currentLines, currentHashes);
      AnchorStateManager.updateState(absolutePath, tracked, taskId);
      return tracked.anchors;
    }

    tracked = AnchorStateManager.carryAnchors(tracked, currentHashes);
    AnchorStateManager.updateState(absolutePath, tracked, taskId);
    return tracked.anchors;
  }

  private static shuffle(pool: string[]): void {
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }
  }

  /** A document seen for the first time: every line takes an unused word from a shuffled pool. */
  private static freshDocument(
    currentLines: string[],
    currentHashes: TrackedDocument["hashes"]
  ): TrackedDocument {
    const usedWords = new Set<string>();
    const pool = [...AnchorStateManager.getDictionary()];
    AnchorStateManager.shuffle(pool);

    const anchors = currentLines.map(() => {
      const w = AnchorStateManager.getUniqueWord(usedWords, pool);
      usedWords.add(w);
      return w;
    });

    return { hashes: currentHashes, anchors, usedWords, availablePool: pool };
  }

  /** Unchanged lines keep their anchor; added lines take new words. */
  private static carryAnchors(
    tracked: TrackedDocument,
    currentHashes: TrackedDocument["hashes"]
  ): TrackedDocument {
    const changes = diffLibrary().diffArrays(Array.from(tracked.hashes), Array.from(currentHashes));

    const newAnchors: string[] = [];
    const newUsedWords = new Set<string>(tracked.usedWords);
    const pool = tracked.availablePool ?? [];
    if (pool.length === 0 && newUsedWords.size < AnchorStateManager.getDictionary().length) {
      const dict = AnchorStateManager.getDictionary();
      for (const word of dict) {
        if (!newUsedWords.has(word)) pool.push(word);
      }
      AnchorStateManager.shuffle(pool);
    }

    let oldIdx = 0;
    for (const change of changes) {
      if (change.added) {
        for (let i = 0; i < (change.count ?? 0); i++) {
          const word = AnchorStateManager.getUniqueWord(newUsedWords, pool);
          newAnchors.push(word);
          newUsedWords.add(word);
        }
      } else if (change.removed) {
        oldIdx += change.count ?? 0;
      } else {
        for (let i = 0; i < (change.count ?? 0); i++) {
          const preservedWord = tracked.anchors[oldIdx]!;
          newAnchors.push(preservedWord);
          newUsedWords.add(preservedWord);
          oldIdx++;
        }
      }
    }

    return {
      hashes: currentHashes,
      anchors: newAnchors,
      usedWords: newUsedWords,
      availablePool: pool
    };
  }

  private static updateState(
    absolutePath: string,
    document: TrackedDocument,
    taskId?: string
  ): void {
    const state = AnchorStateManager.getTaskState(taskId);
    state.delete(absolutePath);
    state.set(absolutePath, document);
    if (state.size > AnchorStateManager.MAX_TRACKED_FILES) {
      const oldestKey = state.keys().next().value;
      if (oldestKey !== undefined) state.delete(oldestKey);
    }
  }

  public static getAnchors(absolutePath: string, taskId?: string): string[] | null {
    return AnchorStateManager.getTaskState(taskId).get(absolutePath)?.anchors ?? null;
  }

  public static clearState(absolutePath: string, taskId?: string): void {
    AnchorStateManager.getTaskState(taskId).delete(absolutePath);
  }

  public static reset(taskId?: string): void {
    if (taskId) AnchorStateManager.storage.delete(taskId);
    else AnchorStateManager.storage.clear();
  }
}

export function hashLinesStateful(absolutePath: string, content: string, taskId?: string): string {
  if (!content) return "";
  const lines = content.split(/\r?\n/);
  const anchors = AnchorStateManager.reconcile(absolutePath, lines, taskId);
  return lines.map((line, index) => `${anchors[index]}§${line}`).join("\n");
}
