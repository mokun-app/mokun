/**
 * Project-group panes as schema data — replica of Swift
 * `SettingsView+Project.swift` / `SettingsView+Shell.swift` (what the open
 * project decides for itself; stored in its `.mokun/settings.json`). Types and
 * the renderer contract live in `settings-schema.ts`; app-wide panes stay there.
 */

import type {
  SettingsCategorySchema,
  SettingsCondition,
  SettingsDeepLinkTarget,
  SettingsField,
  SettingsItem
} from "./settings-schema.js";
import { opts } from "./schema-options.js";
import { uiText } from "../../i18n/ui-text.js";

const toggleCard = (
  key: string,
  label: string,
  detail: string,
  disabledWhen?: readonly SettingsCondition[],
  visibleWhen?: readonly SettingsCondition[]
): SettingsField => ({
  key,
  label,
  control: { kind: "toggleCard", detail },
  ...(disabledWhen ? { disabledWhen } : {}),
  ...(visibleWhen ? { visibleWhen } : {})
});

/** The platform the client reports (`ClientCapabilities.platform`), as a host fact. */
const onPlatform = (platform: string): SettingsCondition[] => [
  { key: "platform", source: "host", equals: platform }
];

const inSharedSpace: SettingsCondition[] = [
  { key: "sharedChatSpace", source: "host", truthy: true }
];
const inProject: SettingsCondition[] = [{ key: "sharedChatSpace", source: "host", truthy: false }];

/**
 * The on/off switch of an inherited resource: on the app page (the shared space) it speaks for every
 * chat, in a project it says "in this project".
 */
function appOrProjectSwitch(
  key: string,
  copy: { all: [string, string]; project: [string, string] }
): SettingsField[] {
  return [
    toggleCard(key, copy.all[0], copy.all[1], undefined, inSharedSpace),
    toggleCard(key, copy.project[0], copy.project[1], undefined, inProject)
  ];
}

/** Host fact: the project stores its own value of the switches behind `originKey`. */
const overridden = (originKey: string, truthy: boolean): SettingsCondition[] => [
  ...inProject,
  { key: originKey, source: "host", truthy }
];

/**
 * What a project says about an inherited resource: the one pointer back to the app page that also
 * applies to it, or — once the project has its own value — that, with the way back (`overrideNote`).
 */
function inheritanceNotes(
  originKey: string,
  text: string,
  link: { label: string; target: SettingsDeepLinkTarget }
): SettingsItem[] {
  return [
    {
      type: "note",
      text,
      visibleWhen: overridden(originKey, false),
      link
    },
    { type: "slot", id: "overrideNote", visibleWhen: overridden(originKey, true) }
  ];
}

const subAgentsOff: SettingsCondition[] = [{ key: "subAgentsEnabled", truthy: false }];
const sandboxOff: SettingsCondition[] = [{ key: "shellOsSandboxMode", equals: "off" }];

