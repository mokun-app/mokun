import MokunGUIKit
import Foundation
import Observation

/// The two lists a user's choices against the runtime's default deferred pool are stored in.
struct ActiveToolSwitches: Equatable, Sendable {
    /// Switched off: deferred whatever the default says.
    var disabled: [String] = []
    /// Switched on: on the tool block whatever the default says.
    var enabled: [String] = []
}

extension AppSettings {
    var activeToolSwitches: ActiveToolSwitches {
        get { ActiveToolSwitches(disabled: chatDisabledTools, enabled: chatEnabledTools) }
        set {
            chatDisabledTools = newValue.disabled
            chatEnabledTools = newValue.enabled
        }
    }
}

/// Settings › Active tools: the runtime's list of chat builtins the user may
/// switch off. The switches live in `AppSettings.chatDisabledTools` and `chatEnabledTools`.
@MainActor
@Observable
final class ActiveToolsSettingsModel {
    private(set) var catalog: ActiveToolCatalog?
    var groups: [ActiveToolGroup]? { catalog?.groups }
    private(set) var failure: String?
    private let reads = LatestTaskSlot()

    func load(_ api: ActiveToolCatalogReading) {
        reads.start { [weak self] isCurrent in
            do {
                let next = try await api.chatToolCatalog()
                guard isCurrent() else { return }
                self?.catalog = next
                self?.failure = nil
            } catch {
                guard isCurrent() else { return }
                self?.failure = error.localizedDescription
            }
        }
    }

    func cancelPendingWork() { reads.cancel() }

    /// A tool is on unless it is deferred: (default pool ∪ switched off) − switched on.
    nonisolated static func isOn(_ tool: ActiveTool, switches: ActiveToolSwitches) -> Bool {
        if switches.enabled.contains(tool.name) { return true }
        return !tool.defaultDeferred && !switches.disabled.contains(tool.name)
    }

    /// The lists after one switch, sorted so a save is byte-stable. A tool put back to
    /// its default leaves no entry in either list.
    nonisolated static func switching(_ tool: ActiveTool, on: Bool, in switches: ActiveToolSwitches) -> ActiveToolSwitches {
        var disabled = Set(switches.disabled)
        var enabled = Set(switches.enabled)
        disabled.remove(tool.name)
        enabled.remove(tool.name)
        if on && tool.defaultDeferred { enabled.insert(tool.name) }
        if !on && !tool.defaultDeferred { disabled.insert(tool.name) }
        return ActiveToolSwitches(disabled: disabled.sorted(), enabled: enabled.sorted())
    }

    /// A group or choice counts as on while all of its tools are on.
    nonisolated static func isGroupOn(_ group: ActiveToolGroup, switches: ActiveToolSwitches) -> Bool {
        group.tools.allSatisfy { isOn($0, switches: switches) }
    }

    nonisolated static func switchingGroup(_ group: ActiveToolGroup, on: Bool, in switches: ActiveToolSwitches) -> ActiveToolSwitches {
        group.tools.reduce(switches) { switching($1, on: on, in: $0) }
    }

    /// What an onboarding choice lets Mokun do, in everyday words.
    nonisolated static func groupSummary(_ group: ActiveToolGroup) -> String? {
        switch group.id {
        case "word": return String(localized: "Write Word documents", comment: "Onboarding tools step: what the Word group does")
        case "spreadsheets": return String(localized: "Build Excel workbooks", comment: "Onboarding tools step: what the Excel group does")
        case "presentations": return String(localized: "Make PowerPoint slide decks", comment: "Onboarding tools step: what the PowerPoint group does")
        case "office_edits": return String(localized: "Change Word, Excel and PowerPoint files you already have", comment: "Onboarding tools step: what the Edit Office files group does")
        case "whiteboards": return String(localized: "Sketch diagrams and boards to arrange ideas on", comment: "Onboarding tools step: what the Whiteboards choice does")
        case "browser": return String(localized: "Open websites in the browser pane and click through them", comment: "Onboarding tools step: what the Browser control choice does")
        default: return nil
        }
    }

    /// Schema tokens of the tools still on, and of all listed tools.
    nonisolated static func tokenTotals(_ groups: [ActiveToolGroup], switches: ActiveToolSwitches) -> (on: Int, all: Int) {
        let tools = groups.flatMap(\.tools)
        return (
            tools.filter { isOn($0, switches: switches) }.reduce(0) { $0 + $1.tokens },
            tools.reduce(0) { $0 + $1.tokens }
        )
    }

    nonisolated static func thousandsOfTokens(_ tokens: Int) -> String {
        let thousands = (Double(tokens) / 1_000).formatted(
            .number.precision(.fractionLength(1)).locale(UiFormattingLocale.current())
        )
        return String(localized: "\(thousands)k tokens")
    }

    /// The group's name in the app's language; an id this build does not know shows the runtime's label.
    nonisolated static func groupTitle(_ group: ActiveToolGroup) -> String {
        switch group.id {
        case "files": return String(localized: "Files")
        case "web": return String(localized: "Web")
        case "artifacts": return String(localized: "Pages & whiteboards", comment: "Settings › Active tools group")
        case "word": return String(localized: "Word", comment: "Settings › Active tools group (product name)")
        case "spreadsheets": return String(localized: "Excel", comment: "Settings › Active tools group (product name)")
        case "presentations": return String(localized: "PowerPoint", comment: "Settings › Active tools group (product name)")
        case "office_edits": return String(localized: "Edit Office files", comment: "Settings › Active tools group")
        case "analysis": return String(localized: "Data analysis", comment: "Settings › Active tools group")
        case "tasks": return String(localized: "Tasks")
        case "code": return String(localized: "Shell & checks", comment: "Settings › Active tools group: shell commands and page checks")
        case "integrations": return String(localized: "Connectors", comment: "Settings page")
        case "whiteboards": return String(localized: "Whiteboards", comment: "Onboarding tools step choice")
        case "browser": return String(localized: "Browser control", comment: "Onboarding tools step choice: the agent operating the browser pane")
        default: return group.label
        }
    }
}
