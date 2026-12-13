import Foundation

extension BrowserPaneStore {
    /// What the drawer re-reads for: nil while no page is open.
    func devtoolsKey(_ state: BrowserPaneState?, sessionId: String?) -> BrowserDevtoolsStore.ReadKey? {
        guard let state else { return nil }
        return .init(
            sessionId: sessionId, tabId: state.tabs?.first(where: \.active)?.id, revision: state.logRevision ?? 0)
    }

    /// A drawer row goes to the composer as a chip, like a picked element.
    func attachDevtoolsRow(_ row: BrowserDevtoolsRowRef, sessionId: String?) {
        guard let sessionId, !sessionId.isEmpty else { return }
        let tabId = devtools.loadedTabId
        Task { [weak self, client] in
            let outcome = await (client as? BrowserDevtoolsClient)?
                .browserPanePickRow(row, tabId: tabId, sessionId: sessionId)
            self?.adoptReference(outcome, sessionId: sessionId)
        }
    }
}
