/**
 * Per-file AST detectors that `product-source-scan.mjs` runs next to its own
 * (function length, history, numeric constants). Each detector takes one parsed
 * source file and returns `{ line, key }` sites; `structural-debt.inventory.test.ts`
 * counts them per file against `source-rules.baseline.json`, so a class can only
 * shrink. Matching is on the syntax tree, never on source text; the one
 * exception is comment text, which is the thing being judged.
 */

import ts from "typescript";

const SKIP_WRAPPERS = new Set([
  ts.SyntaxKind.ParenthesizedExpression,
  ts.SyntaxKind.AsExpression,
  ts.SyntaxKind.SatisfiesExpression,
  ts.SyntaxKind.NonNullExpression,
  ts.SyntaxKind.TypeAssertionExpression
]);

function strip(node) {
  let current = node;
  while (current && SKIP_WRAPPERS.has(current.kind)) current = current.expression;
  return current;
}

function lineAt(sf, node) {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

/** Property or identifier name of a name node (`a`, `"a"`, `[“a”]`), else undefined. */
function nameText(name) {
  if (!name) return undefined;
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text;
  return undefined;
}

// ------------------------------------------------------ numeric blind spots

const EXEMPT_VALUES = new Set([-1, 0, 1, 2]);
const ARITHMETIC = new Set([
  ts.SyntaxKind.PlusToken,
  ts.SyntaxKind.MinusToken,
  ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.SlashToken,
  ts.SyntaxKind.PercentToken,
  ts.SyntaxKind.AsteriskAsteriskToken
]);
const PROVENANCE_ANY = /@provenance\s+\w+/;

/** `{ literals, value }` for arithmetic over numeric literals and identifiers, else undefined. */
function numberShape(node) {
  const expr = strip(node);
  if (!expr) return undefined;
  if (ts.isNumericLiteral(expr)) return { literals: 1, value: Number(expr.text.replace(/_/g, "")) };
  if (ts.isIdentifier(expr)) return { literals: 0 };
  if (ts.isPrefixUnaryExpression(expr)) {
    const inner = numberShape(expr.operand);
    if (!inner || expr.operator !== ts.SyntaxKind.MinusToken) return inner;
    return {
      literals: inner.literals,
      value: inner.value === undefined ? undefined : -inner.value
    };
  }
  if (ts.isBinaryExpression(expr) && ARITHMETIC.has(expr.operatorToken.kind)) {
    const left = numberShape(expr.left);
    const right = numberShape(expr.right);
    return left && right ? { literals: left.literals + right.literals } : undefined;
  }
  return undefined;
}

/** A tunable number: at least one literal, and not a lone index / flag / half. */
function isTunableNumber(node) {
  const shape = numberShape(node);
  if (!shape || shape.literals === 0) return false;
  return !(shape.value !== undefined && EXEMPT_VALUES.has(shape.value));
}

/** Callee name → index of the duration argument. `AbortSignal.timeout` is `timeout`. */
const TIMER_CALLS = new Map([
  ["setTimeout", 1],
  ["setInterval", 1],
  ["sleep", 0],
  ["delay", 0],
  ["timeout", 0]
]);
const TIMER_PROPERTY =
  /^(?:timeout|timeoutMs|deadlineMs|delayMs|intervalMs|[a-z][A-Za-z]*TimeoutMs|[a-z][A-Za-z]*Timeout)$/;

function calleeLast(call) {
  const callee = strip(call.expression);
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return undefined;
}

/** Numeric literals handed straight to a timer / deadline: `setTimeout(fn, 900)`, `{ timeoutMs: 4_000 }`. */
export function timerLiterals(sf) {
  const found = [];
  walk(sf, (node) => {
    if (ts.isCallExpression(node)) {
      const name = calleeLast(node);
      const index = name === undefined ? undefined : TIMER_CALLS.get(name);
      const arg = index === undefined ? undefined : node.arguments[index];
      if (arg && isTunableNumber(arg)) found.push({ line: lineAt(sf, arg), key: `${name}()` });
    } else if (ts.isPropertyAssignment(node)) {
      const name = nameText(node.name);
      if (name && TIMER_PROPERTY.test(name) && isTunableNumber(node.initializer)) {
        found.push({ line: lineAt(sf, node), key: `{ ${name}: n }` });
      }
    }
  });
  return found;
}

const LIMIT_NAME =
  /(?:[a-z0-9](?:Ms|Limit|Max|Min|Threshold|Budget|Cap|Chars|Tokens|Bytes)|_(?:MS|LIMIT|MAX|MIN|THRESHOLD|BUDGET|CAP|CHARS|TOKENS|BYTES))$/;
const UPPER_SNAKE = /^_?[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;

/** The comments directly above a declaration statement (no blank line between). */
function leadingComments(sf, node) {
  const text = sf.text;
  const ranges = ts.getLeadingCommentRanges(text, node.getFullStart()) ?? [];
  const found = [];
  let boundary = node.getStart(sf);
  for (let i = ranges.length - 1; i >= 0; i -= 1) {
    if ((text.slice(ranges[i].end, boundary).match(/\n/g) ?? []).length > 1) break;
    found.push(text.slice(ranges[i].pos, ranges[i].end));
    boundary = ranges[i].pos;
  }
  return found;
}

/**
 * `const maxChars = 4_000` and friends: a number whose name says it is a limit,
 * deadline or budget, in a function body or under a camelCase name (module-level
 * UPPER_SNAKE constants have their own rule). An `@provenance` tag on the
 * statement, as for a named constant, accepts it.
 */
export function localLimitConstants(sf) {
  const found = [];
  walk(sf, (node) => {
    if (!ts.isVariableStatement(node) || !(node.declarationList.flags & ts.NodeFlags.Const)) return;
    const atModule = node.parent === sf;
    for (const declaration of node.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
      const name = declaration.name.text;
      if (atModule && UPPER_SNAKE.test(name)) continue;
      if (!LIMIT_NAME.test(name) || !isTunableNumber(declaration.initializer)) continue;
      if (leadingComments(sf, node).some((comment) => PROVENANCE_ANY.test(comment))) continue;
      found.push({ line: lineAt(sf, declaration), key: name });
    }
  });
  return found;
}

// ------------------------------------------------- raw tool-argument parsing

function endsInFunctionArguments(node) {
  const expr = strip(node);
  return (
    ts.isPropertyAccessExpression(expr) &&
    expr.name.text === "arguments" &&
    ts.isPropertyAccessExpression(strip(expr.expression)) &&
    strip(expr.expression).name.text === "function"
  );
}

/** The expression with `?? "{}"` / `|| "{}"` fallbacks and wrappers peeled off. */
function peelFallback(node) {
  let expr = strip(node);
  while (
    ts.isBinaryExpression(expr) &&
    (expr.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
      expr.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  ) {
    expr = strip(expr.left);
  }
  return expr;
}

/**
 * `JSON.parse(call.function.arguments)`, directly or through a local alias
 * (`const raw = call.function.arguments`, `const { arguments: raw } = call.function`):
 * the provider's argument string must go through the airlock's normalizer.
 */
export function rawToolArgumentParses(sf) {
  const aliases = new Set();
  walk(sf, (node) => {
    if (!ts.isVariableDeclaration(node) || !node.initializer) return;
    if (ts.isIdentifier(node.name) && endsInFunctionArguments(peelFallback(node.initializer))) {
      aliases.add(node.name.text);
    } else if (ts.isObjectBindingPattern(node.name)) {
      const source = strip(node.initializer);
      if (!ts.isPropertyAccessExpression(source) || source.name.text !== "function") return;
      for (const element of node.name.elements) {
        const property = element.propertyName ?? element.name;
        if (ts.isIdentifier(element.name) && nameText(property) === "arguments") {
          aliases.add(element.name.text);
        }
      }
    }
  });
  const found = [];
  walk(sf, (node) => {
    if (!ts.isCallExpression(node) || node.arguments.length === 0) return;
    const callee = strip(node.expression);
    if (
      !ts.isPropertyAccessExpression(callee) ||
      callee.name.text !== "parse" ||
      !ts.isIdentifier(callee.expression) ||
      callee.expression.text !== "JSON"
    ) {
      return;
    }
    const arg = peelFallback(node.arguments[0]);
    if (endsInFunctionArguments(arg) || (ts.isIdentifier(arg) && aliases.has(arg.text))) {
      found.push({ line: lineAt(sf, node), key: "JSON.parse(function.arguments)" });
    }
  });
  return found;
}

// ----------------------------------------------------------- steering markers

/** What a bracketed notice head looks like: caps words, then `]`, `:`, a dash or an attribute. */
const MARKER_RE = /\[([A-Z][A-Z0-9_-]{2,}(?: [A-Z0-9_-]+)*)(?=[\]:]| [—→–-] | [a-z]+=)/g;

/**
 * Bracketed all-caps control markers in string / template literal pieces,
 * anywhere in the text (a head after `${…}` or mid-line included). `key` is the head.
 */
export function noticeMarkers(sf) {
  const found = [];
  const add = (text, node) => {
    for (const match of text.matchAll(MARKER_RE)) {
      found.push({ line: lineAt(sf, node), key: match[1] });
    }
  };
  walk(sf, (node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) add(node.text, node);
    else if (ts.isTemplateExpression(node)) {
      add(node.head.text, node.head);
      for (const span of node.templateSpans) add(span.literal.text, span.literal);
    }
  });
  return found;
}

/**
 * Bracketed text in these runtime files is not a notice: UI strings, a provider's log line or SSE
 * sentinel, a listing row inside a result, invented controls of a calibration pack (replayed
 * offline, never sent), the answer token a quiet agent run writes itself, regex and grammar
 * sources whose character classes read like a head (`[A-Z]`, `XYZ`). Prefixes of
 * `packages/runtime/src/`.
 */
export const NOT_NOTICE_SOURCES = [
  "agent/sub-agent/quiet-run.ts",
  "agent/task-harness/task-harness-act-class.ts",
  "display-catalog/",
  "embeddings/calibration/packs-",
  "provider/openai-stream-parser.ts",
  "provider/sse-event-stream.ts",
  "symbols/queries/python.ts",
  "tools/artifact/artifact-motion-probe.ts",
  "tools/document/archive-read.ts",
  "tools/run-analysis/run-analysis-python-numeric.ts",
  "utils/text-utils.ts"
];

// ----------------------------------------------------------- human-text cuts

/** Last camelCase / snake_case word of a name, lower-cased: `errorMessage` → `message`. */
function lastWord(name) {
  const words = name.match(/[A-Z]?[a-z0-9]+|[A-Z]+(?![a-z])/g);
  return words ? words[words.length - 1].toLowerCase() : "";
}

const HUMAN_TEXT_WORDS = new Set([
  "text",
  "message",
  "title",
  "label",
  "summary",
  "description",
  "content",
  "body",
  "prompt",
  "excerpt",
  "snippet",
  "output",
  "detail",
  "reason",
  "note",
  "query",
  "stdout",
  "stderr",
  "preview",
  "question",
  "answer",
  "reply",
  "caption",
  "instruction",
  "feedback",
  "comment"
]);
const CUT_METHODS = new Set(["slice", "substring", "substr"]);
/** The cut already goes through a grapheme-safe primitive. */
const SAFE_CUT_CALLS = new Set(["graphemeCutIndex", "latinEquivalentCutIndex", "truncate"]);

/** Every name along a receiver chain: `result.error.message.trim()` → `result`, `error`, `message`, `trim`. */
function receiverNames(node) {
  const names = [];
  let expr = strip(node);
  while (expr) {
    if (ts.isCallExpression(expr)) expr = strip(expr.expression);
    else if (ts.isPropertyAccessExpression(expr)) {
      names.push(expr.name.text);
      expr = strip(expr.expression);
    } else if (ts.isElementAccessExpression(expr)) expr = strip(expr.expression);
    else {
      if (ts.isIdentifier(expr)) names.push(expr.text);
      break;
    }
  }
  return names;
}

function mentionsLengthOrSearch(node) {
  let found = false;
  walk(node, (inner) => {
    if (ts.isPropertyAccessExpression(inner) && inner.name.text === "length") found = true;
    if (ts.isCallExpression(inner)) {
      const name = calleeLast(inner);
      if (
        name &&
        (/^(?:indexOf|lastIndexOf|search|findIndex)$/.test(name) || SAFE_CUT_CALLS.has(name))
      ) {
        found = true;
      }
    }
  });
  return found;
}

/** A bare identifier that is a computed position (`i`, `idx`, `breakAt`, `lineEnd`), not a budget. */
function isPositionName(node) {
  const expr = strip(node);
  return (
    ts.isIdentifier(expr) &&
    /^(?:[a-z]|[a-z]{1,2}\d?|idx|index|pos|offset|at|end|stop|\w*(?:Idx|Index|Pos|Offset|At|End|Position))$/.test(
      expr.text
    )
  );
}

/**
 * `<text>.slice(0, N)` / `.substring(0, N)` / `.substr(0, N)` where some name on the receiver
 * chain ends in a human-text word (`text`, `message`, `summary`, …; plurals are arrays and do not
 * match). Cuts at a searched position, relative to another length, from the end (negative), or
 * through `graphemeCutIndex` / `latinEquivalentCutIndex` are not budget cuts and stay out.
 */
export function humanTextCuts(sf) {
  const found = [];
  walk(sf, (node) => {
    if (!ts.isCallExpression(node)) return;
    const callee = strip(node.expression);
    if (!ts.isPropertyAccessExpression(callee) || !CUT_METHODS.has(callee.name.text)) return;
    const [start, end] = node.arguments;
    if (!end || !ts.isNumericLiteral(strip(start)) || Number(strip(start).text) !== 0) return;
    const shape = numberShape(end);
    if (!shape || (shape.value !== undefined && shape.value < 0)) return;
    if (mentionsLengthOrSearch(end) || isPositionName(end)) return;
    const names = receiverNames(callee.expression);
    if (!names.some((name) => HUMAN_TEXT_WORDS.has(lastWord(name)))) return;
    found.push({ line: lineAt(sf, node), key: `.${callee.name.text}(0, n)` });
  });
  return found;
}

/** Runtime layers whose strings reach the model or the user. */
export function isHumanTextLayer(file) {
  return (
    /^packages\/runtime\/src\/(?:agent|tools|ipc|skills|design|whiteboard|whiteboard-editor)\//.test(
      file
    ) ||
    file === "packages/runtime/src/provider/provider-errors.ts" ||
    file === "packages/runtime/src/settings/app-settings.ts" ||
    file === "packages/runtime/src/settings/caveman-prompt.ts" ||
    file === "packages/runtime/src/utils/chat-language-quality.ts" ||
    file === "packages/runtime/src/utils/display-locale.ts"
  );
}

// ------------------------------------------------- environment-dependent code

/** `process.env.VITEST*`, `NODE_ENV === "test"`, `import.meta.vitest`: a branch that only tests take. */
export function testEnvironmentBranches(sf) {
  const found = [];
  const isProcessEnv = (node) => {
    const expr = strip(node);
    return (
      ts.isPropertyAccessExpression(expr) &&
      expr.name.text === "env" &&
      ts.isIdentifier(expr.expression) &&
      expr.expression.text === "process"
    );
  };
  const envName = (node) => {
    if (ts.isPropertyAccessExpression(node) && isProcessEnv(node.expression)) return node.name.text;
    if (
      ts.isElementAccessExpression(node) &&
      isProcessEnv(node.expression) &&
      ts.isStringLiteralLike(node.argumentExpression)
    ) {
      return node.argumentExpression.text;
    }
    return undefined;
  };
  walk(sf, (node) => {
    const name = envName(node);
    if (name && /^(?:VITEST\w*|JEST_WORKER_ID)$/.test(name)) {
      found.push({ line: lineAt(sf, node), key: `process.env.${name}` });
    } else if (name === "NODE_ENV") {
      const parent = node.parent;
      if (
        ts.isBinaryExpression(parent) &&
        [parent.left, parent.right].some(
          (side) => ts.isStringLiteralLike(side) && side.text === "test"
        )
      ) {
        found.push({ line: lineAt(sf, node), key: 'NODE_ENV === "test"' });
      }
    } else if (
      ts.isPropertyAccessExpression(node) &&
      node.name.text === "vitest" &&
      ts.isMetaProperty(node.expression)
    ) {
      found.push({ line: lineAt(sf, node), key: "import.meta.vitest" });
    }
  });
  return found;
}

const MOKUN_ENV = /^MOKUN_[A-Z0-9_]+$/;
const ENV_BINDING_NAME = /ENV|FLAG|VARS/i;

/**
 * A whole-string `MOKUN_*` literal that names an environment variable rather than a label that
 * happens to look like one: the key of `x["MOKUN_FOO"]` (read), the argument of an `env…` helper
 * (`envInt("MOKUN_FOO")`), or a member of a list / constant whose name says env, flag or vars.
 */
function isEnvNameLiteral(node) {
  let parent = node.parent;
  if (ts.isElementAccessExpression(parent) && parent.argumentExpression === node) {
    const assigned = ts.isBinaryExpression(parent.parent) && parent.parent.left === parent;
    return !assigned;
  }
  if (ts.isCallExpression(parent)) {
    const name = calleeLast(parent);
    return Boolean(name && /env/i.test(name));
  }
  if (ts.isArrayLiteralExpression(parent) || ts.isAsExpression(parent)) {
    parent = strip(parent).parent ?? parent;
    while (parent && (ts.isAsExpression(parent) || ts.isParenthesizedExpression(parent))) {
      parent = parent.parent;
    }
  }
  const holder = ts.isArrayLiteralExpression(node.parent) ? node.parent.parent : node.parent;
  const declaration = holder && ts.isAsExpression(holder) ? holder.parent : holder;
  return Boolean(
    declaration &&
    ts.isVariableDeclaration(declaration) &&
    ts.isIdentifier(declaration.name) &&
    ENV_BINDING_NAME.test(declaration.name.text)
  );
}

/**
 * Reads of a `MOKUN_*` environment variable: `x.MOKUN_FOO`, `x["MOKUN_FOO"]`, a destructured
 * `{ MOKUN_FOO }`, or the name as a whole string literal (`readFlag("MOKUN_FOO")`). A key written
 * into an object literal or assigned to is a write.
 */
export function mokunEnvReads(sf) {
  const found = [];
  const add = (node, name) => found.push({ line: lineAt(sf, node), key: name });
  walk(sf, (node) => {
    if (ts.isPropertyAccessExpression(node) && MOKUN_ENV.test(node.name.text)) {
      const parent = node.parent;
      const written =
        ts.isBinaryExpression(parent) &&
        parent.left === node &&
        parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;
      if (!written) add(node, node.name.text);
    } else if (ts.isStringLiteralLike(node) && MOKUN_ENV.test(node.text)) {
      if (isEnvNameLiteral(node)) add(node, node.text);
    } else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
      const property = nameText(node.propertyName) ?? nameText(node.name);
      if (property && MOKUN_ENV.test(property)) add(node, property);
    }
  });
  return found;
}

