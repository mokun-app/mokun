/**
 * The generic runtime transport refuses host paths the renderer names
 * (`src-tauri/src/renderer_paths.rs`). This keeps that table complete: every
 * path-like parameter key of every runtime method is either in the table or a
 * reviewed exception below, so a new method cannot ship a renderer-reachable
 * path by being forgotten.
 */

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const PROTOCOL = fileURLToPath(
  new URL("../../../../../packages/runtime/src/ipc/protocol", import.meta.url)
);
const TABLE = fileURLToPath(new URL("../../../src-tauri/src/renderer_paths.rs", import.meta.url));

/** Parameter names that can carry a location on the user's disk (ids and names do not). */
const PATH_LIKE =
  /path|files?$|folders?$|dir$|root$|destination|archive$|target$|cwd|document|source/i;
const NOT_A_LOCATION = /(id|ids|name|attachments)$/i;

/**
 * Path-like keys the renderer may send. Each is relative to the chat's own
 * workspace, artifact folder or project root — the runtime resolves and
 * confines it there — or names an entry the runtime already holds, so none of
 * them grants a disk location the user has not chosen.
 */
const REVIEWED_EXCEPTIONS: ReadonlySet<string> = new Set([
  "loadWhiteboard.path",
  "saveWhiteboard.path",
  "exportWhiteboard.path",
  "renderWhiteboardEditor.path",
  "getDesignPageThumbnail.path",
  "getDesignDeckThumbnail.path",
  "setDesignPageBoardHidden.path",
  "getDesignPageTokens.path",
  "getDesignDeckNotes.path",
  "listArtifactComments.path",
  "updateArtifactComments.path",
  "sendArtifactComments.path",
  "promoteChatArtifact.path",
  "removeChatLibraryEntry.path",
  "revertCheckpointFile.path",
  // A flag, not a location: the runtime restores what its own checkpoint recorded.
  "editUserMessage.restoreFiles",
  "listWorkspaceFiles.path",
  "readWorkspaceFile.path",
  "writeWorkspaceFile.path",
  "workspaceFileOperation.path",
  "workspaceFileOperation.newPath",
  // An enum (`workspace` | `working-copy` | `working-folder`), never a location: the runtime
  // resolves the chat's own copy of the project and its working-folder grant.
  "listWorkspaceFiles.root",
  "readWorkspaceFile.root",
  "searchWorkspaceFiles.root",
  "searchWorkspaceText.root",
  "workspaceFileOperation.root",
  "writeWorkspaceFile.root",
  // An enum (`workspace` | `workingFolder`), never a location: the runtime resolves the repository
  // from the chat's own scope.
  "loadWorkspaceGitChanges.folder",
  "discardWorkspaceGitFile.folder",
  "discardWorkspaceGitHunk.folder",
  "discardWorkspaceGitFile.path",
  "discardWorkspaceGitHunk.path",
  "draftGitCommitMessage.paths",
  "loadGitCommitHunks.path",
  "commitGitFiles.paths",
  "renderDocumentPreview.path",
  "readTablePreview.path",
  "readNotebookPreview.path",
  "fileChangePreview.path",
  "readMediaTranscript.path",
  "readSkillFile.relativePath",
  // An entry of the project's manifest, dropped by name; nothing is granted.
  "removeChatProjectDocument.storedPath",
  "removeChatProjectReadOnlyPath.path",
  // Echoes the folder the pending ask offered; the runtime keeps it only when it equals that
  // offer, so the renderer cannot name another one.
  "resolvePermission.rememberPathPrefix",
  // Names the project record whose data goes; confined to Mokun's data folder.
  "deleteProject.workspaceRoot",
  // Recent workspaces from the native recents store, asked only whether their agents have
  // triggers that can fire (a flag and a time back); nothing is read out or granted.
  "listScheduledWorkspaces.paths",
  // The answer-style proposal of an import (name, about, instructions): text, never a location.
  "commitImport.profile"
]);

function readTable(): Map<string, string[]> {
  const source = readFileSync(TABLE, "utf8");
  const body = source.slice(source.indexOf("RENDERER_PATH_KEYS"));
  const rows = new Map<string, string[]>();
  for (const row of body.matchAll(/\(\s*"(\w+)",\s*&\[([^\]]*)\]\s*,?\s*\)/g)) {
    rows.set(
      row[1]!,
      [...row[2]!.matchAll(/"(\w+)"/g)].map((key) => key[1]!)
    );
  }
  return rows;
}

/** `method.key` for every parameter key declared in the protocol interfaces. */
function protocolParamKeys(): string[] {
  const found: string[] = [];
  const files = readdirSync(PROTOCOL)
    .filter((name) => name.endsWith(".ts"))
    .map((name) => {
      const text = readFileSync(path.join(PROTOCOL, name), "utf8");
      return ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
    });
  // Named parameter shapes (`AttachParams`) resolve across the protocol files.
  const named = new Map<string, ts.TypeNode | ts.InterfaceDeclaration>();
  for (const tree of files) {
    for (const statement of tree.statements) {
      if (ts.isTypeAliasDeclaration(statement)) named.set(statement.name.text, statement.type);
      if (ts.isInterfaceDeclaration(statement)) named.set(statement.name.text, statement);
    }
  }
  for (const tree of files) {
    const keysOf = (node: ts.TypeNode | ts.InterfaceDeclaration | undefined): string[] => {
      if (!node) return [];
      if (ts.isInterfaceDeclaration(node)) {
        return node.members.flatMap((member) =>
          ts.isPropertySignature(member) && member.name ? [member.name.getText()] : []
        );
      }
      if (ts.isTypeReferenceNode(node)) return keysOf(named.get(node.typeName.getText()));
      if (ts.isTypeLiteralNode(node)) {
        return node.members.flatMap((member) =>
          ts.isPropertySignature(member) && member.name ? [member.name.getText()] : []
        );
      }
      if (ts.isUnionTypeNode(node) || ts.isIntersectionTypeNode(node)) {
        return node.types.flatMap((member) => keysOf(member));
      }
      if (ts.isParenthesizedTypeNode(node)) return keysOf(node.type);
      return [];
    };
    const visit = (node: ts.Node): void => {
      if (ts.isInterfaceDeclaration(node) && /^Ipc\w*Methods$/.test(node.name.text)) {
        for (const member of node.members) {
          if (
            !ts.isPropertySignature(member) ||
            !member.type ||
            !ts.isTypeLiteralNode(member.type)
          ) {
            continue;
          }
          const params = member.type.members.find(
            (entry) => ts.isPropertySignature(entry) && entry.name.getText() === "params"
          );
          const method = member.name.getText();
          if (params && ts.isPropertySignature(params)) {
            for (const key of keysOf(params.type)) found.push(`${method}.${key}`);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  return found;
}

describe("renderer path table", () => {
  it("covers every path-like parameter of the runtime protocol", () => {
    const table = readTable();
    const missing = protocolParamKeys().filter((entry) => {
      const [method, key] = entry.split(".") as [string, string];
      return (
        PATH_LIKE.test(key) &&
        !NOT_A_LOCATION.test(key) &&
        !table.get(method)?.includes(key) &&
        !REVIEWED_EXCEPTIONS.has(entry)
      );
    });
    expect(missing).toEqual([]);
  });

  it("lists only methods and keys the protocol declares", () => {
    const declared = new Set(protocolParamKeys());
    const unknown = [...readTable()].flatMap(([method, keys]) =>
      keys.map((key) => `${method}.${key}`).filter((entry) => !declared.has(entry))
    );
    expect(unknown).toEqual([]);
  });
});
