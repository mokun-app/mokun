// QuitConfirmation.swift
// Quitting ends the task in progress and stops every schedule and folder trigger: ask once per quit while it would.
// Same shape as the unsaved-edits question (`WorkspaceEditorStore.quitReply`): an alert whose button names the action.

import AppKit

enum QuitConfirmation {
    /// What a quit would end; the work in progress is named first, it is lost for good.
    enum Loss: Equatable {
        case work
        case schedules
    }

    /// What this quit would lose; nil when it asks nothing, as while the system is shutting down or
    /// logging out (a question there blocks it).
    static func loss(working: Bool, status: AgentsStatus?, quitReason: UInt32?) -> Loss? {
        if quitReason.map(systemReasons.contains) ?? false { return nil }
        if working { return .work }
        return AgentKeepAlive.keepsRunning(status) ? .schedules : nil
    }

    /// The four-character codes of `kAEShutDown`, `kAERestart`, `kAEReallyLogOut` and `kAELogOut`.
    private static let systemReasons: Set<UInt32> = [0x7368_7574, 0x7265_7374, 0x726C_676F, 0x6C6F_676F]
    private static let quitReasonKeyword: AEKeyword = 0x7768_793F

    /// Why the quit in flight was asked for, when the system says (`'why?'` attribute of the quit event).
    static func currentQuitReason() -> UInt32? {
        NSAppleEventManager.shared().currentAppleEvent?.attributeDescriptor(forKeyword: quitReasonKeyword)?.enumCodeValue
    }

    /// The question; true when the user quits anyway.
    @MainActor
    static func askToQuit(losing loss: Loss) -> Bool {
        let alert = NSAlert()
        alert.alertStyle = .warning
        switch loss {
        case .work:
            alert.messageText = String(localized: "Mokun is still working")
            alert.informativeText = String(localized: "Quitting stops the task in progress. If you only close the window, it goes on.")
        case .schedules:
            alert.messageText = String(localized: "Scheduled automations stop until you open Mokun again")
            alert.informativeText = String(localized: "Automations with a schedule or a folder only start while Mokun is running.")
        }
        alert.addButton(withTitle: String(localized: "Cancel"))
        alert.addButton(withTitle: String(localized: "Quit"))
        alert.buttons.last?.hasDestructiveAction = true
        NSApp.activate(ignoringOtherApps: true)
        return alert.runModal() == .alertSecondButtonReturn
    }
}
