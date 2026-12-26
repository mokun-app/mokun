/** Reading the arguments a SwiftUI call was written with. */

import type { Arg, Expr } from "./swift-expr.js";

export const word = (expr: Expr | undefined): string | undefined =>
  expr?.k === "path" ? expr.parts[expr.parts.length - 1] : undefined;

export const byLabel = (args: readonly Arg[], label: string): Expr | undefined =>
  args.find((arg) => arg.label === label)?.value;

export const positional = (args: readonly Arg[]): Expr[] =>
  args.filter((arg) => !arg.label).map((arg) => arg.value);
