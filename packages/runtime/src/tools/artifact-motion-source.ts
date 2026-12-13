/**
 * What the source of a motion page already tells, without running it: the timeline animates layout
 * properties, a script reads the wall clock or `Math.random`, the page pulls files from the network
 * at play time, or it has script-driven motion that is not on a registered `MokunMotion` timeline.
 * Tokens of code and markup only — never prose — so it reads the same in every language.
 */

import { isArtifactLibraryHost } from "../agent/provenance/artifact-network-policy.js";
import { isLocalReference, pageReferences } from "./page-references.js";

export type MotionFindingCode =
  | "blank_first_frame"
  | "dead_stretch"
  | "text_overlap"
  | "text_cut_off"
  | "stage_distorted"
  | "text_covered"
  | "layout_animated"
  | "random_source"
  | "clock_source"
  | "transform_replaced"
  | "scrub_mismatch"
  | "remote_asset"
  | "no_timeline";

export interface MotionFinding {
  code: MotionFindingCode;
  /** Seconds into the film; absent for a finding about the source. */
  at?: number;
  /** One plain line. */
  line: string;
}

export interface MotionPageSources {
  html: string;
  /** Inline script bodies and the page's own (non-vendor) local scripts. */
  scripts: readonly string[];
  /** Inline `<style>` bodies and local stylesheets. */
  styles: readonly string[];
}

