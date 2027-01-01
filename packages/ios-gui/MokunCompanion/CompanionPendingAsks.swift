import MokunGUIKit
import Foundation

// The asks a chat raises and the phone answers (`resolvePermission`, `resolveUserInput`).

/// The runtime's parked approval (`pendingPermission` of the companion projection: paths are relative,
/// a remember folder is a label). Every field after `reason` is optional on the wire and read leniently,
/// so a reshaped one never takes the whole `state` frame down with it.
struct PendingPermission: Codable, Equatable {
    let toolCallId: String?
    let toolName: String?
    let reason: String?
    /// The shell command itself, when the prompt is for one.
    let command: String?
    /// Runtime verdict from `shell-safety-policy.ts` (destructive / credential).
    let safetyWarning: String?
    /// `destructive` | `secret_exposure` | `secret_write`; its presence withholds every remember choice.
    let safetyLevel: String?
    /// The agent's own stated reason (`tool-call-purpose.ts`): a claim, shown attributed to the agent.
    var purpose: String? = nil
    /// A compound command split into the parts that each run.
    var commandSegments: [String]? = nil
    /// Command prefixes the ask offers as "always allow" (an MCP tool has none).
    var suggestedPrefixes: [String]? = nil
    /// The folder a write outside the workspace asks about, as the label the phone may send back.
    var rememberPathPrefix: String? = nil
    /// The settings rule the ask offers; `session-shell:` rules live for this chat only.
    var rememberRule: PermissionRememberRule? = nil
    /// A dry run's question about one MCP tool: allow runs it for real, deny skips it.
    var dryRun: PermissionDryRun? = nil
    /// The sub-agent that made the call; nil for the main agent.
    var requestedBy: PermissionRequester? = nil
    /// The card's text and the scopes an answer may be remembered for, built by the runtime in the phone's language.
    var presentation: PermissionPresentation? = nil

    private enum CodingKeys: String, CodingKey {
        case toolCallId, toolName, reason, command, safetyWarning, safetyLevel, purpose
        case commandSegments, suggestedPrefixes, rememberPathPrefix, rememberRule, dryRun, requestedBy
        case presentation
    }

    init(
        toolCallId: String?, toolName: String?, reason: String?, command: String?,
        safetyWarning: String?, safetyLevel: String?, purpose: String? = nil,
        commandSegments: [String]? = nil, suggestedPrefixes: [String]? = nil,
        rememberPathPrefix: String? = nil, rememberRule: PermissionRememberRule? = nil,
        dryRun: PermissionDryRun? = nil, requestedBy: PermissionRequester? = nil,
        presentation: PermissionPresentation? = nil
    ) {
        self.toolCallId = toolCallId
        self.toolName = toolName
        self.reason = reason
        self.command = command
        self.safetyWarning = safetyWarning
        self.safetyLevel = safetyLevel
        self.purpose = purpose
        self.commandSegments = commandSegments
        self.suggestedPrefixes = suggestedPrefixes
        self.rememberPathPrefix = rememberPathPrefix
        self.rememberRule = rememberRule
        self.dryRun = dryRun
        self.requestedBy = requestedBy
        self.presentation = presentation
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        toolCallId = try c.decodeIfPresent(String.self, forKey: .toolCallId)
        toolName = try c.decodeIfPresent(String.self, forKey: .toolName)
        reason = try c.decodeIfPresent(String.self, forKey: .reason)
        command = try c.decodeIfPresent(String.self, forKey: .command)
        safetyWarning = try c.decodeIfPresent(String.self, forKey: .safetyWarning)
        safetyLevel = try c.decodeIfPresent(String.self, forKey: .safetyLevel)
        purpose = try? c.decodeIfPresent(String.self, forKey: .purpose)
        commandSegments = try? c.decodeIfPresent([String].self, forKey: .commandSegments)
        suggestedPrefixes = try? c.decodeIfPresent([String].self, forKey: .suggestedPrefixes)
        rememberPathPrefix = try? c.decodeIfPresent(String.self, forKey: .rememberPathPrefix)
        rememberRule = try? c.decodeIfPresent(PermissionRememberRule.self, forKey: .rememberRule)
        dryRun = try? c.decodeIfPresent(PermissionDryRun.self, forKey: .dryRun)
        requestedBy = try? c.decodeIfPresent(PermissionRequester.self, forKey: .requestedBy)
        presentation = try? c.decodeIfPresent(PermissionPresentation.self, forKey: .presentation)
    }

