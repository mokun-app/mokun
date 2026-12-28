import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
export const WORKSPACE_WRITE_TOOL_SCHEMAS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "workspace_create",
      description:
        "Create or overwrite a whole file. How: {path, content}. Creates parent directories automatically. For existing files prefer workspace_replace after a read. After repeated replace failures on this path, create overwrites (host upgrade). Always pass the FULL file as content; to change part of a file use workspace_replace. For files over ~300 lines, write the FIRST sections (imports + opening structure, up to ~250 lines) here, then use workspace_append for each subsequent block. Not a shell heredoc.",
      parameters: {
        type: "object" as const,
        properties: {
          path: {
            type: "string",
            description: "Relative path for the new file within the workspace."
          },
          content: {
            type: "string",
            description:
              "Initial content. Up to ~250 lines — use workspace_append for the rest of very large files."
          }
        },
        required: ["path", "content"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_append",
      description:
        "Append one new logical section to the end of a file (creates if missing), e.g. the rest of a cut-off workspace_create. Write new files whole with workspace_create. Prefer not to append imports or file prologues after content exists — if you do, the write still lands and [WRITE STRUCTURE] asks for an in-place fix. If append causes corruption, repair with workspace_replace, or workspace_create for a full rewrite.",
      parameters: {
        type: "object" as const,
        properties: {
          path: { type: "string", description: "Relative path to the file within the workspace." },
          content: {
            type: "string",
            description:
              "Content to append. One coherent section, up to ~250 lines. Omit when using from."
          },
          from: {
            type: "string",
            description: "File whose text is copied onto the end of path, instead of content."
          },
          slots: {
            type: "object" as const,
            additionalProperties: { type: "string" as const },
            description:
              'With from: {"<data-slot id>": "<HTML>"} fills those elements of the copy ("" empties; an <img> or masked icon takes the file path); a wrong id fails and lists the ids.'
          }
        },
        required: ["path"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_replace",
      description:
        "PREFERRED targeted edit. Classic form: unique old_string → new_string, or `edits[]`; all batches are atomic, a miss writes nothing, and `edits[]` failures report failed_index/matched_indices. Capable models may instead pass `patch` as one atomic transaction: start with `*** Begin Patch`, end with `*** End Patch`, and use `*** Add File: path` (+ content lines), `*** Delete File: path`, or `*** Update File: path` followed by `@@` hunks (context lines, `-` removals, `+` additions); an update may include `*** Move to: path`. Patch hunk failures report failed_hunk, not failed_index. Never mix patch with classic arguments. Not workspace_edit_anchored. Hash-line prefixes are stripped from old_string. Re-read after failures; never retry the identical needle. For whole functions prefer workspace_replace_symbol. Use workspace_edit_anchored only after replace has failed. For a whole-file rewrite use workspace_create with the FULL file.",
      parameters: {
        type: "object" as const,
        properties: {
          path: {
            type: "string",
            description: "Relative path to the existing file within the workspace."
          },
          old_string: {
            type: "string",
            description:
              "Text to find, for a single replacement. Prefer a unique verbatim copy from workspace_read; whitespace-tolerant fallbacks apply when the core is unique. Omit when using `edits`."
          },
          new_string: {
            type: "string",
            description: "New content to insert. Omit when using `edits`."
          },
          replace_all: {
            type: "boolean",
            description:
              "If true, replace every exact occurrence. Without it, an old_string that matches more than once fails and lists the matching lines."
          },
          edits: {
            type: "array",
            description:
              "Several atomic replacements in one call. Same file: omit per-edit path and set top-level path; later edits see earlier in-memory results, but a miss writes nothing. Multiple files: set path on each entry (top-level path is optional); all files are committed only after every edit validates.",
            items: {
              type: "object",
              properties: {
                path: {
                  type: "string",
                  description: "File for this edit when batching multiple files in one call."
                },
                old_string: { type: "string", description: "Text to find." },
                new_string: { type: "string", description: "New content to insert." },
                replace_all: {
                  type: "boolean",
                  description: "Replace every exact occurrence of this edit's old_string."
                }
              },
              required: ["old_string", "new_string"]
            }
          },
          patch: {
            type: "string",
            description:
              "Optional atomic multi-file patch for capable models. Format: *** Begin Patch, operations, *** End Patch. Operations are *** Add File: path followed by + content lines; *** Delete File: path; or *** Update File: path followed by one or more @@ hunks. In an update hunk, context lines are unchanged, - lines are removed, and + lines are added; an update may include *** Move to: path. A failed update hunk reports failed_hunk, not failed_index. Mutually exclusive with path, old_string/new_string, replace_all, and edits."
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_edit_anchored",
      description:
        "RECOVERY for targeted edits when workspace_replace / workspace_replace_symbol failed. Ordinary old_string/new_string edits belong in workspace_replace. Hashline profiles already prefix Word§ on reads — copy those lines. Otherwise requires workspace_read with include_anchors=true. Prefer workspace_replace for normal patches. Line ops: replace, insert_after, insert_before. Block ops (replace_block, delete_block, insert_after_block) take ONE anchor on the construct's OPENING line and resolve the closing line themselves — use them for a whole function/class/block instead of counting to its end. Batch non-overlapping edits across files in one call. For a whole-file rewrite use workspace_create.",
      parameters: {
        type: "object",
        properties: {
          files: {
            type: "array",
            description: "Files and their anchored edits.",
            items: {
              type: "object",
              properties: {
                path: { type: "string", description: "Relative file path." },
                edits: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      edit_type: {
                        type: "string",
                        enum: [
                          "replace",
                          "insert_after",
                          "insert_before",
                          "replace_block",
                          "delete_block",
                          "insert_after_block"
                        ],
                        description:
                          "Edit mode. Defaults to replace. The *_block modes need no end_anchor: anchor the construct's opening line and its end is resolved from the syntax tree. insert_after_block lands AFTER the block, at sibling depth."
                      },
                      anchor: {
                        type: "string",
                        description:
                          "The read's tag§exact line text (not the word Word), or the unique bare line. A tag without the line text is not enough."
                      },
                      end_anchor: {
                        type: "string",
                        description:
                          "Last line of a replace range (same formats as anchor). Omit for single-line replace. Ignored by the *_block modes."
                      },
                      text: {
                        type: "string",
                        description: "New content. Use \\n for newlines. Omit for delete_block."
                      }
                    },
                    required: ["anchor"]
                  }
                }
              },
              required: ["path", "edits"]
            }
          }
        },
        required: ["files"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_delete",
      description:
        "Delete files or empty directories from the workspace. Prefer this to `rm` in a shell: it deletes exactly the paths given and checkpoints each one. Pass `paths` to delete several files in one call. Directories are only removed when empty unless recursive=true.",
      parameters: {
        type: "object" as const,
        properties: {
          path: { type: "string", description: "Relative path of the file to delete." },
          paths: {
            type: "array",
            items: { type: "string" },
            description: "PREFERRED when deleting 2+ files: all are deleted in one call."
          },
          recursive: {
            type: "boolean",
            description:
              "Allow deleting a non-empty directory and everything under it. Default false."
          }
        },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "workspace_move",
      description:
        "Move or rename a file or directory within the workspace. Prefer this to `mv` in a shell: both paths are validated and the move is checkpointed. Creates parent directories of the destination automatically. Moves files only; it never renames code symbols.",
      parameters: {
        type: "object" as const,
        properties: {
          from: { type: "string", description: "Existing relative path to move." },
          to: { type: "string", description: "New relative path." },
          overwrite: {
            type: "boolean",
            description: "Replace the destination if it already exists. Default false."
          },
          update_imports: {
            type: "array",
            items: { type: "string" },
            description:
              'Source files: paths whose imports may be rewritten to follow the move, e.g. ["."].'
          }
        },
        required: ["from", "to"]
      }
    }
  }
];

export const WORKSPACE_WRITE_TOOL_SCHEMAS_ICONS = toolIcons({
  write: [
    "workspace_create",
    "workspace_append",
    "workspace_replace",
    "workspace_edit_anchored",
    "workspace_delete",
    "workspace_move"
  ]
});