// ------------------------------------------------------------ unused exports

/** Barrels re-export the public surface; their names are not candidates. */
export function isBarrel(file) {
  return /(?:^|\/)index(?:-[\w-]+)?\.ts$/.test(file);
}

const isTestPath = (file) =>
  /\.(?:test|inventory\.test)\.[mc]?[jt]sx?$/.test(file) ||
  /(?:^|\/)(?:test-support|fixtures|Fixtures)\//.test(file);

function exportedDeclarations(sf) {
  const found = [];
  const exported = (node) =>
    Boolean(ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) &&
    !(ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Default);
  const addBindings = (name) => {
    if (ts.isIdentifier(name)) found.push({ name: name.text, local: name.text, node: name });
    else {
      for (const element of name.elements) {
        if (!ts.isOmittedExpression(element)) addBindings(element.name);
      }
    }
  };
  for (const statement of sf.statements) {
    if (ts.isVariableStatement(statement)) {
      if (exported(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          addBindings(declaration.name);
        }
      }
    } else if (
      (ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement) ||
        ts.isEnumDeclaration(statement) ||
        ts.isModuleDeclaration(statement)) &&
      statement.name &&
      ts.isIdentifier(statement.name) &&
      exported(statement)
    ) {
      found.push({ name: statement.name.text, local: statement.name.text, node: statement.name });
    } else if (
      ts.isExportDeclaration(statement) &&
      !statement.moduleSpecifier &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const specifier of statement.exportClause.elements) {
        found.push({
          name: specifier.name.text,
          local: (specifier.propertyName ?? specifier.name).text,
          node: specifier,
          viaList: true
        });
      }
    }
  }
  const seen = new Set();
  return found.filter((entry) => !seen.has(entry.name) && seen.add(entry.name));
}