    /// The runtime's verdict (`PermissionAskFlags`); the raw safety fields decide only for an older Mac.
    var isRefused: Bool { presentation?.refused ?? (safetyLevel == "secret_write") }
    var isSafetyFlagged: Bool { presentation?.flagged ?? !(safetyWarning ?? "").isEmpty }

    /// The agent's stated reason, trimmed; nil when it gave none.
    var agentPurpose: String? {
        let text = purpose?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return text.isEmpty ? nil : text
    }
}

struct PermissionRememberRule: Codable, Equatable, Hashable {
    let rule: String
    /// The scope the button names ("shop.example.com", "git").
    let label: String
}

/// The card's text as the runtime builds it (`agent/presentation/permission-card.ts`).
struct PermissionPresentation: Codable, Equatable, Hashable {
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
    /// The menu text: the scope itself when one rule is offered, else "Always".
    let alwaysLabel: String
    /// Every scope in the runtime's order; empty when nothing may be remembered.
    let alwaysOptions: [PermissionAlwaysOption]
    /// `PermissionAskFlags`: what may be answered. Nil from an older Mac.
    var canAllow: Bool? = nil
    var refused: Bool? = nil
    var flagged: Bool? = nil
}

/// One argument of the call as the runtime words it (`mcp-argument-fields.ts`).
struct PermissionField: Codable, Equatable, Hashable {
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

/// One scope an approval may be remembered for; the phone calls the channel of its `kind`.
struct PermissionAlwaysOption: Codable, Equatable, Hashable, Identifiable {
    enum Kind: String, Codable { case path, rule, prefix, mcpTool, mode }

    let id: String
    let kind: Kind
    let label: String
    let help: String
    /// The folder (as the label the phone may send back), the settings rule, the approval mode to switch this chat to (`mode`), or the first name of `values`.
    let value: String
    /// Every command prefix or tool name the choice saves (`prefix`, `mcpTool`).
    var values: [String]? = nil
    /// How far a remembered command reaches (`project`, `global`); nil from an older computer.
    var scope: String? = nil

    var names: [String] { values ?? [value] }
}

struct PermissionDryRun: Codable, Equatable, Hashable {
    /// `reads` | `destructive`, the runtime's guess at what the tool does.
    var hint: String? = nil
}

struct PermissionRequester: Codable, Equatable, Hashable {
    let id: String
    let name: String
}

struct PendingUserInputOption: Codable, Equatable, Identifiable {
    let id: String
    let label: String
    let description: String?
}

/// Current step of the runtime questionnaire (`state-broadcaster.ts` flattens
/// `steps[stepIndex]` into these fields and adds `stepCount`).
struct PendingUserInput: Codable, Equatable {
    let id: String?
    let kind: String?
    let question: String?
    let reason: String?
    let options: [PendingUserInputOption]?
    let allowFreeform: Bool?
    /// Choice step the user may tick several options of.
    let multiSelect: Bool?
    let placeholder: String?
    /// 0-based index when the runtime walks a multi-step questionnaire.
    let stepIndex: Int?
    let stepCount: Int?
    /// This step's earlier answer when the person came back to it.
    var answered: UserInputAnswered? = nil

    /// Shared kind/freeform/progress rules (MokunGUIKit — same on the Mac).
    var presentation: UserInputStepPresentation {
        UserInputStepPresentation(
            kind: kind,
            hasOptions: !(options ?? []).isEmpty,
            allowFreeform: allowFreeform ?? false,
            multiSelect: multiSelect ?? false,
            stepIndex: stepIndex,
            stepCount: stepCount
        )
    }
}
