/**
 * Whether a deny / ask rule's words appear behind something no rule can see
 * through (an unknown wrapper or option, a shell string).
 */
import { aliasedSubcommand } from "../sandbox/shell/shell-global-options.js";
import {
  skipAssignmentsAndWrappers,
  commandWordContext,
  runsFollowingOperands
} from "../sandbox/shell/shell-string-carriers.js";
import {
  commandBasename,
  collapse,
  normalizeShellSegment,
  analyzeShellCommand
} from "./shell-rule-analysis.js";
import {
  type ShellRulePattern,
  shellCommandMatchesRestrictiveRule,
  shellRulesFoldCase,
  wildcardParts,
  matchesValue
} from "./shell-rule-match.js";

const isOptionWord = (word: string): boolean =>
  (word.length > 1 && word.startsWith("-")) || (word.length > 1 && word.startsWith("+"));

/**
 * `words[start]` is the rule's head and the rest of `rule` follows it
 * contiguously, leaving out only options and one value per option
 * (`terraform --unknown value apply`). `git stash push` is not `git push`.
 */
function holdsRuleWords(
  words: readonly string[],
  start: number,
  rule: readonly string[],
  fold: (s: string) => string
): boolean {
  let at = start + 1;
  let valueMayFollow = false;
  for (let r = 1; r < rule.length; r += 1) {
    for (;;) {
      if (at >= words.length) return false;
      const word = fold(words[at]!);
      at += 1;
      if (word === rule[r]) {
        valueMayFollow = false;
        break;
      }
      if (isOptionWord(word)) valueMayFollow = word !== "--" && !word.includes("=");
      else if (valueMayFollow) valueMayFollow = false;
      else return false;
    }
  }
  return true;
}

/** `docker container rm c` as `docker rm c`, over the few words the rule can need. */
function aliasedWords(
  words: readonly string[],
  start: number,
  reach: number
): string[] | undefined {
  let at = start + 1;
  while (at < words.length && isOptionWord(words[at]!)) at += 1;
  const aliased = aliasedSubcommand([words[start]!, ...words.slice(at, at + 2 + reach)]);
  return aliased ? [...aliased] : undefined;
}

/**
 * Whether the rule head at `words[k]` can be a command to run: false where the
 * words before it show an informational lookup (`man curl`, `command -v curl`)
 * or a dispatcher's own verb (`git rm x`, `brew install curl`).
 */
function commandOffsetGate(words: readonly string[]): (k: number) => boolean {
  let first = 0;
  while (first < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[first]!)) first += 1;
  const skipped = skipAssignmentsAndWrappers(words, 0);
  const lookup = skipped >= words.length;
  const program = lookup ? first : skipped;
  const context = commandWordContext(commandBasename(words[program] ?? ""), lookup);
  if (context.kind === "program") return () => true;
  let runs = -1;
  if (context.kind === "dispatcher") {
    runs = words.findIndex(
      (word, i) => i > program && runsFollowingOperands(context.program, word)
    );
  }
  return (k) => k <= program || (runs !== -1 && k >= runs);
}

/**
 * True when no command position of `command` matches the DENY / ASK rule, but
 * the rule's own words appear in a segment's words behind something that is not
 * a known wrapper or option (`watch -x rm`, `ssh host 'rm -rf x'`,
 * `terraform -newopt 1 apply`). Such a line cannot be shown to run the rule's
 * command, nor to leave it alone: the caller asks instead of denying or
 * passing it. Rules are compared word by word, so a quoted `"rm x"` is not `rm`,
 * and words that only name the command (`man curl`, `git rm`) do not count.
 */
export function shellRuleMatchesOnlyBySuffix(
  command: string,
  rule: ShellRulePattern,
  platform: NodeJS.Platform = process.platform
): boolean {
  if (shellCommandMatchesRestrictiveRule(command, rule, platform)) return false;
  const fold = shellRulesFoldCase(platform) ? (s: string) => s.toLowerCase() : (s: string) => s;
  const ruleWords = [collapse(rule.value), normalizeShellSegment(rule.value)]
    .filter(Boolean)
    .map((value) => fold(value).split(" "));
  const wildcardValue = fold(collapse(rule.value));
  const heads = new Set(ruleWords.map((value) => value[0]!));
  const wildcardHead = rule.wildcard ? wildcardParts(wildcardValue)[0]!.split(" ") : [];
  const isHead = (word: string): boolean => {
    if (!rule.wildcard) return heads.has(word);
    const [literal = "", ...more] = wildcardHead;
    return more.length > 0 ? word === literal : word.startsWith(literal);
  };
  const longest = Math.max(...ruleWords.map((value) => value.length));
  for (const words of analyzeShellCommand(command).wordLists) {
    let gate: ((k: number) => boolean) | undefined;
    for (let start = 0; start < words.length; start += 1) {
      const head = fold(commandBasename(words[start]!));
      if (!isHead(head)) continue;
      gate ??= commandOffsetGate(words);
      if (!gate(start)) continue;
      if (rule.wildcard) {
        const joined = collapse([head, ...words.slice(start + 1)].map(fold).join(" "));
        if (matchesValue(joined, wildcardValue, rule)) return true;
      } else if (rule.prefix) {
        const aliased =
          head === "docker" || head === "podman" ? aliasedWords(words, start, longest) : undefined;
        for (const value of ruleWords) {
          if (value[0] !== head) continue;
          if (holdsRuleWords(words, start, value, fold)) return true;
          if (aliased && holdsRuleWords(aliased, 0, value, fold)) return true;
        }
      } else if (ruleWords.some((value) => isExactSpelling(words, start, value, fold))) {
        return true;
      }
    }
  }
  return false;
}

/** The words from `start` are exactly the rule, or the rule with the program's leading options between. */
function isExactSpelling(
  words: readonly string[],
  start: number,
  value: readonly string[],
  fold: (s: string) => string
): boolean {
  let at = start + 1;
  while (at < words.length && isOptionWord(words[at]!)) at += 1;
  const matches = (from: number) =>
    words.length - from === value.length - 1 &&
    value.slice(1).every((word, i) => fold(words[from + i]!) === word);
  return matches(start + 1) || matches(at);
}