const PROPERTY_POSITION = (node) => {
  const parent = node.parent;
  return (
    (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
    ((ts.isPropertyAssignment(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isEnumMember(parent)) &&
      parent.name === node) ||
    (ts.isBindingElement(parent) && parent.propertyName === node) ||
    (ts.isQualifiedName(parent) && parent.right === node)
  );
};

/** Identifier nodes of `name` that are neither its declaration nor an export-list entry nor a property name. */
function localUses(sf, entry) {
  let count = 0;
  walk(sf, (node) => {
    if (!ts.isIdentifier(node) || node.text !== entry.local || node === entry.node) return;
    if (ts.isExportSpecifier(node.parent) || PROPERTY_POSITION(node)) return;
    // A shorthand `{ name }` reads the binding; its name node is the property name too.
    count += 1;
  });
  return count;
}

/** The names of `const { a, b } = await loadRuntimeSource(() => import("x"))`, else undefined. */
function loadedNames(importCall) {
  const load = importCall.parent;
  const call =
    load && ts.isArrowFunction(load) && load.body === importCall ? load.parent : undefined;
  if (!call || !ts.isCallExpression(call) || call.expression.getText() !== "loadRuntimeSource") {
    return undefined;
  }
  const declaration = ts.isAwaitExpression(call.parent) ? call.parent.parent : undefined;
  if (!declaration || !ts.isVariableDeclaration(declaration)) return undefined;
  if (!ts.isObjectBindingPattern(declaration.name)) return undefined;
  const { elements } = declaration.name;
  if (elements.some((element) => element.dotDotDotToken)) return undefined;
  return elements.map((element) => (element.propertyName ?? element.name).getText());
}

/**
 * What one file imports: `{ target, names, all }` per resolved module.
 * `all` is set when the whole module is reachable (`export *`, dynamic `import()`,
 * a namespace import that escapes, `import x = require`).
 * @param resolve (specifier) => string | undefined — repo-relative path of a relative specifier.
 */
export function importedNames(sf, resolve) {
  const found = [];
  const record = (specifier, names, all) => {
    const target = resolve(specifier);
    found.push({ specifier, target, names, all });
  };
  walk(sf, (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      const clause = node.importClause;
      const names = [];
      let all = false;
      if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const element of clause.namedBindings.elements) {
          names.push((element.propertyName ?? element.name).text);
        }
      } else if (clause?.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
        const alias = clause.namedBindings.name.text;
        walk(sf, (inner) => {
          if (
            !ts.isIdentifier(inner) ||
            inner.text !== alias ||
            inner === clause.namedBindings.name
          ) {
            return;
          }
          const parent = inner.parent;
          if (ts.isPropertyAccessExpression(parent) && parent.expression === inner) {
            names.push(parent.name.text);
          } else if (ts.isQualifiedName(parent) && parent.left === inner) {
            names.push(parent.right.text);
          } else {
            all = true;
          }
        });
      } else if (!clause) {
        all = false;
      }
      record(node.moduleSpecifier.text, names, all);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      const clause = node.exportClause;
      if (clause && ts.isNamedExports(clause)) {
        record(
          node.moduleSpecifier.text,
          clause.elements.map((element) => (element.propertyName ?? element.name).text),
          false
        );
      } else {
        record(node.moduleSpecifier.text, [], true);
      }
    } else if (
      ts.isCallExpression(node) &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      const names = loadedNames(node);
      record(node.arguments[0].text, names ?? [], !names);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      const literal = node.argument.literal;
      if (ts.isStringLiteralLike(literal)) {
        const names = [];
        if (node.qualifier) {
          const first = ts.isIdentifier(node.qualifier) ? node.qualifier : node.qualifier.left;
          if (ts.isIdentifier(first)) names.push(first.text);
        }
        record(literal.text, names, names.length === 0);
      }
    }
  });
  return found;
}

