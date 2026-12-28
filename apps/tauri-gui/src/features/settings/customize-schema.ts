/**
 * Project panes as schema data (Swift `ProjectSettingsSections.swift`): the switches a project can decide
 * itself. Shell & security is `ShellSecurityPage.tsx`. Types and
 * the renderer contract live in `settings-schema.ts`; app-wide panes stay there.
 */

import type {
  SettingsCategorySchema,
  SettingsCondition,
  SettingsField
} from "./settings-schema.js";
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
          ),
          { type: "slot", id: "libraries" }
        ]
      }
    ]
  }
];
