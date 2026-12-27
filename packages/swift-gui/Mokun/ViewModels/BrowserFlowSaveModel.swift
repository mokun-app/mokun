import MokunGUIKit
import Foundation
import Observation

/// "Save as flow" on a finished browser step card: the name prompt, the save, and what the card says afterwards.
@MainActor
@Observable
final class BrowserFlowSaveModel {
    enum Phase: Equatable {
        case idle
        case naming
        case saving
        /// The name is taken; the card asks before it replaces the saved flow.
        case askingReplace(name: String)
        case saved(name: String, steps: Int)
        case failed(String)
    }

    private(set) var phase: Phase = .idle
    private let stepIds: [String]
    private weak var client: BrowserFlowSaveClient?

    init(stepIds: [String], client: BrowserFlowSaveClient?) {
        self.stepIds = stepIds
        self.client = client
    }

    /// A card that is still running, or one without call ids, has nothing to save yet; a flow replays in the pane,
    /// so steps from the user's own browser are none.
    static func canOffer(_ card: BrowserStepCard) -> Bool {
        !card.isRunning && !card.stepIds.isEmpty && card.ownBrowser == nil
    }

    var isNaming: Bool { phase == .naming }

    func beginNaming() { phase = .naming }

    /// Closing the name prompt or declining the replace; a save in flight is not interrupted.
    func cancel() {
        if phase == .naming { phase = .idle }
        if case .askingReplace = phase { phase = .idle }
    }

    func save(name: String, replace: Bool = false) async {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, phase != .saving else { return }
        phase = .saving
        guard let client else {
            phase = .failed(String(localized: "Couldn't save the flow."))
            return
        }
        let result = await client.browserPaneSaveWorkflow(stepIds: stepIds, name: trimmed, replace: replace)
        if result.success {
            phase = .saved(name: result.name ?? trimmed, steps: result.steps)
        } else if result.exists, !replace {
            phase = .askingReplace(name: trimmed)
        } else {
            phase = .failed(result.error ?? String(localized: "Couldn't save the flow."))
        }
    }

    func confirmReplace() async {
        guard case .askingReplace(let name) = phase else { return }
        await save(name: name, replace: true)
    }
}
