import type ts from "typescript";

export function isBuildScript(file: string): boolean;
export function isRuntimeSourceLoad(node: ts.Node): boolean;
export function directSourceImports(
  sf: ts.SourceFile,
  file: string
): Array<{ line: number; specifier: string }>;