const LAYOUT_PROPERTY = "left|top|right|bottom|width|height";
const LAYOUT_KEY = new RegExp(`(?<![\\w$.-])["']?(${LAYOUT_PROPERTY})["']?\\s*:`, "g");
const LAYOUT_DECLARATION = new RegExp(`(?<![\\w-])(${LAYOUT_PROPERTY})\\s*:`, "g");
const ANIMATION_CALL = /(?:\.add|\banimate|\banime)\s*\(/g;
/**
 * Characters of one animation call's arguments the scan reads.
 * @provenance cap
 */
const MAX_CALL_CHARS = 6000;

/** The text between the parenthesis that opens at `open` and its match, strings skipped. */
function balancedArguments(source: string, open: number): string {
  let depth = 0;
  let quote = "";
  const end = Math.min(source.length, open + MAX_CALL_CHARS);
  for (let index = open; index < end; index += 1) {
    const char = source[index]!;
    if (quote) {
      if (char === "\\") index += 1;
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")" && --depth === 0) return source.slice(open + 1, index);
  }
  return source.slice(open + 1, end);
}

/** Layout properties named as animated values in the scripts' animation calls and the styles' `@keyframes`. */
export function animatedLayoutProperties(
  scripts: readonly string[],
  styles: readonly string[]
): string[] {
  const found = new Set<string>();
  for (const script of scripts) {
    for (const call of script.matchAll(ANIMATION_CALL)) {
      const args = balancedArguments(script, call.index + call[0].length - 1);
      for (const key of args.matchAll(LAYOUT_KEY)) found.add(key[1]!);
    }
  }
  for (const style of styles) {
    for (const block of style.matchAll(/@(?:-webkit-)?keyframes\s+[\w-]+\s*\{/g)) {
      const open = block.index + block[0].length - 1;
      let depth = 0;
      let close = open;
      for (; close < style.length; close += 1) {
        if (style[close] === "{") depth += 1;
        else if (style[close] === "}" && --depth === 0) break;
      }
      for (const key of style.slice(open + 1, close).matchAll(LAYOUT_DECLARATION)) {
        found.add(key[1]!);
      }
    }
  }
  return [...found];
}

const RANDOM_CALL = /\bMath\.random\s*\(/;
const CLOCK_CALL = /\b(?:Date\.now|performance\.now)\s*\(|\bnew\s+Date\s*\(\s*\)/;
const FRAME_LOOP = /\brequestAnimationFrame\s*\(/;
const CLOCK_READS = new RegExp(CLOCK_CALL.source, "g");
/**
 * Clock reads the loop check follows.
 * @provenance cap
 */
const MAX_CLOCK_READS = 20;
const SCRIPT_MOTION =
  /\brequestAnimationFrame\s*\(|\bsetInterval\s*\(|\bcreateTimeline\s*\(|\banime\s*\(|\banimate\s*\(|\bgsap\./;
const REGISTERED = /\bMokunMotion\s*\.\s*register\s*\(/;
const REMOTE = /^(?:https?:)?\/\/([^/?#]+)/i;
const REMOTE_FETCH = /\b(?:fetch|import)\s*\(\s*["'`](?:https?:)?\/\/([^/"'`?#]+)/g;
/** @provenance cap */
const MAX_REPORTED_HOSTS = 3;

/** Positions of every `(` and `{` that opens a pair, with where its pair closes; strings and comments skipped. */
function bracketPairs(source: string): Array<{ open: number; close: number }> {
  const pairs: Array<{ open: number; close: number }> = [];
  const stack: number[] = [];
  let quote = "";
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!;
    if (quote) {
      if (char === "\\") index += 1;
      else if (char === quote) quote = "";
    } else if (char === "/" && source[index + 1] === "/") {
      const end = source.indexOf("\n", index);
      if (end < 0) break;
      index = end;
    } else if (char === "/" && source[index + 1] === "*") {
      const end = source.indexOf("*/", index + 2);
      if (end < 0) break;
      index = end + 1;
    } else if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === "{" || char === "(") stack.push(index);
    else if (char === "}" || char === ")") {
      const open = stack.pop();
      if (open !== undefined) pairs.push({ open, close: index });
    }
  }
  return pairs;
}

/** True when a clock read sits in a block that schedules `requestAnimationFrame`, or in its callback argument. */
export function clockReadInFrameLoop(code: string): boolean {
  if (!FRAME_LOOP.test(code)) return false;
  const reads = [...code.matchAll(CLOCK_READS)].slice(0, MAX_CLOCK_READS).map((read) => read.index);
  if (reads.length === 0) return false;
  const pairs = bracketPairs(code);
  const callback = /requestAnimationFrame\s*$/;
  return reads.some((at) =>
    pairs.some(
      ({ open, close }) =>
        open < at &&
        at < close &&
        (code[open] === "{"
          ? FRAME_LOOP.test(code.slice(open, close))
          : callback.test(code.slice(Math.max(0, open - 40), open)))
    )
  );
}

/** Hosts the page loads from over the network at play time (file references and `fetch` calls); the viewer's library hosts are allowed in preview and export and are left out. */
export function remoteHosts(sources: MotionPageSources): string[] {
  const hosts = new Set<string>();
  const fromRefs = (text: string, css: boolean): void => {
    for (const { ref } of pageReferences(text, css ? { css } : {})) {
      if (isLocalReference(ref)) continue;
      const host = REMOTE.exec(ref)?.[1];
      if (host) hosts.add(host.toLowerCase());
    }
  };
  fromRefs(sources.html, false);
  for (const style of sources.styles) fromRefs(style, true);
  for (const script of sources.scripts) {
    for (const match of script.matchAll(REMOTE_FETCH)) hosts.add(match[1]!.toLowerCase());
  }
  return [...hosts].filter((host) => !isArtifactLibraryHost(host));
}

/** Findings the page's source gives; `hasTimeline` is the runtime fact (`window.__mokunMotion` exists). */
export function scanMotionSource(
  sources: MotionPageSources,
  hasTimeline: boolean
): MotionFinding[] {
  const out: MotionFinding[] = [];
  const code = sources.scripts.join("\n");
  const layout = animatedLayoutProperties(sources.scripts, sources.styles);
  if (layout.length > 0) {
    out.push({
      code: "layout_animated",
      line: `${layout.slice(0, 4).join(", ")} animated: layout properties re-flow the page every frame and stutter — animate transform (x, y, scale) and opacity instead`
    });
  }
  if (RANDOM_CALL.test(code)) {
    out.push({
      code: "random_source",
      line: "Math.random() gives a different film on every play and export — use MokunMotion.random(seed)"
    });
  }
  if (CLOCK_CALL.test(code)) {
    out.push({
      code: "clock_source",
      line: clockReadInFrameLoop(code)
        ? "the script reads the clock (Date.now / performance.now) in a requestAnimationFrame loop, so the film depends on when it runs and cannot be scrubbed or exported — draw from the timeline instead: MokunMotion.clock(tl, t => draw(t), seconds) calls draw with the timeline's own time (a canvas frame included)"
        : "the script reads the clock (Date.now / performance.now), so the film depends on when it runs — put it on the timeline (a counter: tween innerHTML with modifier: anime.utils.round(0))"
    });
  }
  const hosts = remoteHosts(sources);
  if (hosts.length > 0) {
    out.push({
      code: "remote_asset",
      line: `loads from the network at play time (${hosts.slice(0, MAX_REPORTED_HOSTS).join(", ")}): an offline play or an export can miss it — keep a copy next to the page`
    });
  }
  if (!hasTimeline && !REGISTERED.test(code) && SCRIPT_MOTION.test(code)) {
    out.push({
      code: "no_timeline",
      line: "script-driven motion without a registered timeline: the film cannot be scrubbed, seeked or sounded — copy the film starter (one paused timeline, MokunMotion.register(tl) last)"
    });
  }
  return out;
}
