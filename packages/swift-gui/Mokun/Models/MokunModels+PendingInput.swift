// Models/MokunModels+PendingInput.swift
// Pending permission / user-input / native-image / thinking-capability models, split out of MokunModels+AgentState.swift.

import MokunGUIKit
import Foundation

// MARK: - Agent State

struct PendingPermission: Codable {
    let toolCallId: String
    let toolName: String
    let reason: String
    let command: String?
    let commandSegments: [String]?
    let suggestedPrefixes: [String]?
    /// Human-readable warning from `shell-safety-policy.ts` — set when the
    /// command is destructive or touches credentials. Shown prominently.
    let safetyWarning: String?
    /// `destructive` | `secret_exposure` | `secret_write`. Its mere presence
    /// means the command must never be offered as "trust for next time":
    /// the runtime already withholds `suggestedPrefixes`, but this view has a
    /// local fallback that would otherwise invent them anyway.
    let safetyLevel: String?
    /// Folder offered as "always allow" for a write that left the workspace.
    /// Present only for a path-boundary prompt, never for a shell command —
    /// the two have different "remember" channels (audit B4).
    let rememberPathPrefix: String?
    /// Sub-agent that made the call; nil for the main agent's own calls.
    var requestedBy: PermissionRequester? = nil
    /// The agent's own stated reason (`tool-call-purpose.ts`). A claim, shown
    /// attributed to the agent below `reason`, which is the runtime's
    /// description of what will actually run.
    var purpose: String? = nil
    /// Settings allow rule the runtime offers as "always" (a browser host); the
    /// runtime accepts back only this exact rule.
    var rememberRule: PermissionRememberRule? = nil
    /// Present while a dry run waits on this MCP tool (`reason` is its label): run it for real, or skip it.
    var dryRun: AgentDryRunAsk? = nil
    /// The card's text and the scopes an answer may be remembered for, built by the runtime
    /// (`agent/presentation/permission-card.ts`) in this app's language.
    var presentation: PermissionPresentation? = nil

    /// This prompt is about a write path, not a shell command.
    var isPathPrompt: Bool { !(rememberPathPrefix ?? "").isEmpty }
}

struct PermissionPresentation: Codable, Equatable {
    let title: String
    /// The tool label, the folder of a path prompt, or the sub-agent and its tool.
    let subtitle: String
    /// What will run; nil for a dry run's question.
    let preview: String?
    /// The call's arguments as a read-only form (an MCP tool); nil when the preview is a command.
    var fields: [PermissionField]? = nil
    /// What the call does in one sentence, in this app's language; nil when none was learned.
    var sentence: String? = nil
    /// Why the call is asked although the approval mode would run it; nil when the card says it already.
    var why: String? = nil
    /// The unified diff of a file edit, in the format of a tool row's `presentation.diff`; may span several files.
    var diff: String? = nil
    /// The button text: the scope itself when one rule is offered, else "Always".
    let alwaysLabel: String
    /// Every scope in the runtime's order; empty when nothing may be remembered.
    let alwaysOptions: [PermissionAlwaysOption]
    /// Whether an Allow is offered, and whether the runtime refused the call outright
    /// (`permission-ask-flags.ts`); absent from an older runtime.
    var canAllow: Bool? = nil
    var refused: Bool? = nil
}

/// One argument of the call as the runtime words it (`mcp-argument-fields.ts`).
struct PermissionField: Codable, Equatable {
    let label: String
    /// Empty for a group: the label heads the fields one level deeper.
    let value: String
    /// The connector's own description of the field.
    var hint: String? = nil
    /// Multi-line or long: shown as a monospaced block.
    var block: Bool? = nil
    let depth: Int

    var isBlock: Bool { block == true }
    var isGroup: Bool { value.isEmpty }
}

/// One scope an approval may be remembered for; the client calls the channel of its `kind`.
struct PermissionAlwaysOption: Codable, Equatable, Identifiable {
    enum Kind: String, Codable { case path, rule, prefix, mcpTool, mode }

    let id: String
    let kind: Kind
    let label: String
    let help: String
    /// The folder, the settings rule, the approval mode to switch this chat to (`mode`), or the first name of `values`.
    let value: String
    /// Every command prefix or tool name the choice saves (`prefix`, `mcpTool`).
    var values: [String]? = nil
    /// How far a remembered command reaches (`project`, `global`); sent back with the choice.
    var scope: String? = nil
    /// Heading of the choices that differ only in `scope`, and this one's text under it.
    var group: String? = nil
    var shortLabel: String? = nil

