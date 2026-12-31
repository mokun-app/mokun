import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";
import { describeShellStartupWaitParam } from "./shell-startup-wait-param.js";
import { STEP_DESCRIPTION_PARAM } from "./step-description-param.js";

import { toolIcons } from "./tool-icons.js";
import { agentShellDialect } from "../../sandbox/agent-shell-path.js";

/** The shell the tools spawn, resolved once, so the text names the syntax that works. */
const SHELL = agentShellDialect();

export const SHELL_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "shell_exec",
      description: `Execute a shell command and wait for completion. How: {command}. Runs via non-interactive ${SHELL.invocation} from the workspace cwd (or working_directory, which must stay inside the workspace). ${SHELL.execNotes} For servers and long-running commands use shell_start. If this returns output or an exit code, the shell tool worked: a non-zero exit is the command's own result, so read the output and diagnose the command instead of claiming shell is unavailable.\n\nWith the OS sandbox on (the default) writes stay in the workspace, temp folders and toolchain caches, and the network reaches at most localhost and, once allowed in this project, the package registries. When the sandbox denies something the result says so: retry that command with escalate=true and the user is asked. Set escalate after a denial; set earlier, a program's first run still stays inside the sandbox and its result says so.\n\nFor reading and finding files prefer \`workspace_read\`, \`workspace_search\` (content) and \`workspace_ls\` with \`pattern\` (file names): their results are paged and structured.\n\nDo not \`npm i -g @smithery/cli\` or \`smithery mcp add\` — use Mokun Connectors then enable_mcp_server.`,
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "The shell command to execute." },
          description: STEP_DESCRIPTION_PARAM,
          timeout_ms: {
            type: "number",
            description:
              "Optional hard timeout (5000-3600000). No default: the task runs until it exits or is killed."
          },
          startup_wait_ms: {
            type: "number",
            description: describeShellStartupWaitParam()
          },
          working_directory: {
            type: "string",
            description:
              "Optional cwd. Must resolve inside the workspace; relative paths are workspace-relative."
          },
          escalate: {
            type: "boolean",
            description:
              "Ask the user to let this command leave the OS sandbox. Set it after a sandbox denial of the command (credentials, apps, other folders, the network)."
          },
          tty: {
            type: "boolean",
            description:
              "Run in a pseudo-terminal, for programs that need one (REPLs, interactive prompts). Answer prompts with shell_task action=stdin."
          }
        },
        required: ["command"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "shell_start",
      description: `Start a shell command in the background and return immediately with a task_id. Runs via ${SHELL.invocation} from the workspace cwd (or working_directory, workspace-contained). Use for long-running commands and for waiting: a polling loop that exits 0 once its condition holds (bounded by timeout_ms), followed by shell_task action=wait, costs no turns. ${SHELL.startNotes} If a command waits for input, inspect it with shell_task action=read or action=wait and answer with shell_task action=stdin, or rerun non-interactively. The OS sandbox works as described for shell_exec; escalate asks the user at once here.`,
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "Command to run in background." },
          description: STEP_DESCRIPTION_PARAM,
          timeout_ms: {
            type: "number",
            description:
              "Optional hard timeout (5000-3600000). No default: the task runs until it exits or is killed."
          },
          working_directory: {
            type: "string",
            description:
              "Optional cwd. Must resolve inside the workspace; relative paths are workspace-relative."
          },
          escalate: {
            type: "boolean",
            description:
              "Ask the user to let this command leave the OS sandbox. Set it after a sandbox denial, or for a command that needs the user's credentials or apps (git push over SSH, docker)."
          },
          tty: {
            type: "boolean",
            description:
              "Run in a pseudo-terminal, for programs that need one (REPLs, interactive prompts). Answer prompts with shell_task action=stdin."
          }
        },
        required: ["command"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "shell_task",
      description:
        "Operate a background shell task through one frontdoor. Use action read|wait|stdin|kill|list; shell_exec and shell_start remain the command frontdoors.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["read", "wait", "stdin", "kill", "list"],
            description:
              "read output from offset, wait for exit, send stdin, kill the task, or list all."
          },
          task_id: { type: "string", description: "Task ID returned by shell_start/shell_exec." },
          offset: {
            type: "number",
            description: "Absolute output offset for action read; pass the last next_offset."
          },
          max_chars: { type: "number", description: "Maximum output characters for action read." },
          timeout_ms: { type: "number", description: "Wait timeout for action wait." },
          wait_for: {
            type: "string",
            enum: ["exit", "port", "url"],
            description:
              "With action=wait: exit (default) waits for the task to finish; port polls a TCP port; url polls a URL. Both poll inside this one call — no turn burned per probe."
          },
          port: {
            type: "number",
            description: "With wait_for=port: the local TCP port to probe (1-65535)."
          },
          url: {
            type: "string",
            description:
              "With wait_for=url: the local URL (http://localhost, 127.0.0.1, [::1]) to poll until it answers."
          },
          input: { type: "string", description: "Text for action stdin." },
          append_newline: { type: "boolean", description: "Append a newline for action stdin." },
          close_stdin: { type: "boolean", description: "Close stdin after action stdin." },
          limit: { type: "number", description: "Maximum tasks for action list." }
        },
        required: ["action"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "shell_stdin",
      description:
        "Send stdin to a running background shell task (shell_start or auto-backgrounded shell_exec). Requires task_id + input. Use ONLY when a task read/wait shows an interactive prompt (y/n, password). This is NOT for writing files — use workspace_create for skill_output/ and other workspace files.",
      parameters: {
        type: "object",
        properties: {
          task_id: { type: "string", description: "Task ID returned by shell_start/shell_exec." },
          input: {
            type: "string",
            description: "Text to send to the command's stdin. Do not include secrets."
          },
          append_newline: {
            type: "boolean",
            description: "Append a newline after the input. Default true."
          },
          close_stdin: {
            type: "boolean",
            description:
              "Close stdin after sending the input. Use when a program waits for EOF. Default false."
          }
        },
        required: ["task_id", "input"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "shell_read",
      description:
        "Read stdout/stderr from a background shell task. Use offset to stream incrementally.",
      parameters: {
        type: "object",
        properties: {
          task_id: { type: "string", description: "Task ID returned by shell_start." },
          offset: {
            type: "number",
            description: "Character offset to read from. Use previous next_offset."
          },
          max_chars: {
            type: "number",
            description: "Max characters to return (200-16000). Default 4000."
          }
        },
        required: ["task_id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "shell_wait",
      description:
        "Wait for a background shell task to complete, or for a port/URL to become ready, then return status and recent output.",
      parameters: {
        type: "object",
        properties: {
          task_id: { type: "string", description: "Task ID returned by shell_start." },
          timeout_ms: {
            type: "number",
            description: "How long to wait before returning (100-120000). Default 30000."
          },
          wait_for: {
            type: "string",
            enum: ["exit", "port", "url"],
            description:
              "exit: wait for the task to finish (default). port: poll a TCP port until it accepts connections. url: poll a URL until it answers. Both poll inside this one call — no turn burned per probe."
          },
          port: {
            type: "number",
            description: "With wait_for=port: the local TCP port to probe (1-65535)."
          },
          url: {
            type: "string",
            description:
              "With wait_for=url: the local URL (http://localhost, 127.0.0.1, [::1]) to poll until it answers."
          }
        },
        required: ["task_id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "shell_kill",
      description: "Terminate a running background shell task.",
      parameters: {
        type: "object",
        properties: {
          task_id: { type: "string", description: "Task ID returned by shell_start." }
        },
        required: ["task_id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "shell_list",
      description: "List recent shell tasks and their current status.",
      parameters: {
        type: "object",
        properties: {
          limit: {
            type: "number",
            description: "Max tasks to include (1-100). Default 20."
          }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "read_terminal",
      description:
        "Read what the user ran and saw in their terminal panel (newest terminals first, screen text without colors). " +
        'Use it when the user refers to output there ("the error I just got"). Read-only; it runs nothing.',
      parameters: {
        type: "object",
        properties: {
          max_chars: {
            type: "number",
            description: "Characters to read from the end (default 6000)."
          },
          terminal: {
            type: "string",
            description: "One terminal's id from a previous read; default the most recent."
          }
        }
      }
    }
  }
];

export const SHELL_TOOLS_ICONS = toolIcons({
  terminal: [
    "shell_exec",
    "shell_start",
    "shell_task",
    "shell_stdin",
    "shell_read",
    "shell_wait",
    "shell_kill",
    "shell_list",
    "read_terminal"
  ]
});
