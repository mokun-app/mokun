import MokunGUIKit
import Foundation
import Observation

/// Settings › Active tools: the runtime's list of chat builtins the user may
/// switch off. The switches themselves live in `AppSettings.chatDisabledTools`.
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

    /// The switched-off list after one switch, sorted so a save is byte-stable.
    nonisolated static func switching(_ name: String, on: Bool, in disabled: [String]) -> [String] {
        var next = Set(disabled)
        if on { next.remove(name) } else { next.insert(name) }
        return next.sorted()
    }

    /// A group or choice counts as on while none of its tools is switched off.
    nonisolated static func isGroupOn(_ group: ActiveToolGroup, disabled: [String]) -> Bool {
        let off = Set(disabled)
        return group.tools.allSatisfy { !off.contains($0.name) }
    }

    nonisolated static func switchingGroup(_ group: ActiveToolGroup, on: Bool, in disabled: [String]) -> [String] {
        group.tools.reduce(disabled) { switching($1.name, on: on, in: $0) }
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
    nonisolated static func tokenTotals(_ groups: [ActiveToolGroup], disabled: [String]) -> (on: Int, all: Int) {
        let off = Set(disabled)
        let tools = groups.flatMap(\.tools)
        return (
            tools.filter { !off.contains($0.name) }.reduce(0) { $0 + $1.tokens },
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
