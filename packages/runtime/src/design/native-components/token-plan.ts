import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { isTestFilePath } from "../../tools/workspace/workspace-scan-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { NativeToken } from "./tokens.js";
import { canonical, kebab, memberKey, sameValue, type WebToken } from "./web-tokens.js";

/**
 * Whether a native client shares its tokens with a web client of the same
 * repo, decided from the code and nothing else: a test that reads the native
 * token file next to a web token file (a parity test), or enough same-named
 * tokens with identical values. Shared tokens are written once under the web
 * client's name; the native client's own tokens keep a name of their own; a
 * token both clients declare with different values is reported, not merged.
 * Names of products, folders or clients play no part.
 */

/**
 * Same-named tokens with identical values that show two clients draw from one set; a single coincidence (`black`, `0`) is not.
 * @provenance design
 */
const MIN_AGREEING_TOKENS = 3;
/**
 * Share of the same-named tokens that must agree: the odd drifted value does not split a set, a different palette does.
 * @provenance design
 */
const MIN_AGREEMENT_RATIO = 0.8;
/**
 * Test files read for a parity test.
 * @provenance cap
 */
const MAX_TEST_FILES = 10_000;
/**
 * A test file larger than this is data, not a test that reads two token files.
 * @provenance cap
 */
const MAX_TEST_BYTES = 256 * 1024;

export type TokenStatus = "shared" | "differs" | "native";

export interface PlannedToken {
  token: NativeToken;
  status: TokenStatus;
  /** The custom property it is written as: the web client's for a shared one. */
  cssName: string;
  /** The web token it was matched with (the identical one when shared). */
  web?: WebToken;
}

export interface ClientEvidence {
  /** The native token file. */
  file: string;
  shared: boolean;
  /** Tokens with a same-named web token and an identical value. */
  agreeing: number;
  /** Same-named tokens with another value. */
  differing: number;
  /** Test files that read this file together with a web token file. */
  tests: string[];
}

export interface TokenPlan {
  tokens: PlannedToken[];
  clients: ClientEvidence[];
}

const values = (token: NativeToken): string[] => [token.value, ...(token.dark ? [token.dark] : [])];

/** The same-named web tokens of the kind a native token can be compared with. */
function counterparts(token: NativeToken, web: readonly WebToken[]): WebToken[] {
  const key = memberKey(token.name);
  const color = token.kind === "color";
  return web.filter(
    (candidate) => memberKey(candidate.key) === key && (candidate.kind === "color") === color
  );
}

function agrees(token: NativeToken, matches: readonly WebToken[]): WebToken | null {
  const forms = values(token).map(canonical);
  if (forms.some((form) => form === null)) return null;
  const hits = forms.map((form) => matches.find((match) => sameValue(match, form!)));
  return hits.every(Boolean) ? hits[0]! : null;
}

function nativeName(token: NativeToken): string {
  return `--${kebab(token.owner)}-${kebab(token.name)}`;
}

/** The plan for `native` tokens against `web` tokens, given the parity tests found. */
export function planTokens(
  native: readonly NativeToken[],
  web: readonly WebToken[],
  tests: ReadonlyMap<string, string[]>
): TokenPlan {
  const clients: ClientEvidence[] = [];
  const taken = new Set<string>();
  const planned: PlannedToken[] = [];
  for (const file of [...new Set(native.map((token) => token.file))]) {
    const own = native.filter((token) => token.file === file);
    const matched = own.map((token) => ({ token, matches: counterparts(token, web) }));
    const verdicts = matched.map((entry) => ({
      ...entry,
      same: agrees(entry.token, entry.matches)
    }));
    const agreeing = verdicts.filter((entry) => entry.same).length;
    const differing = verdicts.filter((entry) => entry.matches.length > 0 && !entry.same).length;
    const fileTests = tests.get(file) ?? [];
    const shared =
      fileTests.length > 0 ||
      (agreeing >= MIN_AGREEING_TOKENS && agreeing / (agreeing + differing) >= MIN_AGREEMENT_RATIO);
    clients.push({ file, shared, agreeing, differing, tests: fileTests });
    for (const { token, matches, same } of verdicts) {
      const reuse = shared && same ? same : null;
      const wanted = reuse ? reuse.cssName : nativeName(token);
      const name = taken.has(wanted) ? nativeName(token) : wanted;
      taken.add(name);
      planned.push({
        token,
        status: reuse ? "shared" : shared && matches.length > 0 ? "differs" : "native",
        cssName: name,
        ...(reuse ? { web: reuse } : shared && matches[0] ? { web: matches[0] } : {})
      });
    }
  }
  return { tokens: planned, clients };
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `text` names `file`: its base name with the extension, or its stem as a quoted module path segment. */
function mentions(text: string, file: string): boolean {
  const base = path.posix.basename(file);
  if (text.includes(base)) return true;
  const stem = base.replace(/\.[^.]+$/, "");
  return stem.length > 0 && new RegExp(`["'/]${escapeRegExp(stem)}["']`).test(text);
}

/**
 * Test files that read a native token file together with a web token file:
 * the tests that pin one client's values to the other's. Keyed by the native
 * token file, each with the test files that name it.
 */
export async function findParityTests(
  root: string,
  files: readonly string[],
  nativeFiles: readonly string[],
  webFiles: readonly string[]
): Promise<Map<string, string[]>> {
  const found = new Map<string, string[]>();
  if (nativeFiles.length === 0 || webFiles.length === 0) return found;
  // A test comparing native and web tokens sits beside the token file it reads: those are read first.
  const near = new Set(webFiles.map((file) => path.posix.dirname(file)));
  const candidates = files
    .filter((file) => isTestFilePath(file) && /\.(?:[cm]?[jt]sx?|swift|kt)$/i.test(file))
    .sort(
      (a, b) => Number(near.has(path.posix.dirname(b))) - Number(near.has(path.posix.dirname(a)))
    );
  for (const test of candidates.slice(0, MAX_TEST_FILES)) {
    try {
      const abs = path.join(root, test);
      if ((await stat(abs)).size > MAX_TEST_BYTES) continue;
      const text = await readFile(abs, "utf8");
      if (!webFiles.some((web) => mentions(text, web))) continue;
      for (const nativeFile of nativeFiles) {
        if (mentions(text, nativeFile))
          found.set(nativeFile, [...(found.get(nativeFile) ?? []), test]);
      }
    } catch (error) {
      noteSuppressedError("design-native-components.parity-tests", error, "probe");
    }
  }
  return found;
}
