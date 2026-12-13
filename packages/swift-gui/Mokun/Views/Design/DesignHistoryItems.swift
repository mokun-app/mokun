import SwiftUI

/// Undo and Redo: the rows of the design menus, for the page's history (the same step ⌘Z and ⇧⌘Z
/// make on the page). A step that cannot run stays and says why. The Design preview and the
/// chat Canvas share them.
struct DesignHistoryMenuItems: View {
    let history: DesignPageHistoryStore
    let onStep: (DesignHistoryStep) -> Void

    var body: some View {
        ForEach(DesignHistoryStep.allCases, id: \.self) { step in
            let lock = history.lock(step)
            Button { onStep(step) } label: {
                Label(step.title, systemImage: step.systemImage)
            }
            .help(lock ?? history.detail(step) ?? "")
            .disabled(lock != nil || history.isStepping)
        }
    }
}
