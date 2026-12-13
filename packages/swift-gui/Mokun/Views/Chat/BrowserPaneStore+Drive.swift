import Foundation

extension BrowserPaneStore {
    /// The dock's "Selbst steuern" (`take`) and "Weiter" (`release`). The state that
    /// follows comes back with the pane state; a refusal shows as the pane's notice.
    @discardableResult
    func drive(_ action: BrowserDriveAction, sessionId: String?) -> Task<Void, Never> {
        lastError = nil
        return Task { [weak self, client] in
            guard let driver = client as? BrowserPaneDriveClient else { return }
            let result = await driver.browserPaneDrive(action, sessionId: sessionId)
            if !result.success {
                self?.lastError = result.reason ?? String(localized: "The page could not be handed over.")
            }
        }
    }
}