/**
 * Exported names nothing imports. `files` is `{ file, sf }[]` over product AND test sources;
 * `candidates` are the files whose exports are judged (repo-relative paths).
 * Returns `{ unused: [{file, name, line}], testOnly: [{file, name, line}] }`.
 */
export function findUnusedExports(files, candidates, resolveFor) {
  const candidateSet = new Set(candidates);
  const keyOf = (target, name) => `${target}\u0000${name}`;
  const productUse = new Set();
  const testUse = new Set();
  const wholeModule = new Set();
  const publicKeys = new Set();
  const publicNames = new Set();
  for (const { file, sf } of files) {
    const test = isTestPath(file);
    const barrel = isBarrel(file) && !test;
    for (const imported of importedNames(sf, resolveFor(file))) {
      if (!imported.target) {
        // `@mokun/runtime` and friends: judged by name, wherever they come from.
        for (const name of imported.names) publicNames.add(name);
        continue;
      }
      if (imported.all) wholeModule.add(imported.target);
      for (const name of imported.names) {
        const key = keyOf(imported.target, name);
        if (barrel) publicKeys.add(key);
        else (test ? testUse : productUse).add(key);
      }
    }
  }
  const unused = [];
  const testOnly = [];
  for (const { file, sf } of files) {
    if (!candidateSet.has(file) || isBarrel(file) || wholeModule.has(file)) continue;
    for (const entry of exportedDeclarations(sf)) {
      const key = keyOf(file, entry.name);
      if (publicKeys.has(key) || publicNames.has(entry.name) || productUse.has(key)) continue;
      const site = { file, name: entry.name, line: lineAt(sf, entry.node) };
      if (testUse.has(key)) testOnly.push(site);
      else if (localUses(sf, entry) === 0) unused.push(site);
    }
  }
  return { unused, testOnly };
}
