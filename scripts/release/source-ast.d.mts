import type ts from "typescript";

export function parseSource(text: string, fileName?: string): ts.SourceFile;
export function allNodes(sf: ts.SourceFile): ts.Node[];
export function lineOf(sf: ts.SourceFile, node: ts.Node): number;
export function importSpecifiers(
  sf: ts.SourceFile
): Array<{ specifier: string; typeOnly: boolean; deferred: boolean; line: number }>;
export function inlineTypeImportSpecifiers(
  sf: ts.SourceFile
): Array<{ specifier: string; line: number }>;
export function propertyAccesses(
  sf: ts.SourceFile,
  objectName: string
): Array<{ name: string; line: number; node: ts.PropertyAccessExpression }>;
export function calleeName(call: ts.CallExpression): string | undefined;
export function calls(
  sf: ts.SourceFile,
  name?: string
): Array<{ name: string | undefined; line: number; node: ts.CallExpression }>;
export function newExpressions(
  sf: ts.SourceFile,
  name: string
): Array<{ line: number; node: ts.NewExpression }>;
export function typeAssertions(
  sf: ts.SourceFile
): Array<{ type: string; line: number; node: ts.AsExpression | ts.TypeAssertion }>;
export function stringLiterals(
  sf: ts.SourceFile
): Array<{ text: string; line: number; node: ts.Node }>;
export function propertyKeyName(name: ts.PropertyName): string | undefined;
export function propertyAssignments(
  sf: ts.SourceFile,
  key?: string
): Array<{
  key: string | undefined;
  value: ts.Expression;
  line: number;
  node: ts.PropertyAssignment;
}>;
export function topLevelConst(sf: ts.SourceFile, name: string): ts.Expression | undefined;
export function stringUnionMembers(sf: ts.SourceFile, name: string): string[];
