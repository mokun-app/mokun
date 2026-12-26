/** The design tokens of the Swift side, and which of them the web client of the same repo shares. */

import { findWorkspaceFiles, isTestFilePath } from "../../workspace/workspace-scan-utils.js";
import type { SwiftCodebase } from "./read-codebase.js";
import { walk, type Expr } from "./swift-expr.js";
import { findParityTests, planTokens, type TokenPlan } from "./token-plan.js";
import { createTokenIndex, type NativeToken, type TokenIndex } from "./tokens.js";
import { readModuleTokens, webTokensFromJson, type WebToken } from "./web-tokens.js";

/**
 * Tokens written.
 * @provenance cap
 */
const MAX_NATIVE_TOKENS = 400;
/**
 * Files listed in the web client of a repo that also has a native one.
 * @provenance cap
 */
export const MAX_WEB_FILES = 20_000;
export const nativeUrl = (token: NativeToken): string => `${token.owner}.${token.name}`;

/** Token candidates that are design tokens: every color, and a number that some view reads. */
function designTokens(
  code: SwiftCodebase,
  all: readonly NativeToken[],
  reads: (expr: Expr) => NativeToken | null
): NativeToken[] {
  const referenced = new Set<string>();
  const visit = (expr: Expr): void => {
    const token = expr.k === "path" ? reads(expr) : null;
    if (token) referenced.add(nativeUrl(token));
  };
  for (const view of code.views) {
    for (const statement of [...view.body, ...[...view.helpers.values()].flat()])
      walk(statement, visit);
  }
  return all
    .filter((token) => token.kind === "color" || referenced.has(nativeUrl(token)))
    .slice(0, MAX_NATIVE_TOKENS);
}

async function webSide(
  root: string,
  webJson: Record<string, unknown> | null
): Promise<{ tokens: WebToken[]; files: string[] }> {
  const listed = await findWorkspaceFiles({
    workspaceRoot: root,
    limit: MAX_WEB_FILES,
    filePattern: /\.(?:[cm]?[jt]sx?|css)$/i
  });
  const modules = listed.filter(
    (file) => !isTestFilePath(file) && /\.(?:[cm]?[jt]sx?)$/i.test(file) && !/\.d\.ts$/.test(file)
  );
  const fromModules = await readModuleTokens(root, modules);
  const tokenFiles = [
    ...new Set([
      ...fromModules.map((token) => token.file),
      ...listed.filter((file) => file.endsWith(".css"))
    ])
  ];
  return {
    tokens: [...webTokensFromJson(webJson), ...fromModules],
    files: [...tokenFiles, ...listed.filter(isTestFilePath)]
  };
}

export interface Prepared {
  code: SwiftCodebase;
  index: TokenIndex;
  tokens: NativeToken[];
  plan: TokenPlan;
  /** The planned token by `owner.name`. */
  planned: ReadonlyMap<string, TokenPlan["tokens"][number]>;
}

/** Reads the tokens of the Swift side and decides which of them the web client shares. */
export async function prepare(
  root: string,
  webJson: Record<string, unknown> | null,
  code: SwiftCodebase
): Promise<Prepared> {
  const index = createTokenIndex(code.members);
  const tokens = designTokens(code, index.tokens, (expr) => index.reference(expr, ""));
  const web = await webSide(root, webJson);
  const nativeFiles = [...new Set(tokens.map((token) => token.file))];
  const webFiles = [
    ...new Set(web.tokens.map((token) => token.file).filter((file) => file !== "stylesheet")),
    ...web.files.filter((file) => file.endsWith(".css"))
  ];
  const tests = await findParityTests(root, web.files, nativeFiles, webFiles);
  const plan = planTokens(tokens, web.tokens, tests);
  return {
    code,
    index,
    tokens,
    plan,
    planned: new Map(plan.tokens.map((entry) => [nativeUrl(entry.token), entry]))
  };
}