/** Project-group panes (Swift `SettingsView+Project.swift`). */
export const CUSTOMIZE_SCHEMA_PANES: readonly SettingsCategorySchema[] = [
  {
    id: "memory",
    cards: [
      {
        bare: "memory",
        items: [
          // Mokun Chat has memory only after this opt-in; projects always have it.
          {
            ...toggleCard(
              "chatSpaceMemoryEnabled",
              uiText("settings.project.memory.chatSpace"),
              uiText("settings.project.memory.chatSpaceDetail")
            ),
            visibleWhen: [{ key: "sharedChatSpace", source: "host", truthy: true }]
          },
          // Presence with a lock (GUI rule P4): the switch above unlocks it.
          toggleCard(
            "autoMemoryEnabled",
            uiText("settings.project.memory.auto"),
            uiText("settings.project.memory.autoDetail"),
            [
              { key: "sharedChatSpace", source: "host", truthy: true },
              { key: "chatSpaceMemoryEnabled", truthy: false }
            ]
          )
        ]
      }
    ]
  },
  {
    id: "index",
    cards: [
      {
        bare: "index",
        items: [
          {
            type: "cardGrid",
            items: [
              ...appOrProjectSwitch("projectKnowledgeEnabled", {
                all: [
                  uiText("settings.project.index.search"),
                  uiText("settings.project.index.searchDetailAll")
                ],
                project: [
                  uiText("settings.project.index.search"),
                  uiText("settings.project.index.searchDetail")
                ]
              }),
              {
                ...toggleCard(
                  "projectRerankerEnabled",
                  uiText("settings.project.index.rerank"),
                  uiText("settings.project.index.rerankDetail")
                ),
                disabledWhenAny: [
                  { key: "projectKnowledgeEnabled", truthy: false },
                  { key: "semanticMemoryEnabled", truthy: false }
                ]
              }
            ]
          },
          {
            type: "note",
            text: uiText("settings.project.index.semanticOff"),
            visibleWhen: [
              { key: "projectKnowledgeEnabled", truthy: true },
              { key: "semanticMemoryEnabled", truthy: false }
            ],
            link: { label: uiText("settings.project.index.openSettings"), target: "memory" }
          }
        ]
      }
    ]
  },
  {
    id: "subAgents",
    cards: [
      {
        id: "sub-agents",
        title: uiText("settings.project.subAgents.title"),
        items: [
          toggleCard(
            "subAgentsEnabled",
            uiText("settings.project.subAgents.enable"),
            uiText("settings.project.subAgents.enableDetail")
          )
        ]
      },
      {
        id: "helper-model",
        title: uiText("settings.project.subAgents.modelTitle"),
        subtitle: uiText("settings.project.subAgents.modelSubtitle"),
        disabledWhen: subAgentsOff,
        items: [{ type: "slot", id: "subAgentRole" }]
      },
      {
        id: "parallel-work",
        title: uiText("settings.project.subAgents.parallelTitle"),
        subtitle: uiText("settings.project.subAgents.parallelSubtitle"),
        disabledWhen: subAgentsOff,
        items: [
          {
            key: "maxConcurrentSubAgents",
            label: uiText("settings.project.subAgents.atOnce"),
            control: { kind: "stepper", min: 1, max: 16 }
          },
          {
            type: "note",
            text: uiText("settings.project.subAgents.parallelNote")
          }
        ]
      }
    ]
  },
  {
    id: "security",
    cards: [
      {
        id: "shell-commands",
        title: uiText("settings.project.shell.title"),
        subtitle: uiText("settings.project.shell.subtitle"),
        items: [
          toggleCard(
            "shellAutoApprove",
            uiText("settings.project.shell.autoApprove"),
            uiText("settings.project.shell.autoApproveDetail")
          ),
          {
            key: "shellOsSandboxMode",
            label: uiText("settings.project.shell.sandbox"),
            control: {
              kind: "picker",
              options: opts(
                ["prefer", uiText("settings.project.shell.whenAvailable")],
                ["require", uiText("settings.common.always")],
                ["off", uiText("settings.common.off")]
              )
            }
          },
          // Each OS names only its own sandbox.
          {
            type: "note",
            text: uiText("settings.project.shell.sandboxNoteMacos"),
            visibleWhen: onPlatform("macos")
          },
          {
            type: "note",
            text: uiText("settings.project.shell.sandboxNoteLinux"),
            visibleWhen: onPlatform("linux")
          },
          {
            type: "note",
            text: uiText("settings.project.shell.sandboxNoteWindows"),
            visibleWhen: onPlatform("windows")
          },
          {
            type: "slot",
            id: "sandboxStatus",
            visibleWhen: [{ key: "shellOsSandboxMode", notEquals: "off" }]
          },
          // The registry allowlist and localhost differ per OS sandbox, so does the copy.
          toggleCard(
            "shellSandboxFullNetwork",
            uiText("settings.project.shell.network"),
            uiText("settings.project.shell.networkDetail"),
            sandboxOff,
            onPlatform("macos")
          ),
          toggleCard(
            "shellSandboxFullNetwork",
            uiText("settings.project.shell.network"),
            uiText("settings.project.shell.networkDetailLinux"),
            sandboxOff,
            onPlatform("linux")
          ),
          toggleCard(
            "shellSandboxFullNetwork",
            uiText("settings.project.shell.network"),
            uiText("settings.project.shell.networkDetailWindows"),
            sandboxOff,
            onPlatform("windows")
          ),
          // Only the macOS profile has a local-servers rule; the other sandboxes ignore it.
          toggleCard(
            "shellSandboxLocalServers",
            uiText("settings.project.shell.localServers"),
            uiText("settings.project.shell.localServersDetail"),
            sandboxOff,
            onPlatform("macos")
          ),
          // Windows has no Docker opt-in to give: the toggle is not offered there.
          toggleCard(
            "shellSandboxDockerAccess",
            uiText("settings.project.shell.dockerAccess"),
            uiText("settings.project.shell.dockerAccessDetail"),
            sandboxOff,
            onPlatform("macos")
          ),
          toggleCard(
            "shellSandboxDockerAccess",
            uiText("settings.project.shell.dockerAccess"),
            uiText("settings.project.shell.dockerAccessDetailLinux"),
            sandboxOff,
            onPlatform("linux")
          ),
          {
            key: "shellSandboxFilesystem",
            label: uiText("settings.project.shell.files"),
            control: {
              kind: "picker",
              options: opts(
                ["workspace-write", uiText("settings.project.shell.canChange")],
                ["read-only", uiText("settings.project.shell.readOnly")]
              )
            },
            disabledWhen: sandboxOff
          }
        ]
      },
      {
        // Desktop extra (no Swift row): the runtime's per-project write-review gate.
        id: "file-writes",
        title: uiText("settings.project.writes.title"),
        subtitle: uiText("settings.project.writes.subtitle"),
        items: [
          {
            key: "writeReviewMode",
            label: uiText("settings.project.writes.ask"),
            help: uiText("settings.project.writes.askHelp"),
            control: {
              kind: "menu",
              options: opts(
                ["off", uiText("settings.project.writes.never"), "lightning"],
                ["risky", uiText("settings.project.writes.risky"), "warning"],
                ["all", uiText("settings.project.writes.every"), "shield"]
              )
            }
          }
        ]
      },
      {
        id: "dependencies",
        title: uiText("settings.project.deps.title"),
        subtitle: uiText("settings.project.deps.subtitle"),
        items: [
          toggleCard(
            "npmIgnoreScripts",
            uiText("settings.project.deps.blockScripts"),
            uiText("settings.project.deps.blockScriptsDetail")
          )
        ]
      },
      { slot: "projectHooks" },
      { slot: "skillHookApprovals" }
    ]
  },
  {
    id: "mcp",
    cards: [
      {
        bare: "mcp",
        items: [
          ...appOrProjectSwitch("mcpEnabled", {
            all: [
              uiText("settings.project.mcp.enableAll"),
              uiText("settings.project.mcp.enableAllDetail")
            ],
            project: [
              uiText("settings.project.mcp.enable"),
              uiText("settings.project.mcp.enableDetail")
            ]
          }),
          ...inheritanceNotes("mcpOverridden", uiText("settings.project.mcp.appNote"), {
            label: uiText("settings.project.mcp.openApp"),
            target: "connectors"
          })
        ]
      }
    ]
  },
  {
    id: "skills",
    cards: [
      {
        bare: "skills",
        items: [
          ...appOrProjectSwitch("skillsEnabled", {
            all: [
              uiText("settings.project.skills.enableAll"),
              uiText("settings.project.skills.enableAllDetail")
            ],
            project: [
              uiText("settings.project.skills.enable"),
              uiText("settings.project.skills.enableDetail")
            ]
          }),
          ...inheritanceNotes("skillsOverridden", uiText("settings.project.skills.appNote"), {
            label: uiText("settings.project.skills.openApp"),
            target: "skills"
          })
        ]
      }
    ]
  },
  {
    id: "docsync",
    cards: [
      {
        bare: "docsync",
        items: [
          toggleCard(
            "docSyncEnabled",
            uiText("settings.project.docsync.enable"),
            uiText("settings.project.docsync.enableDetail")
          )
        ]
      }
    ]
  }
];