    var names: [String] { values ?? [value] }

    /// The menu's sections: choices of one `group` stand under it, any other stands alone.
    static func sections(_ options: [PermissionAlwaysOption]) -> [(heading: String?, options: [PermissionAlwaysOption])] {
        options.reduce(into: []) { sections, option in
            if let last = sections.last, last.heading == option.group {
                sections[sections.count - 1].options.append(option)
            } else {
                sections.append((option.group, [option]))
            }
        }
    }
}

struct PermissionRememberRule: Codable, Hashable {
    let rule: String
    /// Its scope for the button ("shop.example.com").
    let label: String
}

struct PermissionRequester: Codable, Hashable {
    let id: String
    let name: String
}

struct PendingUserInputOption: Codable, Identifiable, Sendable {
    let id: String
    let label: String
    let description: String?
}

struct PendingUserInputTreeNode: Codable, Identifiable, Sendable {
    let name: String
    let value: String?
    let children: [PendingUserInputTreeNode]?
    var id: String { "\(name)|\(value ?? "")" }
}

struct PendingUserInputFormField: Codable, Identifiable, Sendable {
    let id: String
    let kind: String
    let label: String
    let options: [PendingUserInputOption]?
    let allowFreeform: Bool?
    let placeholder: String?
}

struct PendingUserInput: Codable, Sendable {
    let id: String
    let kind: String?
    let question: String
    let reason: String?
    let options: [PendingUserInputOption]
    let allowFreeform: Bool
    /// Choice step the user may tick several options of.
    let multiSelect: Bool?
    let placeholder: String?
    let tree: [PendingUserInputTreeNode]?
    let allowFiles: Bool?
    let allowDirectories: Bool?
    let formFields: [PendingUserInputFormField]?
    /// 0-based index when the runtime walks a multi-step questionnaire.
    let stepIndex: Int?
    let stepCount: Int?
    /// This step's earlier answer when the person came back to it.
    let answered: UserInputAnswered?

    /// Shared kind/freeform/progress rules (MokunGUIKit — same on the Companion).
    var presentation: UserInputStepPresentation {
        UserInputStepPresentation(
            kind: kind,
            hasOptions: !options.isEmpty,
            allowFreeform: allowFreeform,
            multiSelect: multiSelect ?? false,
            stepIndex: stepIndex,
            stepCount: stepCount
        )
    }
}

struct ChatThinkingLevel: Codable, Equatable, Identifiable {
    let id: String
    let label: String
}

struct ChatThinkingCapabilities: Codable, Equatable {
    let controllable: Bool
    let levels: [ChatThinkingLevel]
    let defaultLevelId: String
    let helpText: String
    let discovered: Bool
    /// The level a design on this model runs at; only `getThinkingVariants` says it.
    let designLevelId: String?

    enum CodingKeys: String, CodingKey {
        case controllable, levels, defaultLevelId, helpText, discovered, designLevelId
    }

    init(
        controllable: Bool,
        levels: [ChatThinkingLevel] = [],
        defaultLevelId: String = "auto",
        helpText: String,
        discovered: Bool = false,
        designLevelId: String? = nil
    ) {
        self.controllable = controllable
        self.levels = levels
        self.defaultLevelId = defaultLevelId
        self.helpText = helpText
        self.discovered = discovered
        self.designLevelId = designLevelId
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        controllable = try c.decode(Bool.self, forKey: .controllable)
        levels = (try? c.decode([ChatThinkingLevel].self, forKey: .levels)) ?? []
        defaultLevelId = (try? c.decode(String.self, forKey: .defaultLevelId)) ?? "auto"
        helpText = try c.decode(String.self, forKey: .helpText)
        discovered = (try? c.decode(Bool.self, forKey: .discovered)) ?? false
        designLevelId = try? c.decodeIfPresent(String.self, forKey: .designLevelId)
    }

    static let unknown = ChatThinkingCapabilities(
        controllable: true,
        levels: [
            ChatThinkingLevel(id: "auto", label: String(localized: "Auto")),
            ChatThinkingLevel(id: "off", label: String(localized: "Off")),
            ChatThinkingLevel(id: "high", label: String(localized: "High"))
        ],
        defaultLevelId: "auto",
        helpText: String(localized: "Thinking support is unknown for this model.")
    )
}

