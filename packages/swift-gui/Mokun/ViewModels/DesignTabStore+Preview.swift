// DesignTabStore+Preview.swift
// The open design's preview: which pages exist (`listChatArtifactPreviews`,
// every chat of the project), which one the preview shows, the "New version
// ready" chip, design actions, the device view and zoom.
// Picking a page never swaps the chat; an action on a page another chat wrote
// brings that chat up, because only it can address the page.

import AppKit
import CoreGraphics
import Foundation

extension DesignTabStore {
    var selectedUnit: DesignPreviewUnit? {
        units.first { unit in unit.pages.contains { $0.id == selectedPageId } }
    }

    var selectedPage: DesignPreviewPage? {
        units.lazy.flatMap(\.pages).first { $0.id == self.selectedPageId }
    }

    var selectedRef: String? { selectedPage?.ref }

    /// The page the preview shows: the selected one, or the page a link in it
    /// opened. Pins, select, Edit and Ask in chat act on this page.
    var shownPage: DesignPreviewPage? {
        guard let selected = selectedPage else { return nil }
        guard let ref = preview.shownRef, ref != selected.ref else { return selected }
        if let listed = allPages.first(where: { $0.sessionId == selected.sessionId && $0.ref == ref }) { return listed }
        let root = selected.absolutePath.hasSuffix(selected.ref)
            ? String(selected.absolutePath.dropLast(selected.ref.count))
            : ""
        return DesignPreviewPage(
            sessionId: selected.sessionId,
            ref: ref,
            absolutePath: root.isEmpty ? "" : root + ref,
            title: preview.shownTitle,
            modifiedAt: 0
        )
    }

    var allPages: [DesignPreviewPage] { units.flatMap(\.pages) }

    /// What an action started now acts on: the page the preview shows, and the version of it.
    var actionTarget: DesignActionTarget? {
        shownPage.map { DesignActionTarget(sessionId: $0.sessionId, ref: $0.ref, version: versions.shownRunId) }
    }

    /// What the preview shows now — version, deck slide, film moment, device — sent with every request and reference.
    var actionView: DesignViewState {
        DesignViewState.current(of: preview, version: versions.shownRunId)
    }

    /// Why the actions on the shown page wait (a disabled row's reason); nil when they are available.
    func actionLock(running: Bool = false) -> String? {
        DesignActionGate.reason(viewingEarlier: versions.isViewingEarlier, drafting: isDrafting, running: running)
    }

    /// Why Present is unavailable: the actions' own reasons, no page chosen yet, or no connection.
    func presentLock(connected: Bool) -> String? {
        if let lock = actionLock() { return lock }
        if selectedPage == nil {
            return String(localized: "No page to present yet", comment: "Design: why Present is disabled")
        }
        if !connected {
            return String(localized: "Reconnect to present this page", comment: "Design: why Present is disabled")
        }
        return nil
    }

    /// The preview shows the draft of a page being written, not a file yet.
    var isDrafting: Bool { preview.target?.draftRevision != nil }

    /// Fills `draftSource` with the end of the streamed source while the page being written renders nothing
    /// yet (nil, or a draft that renders, ends it); `read` fetches it once per change of `chars`.
    func followDraftSource(
        _ want: DesignDraftSourceFeed.Want?, read: @escaping (DesignDraftSourceFeed.Want) async -> String?
    ) {
        draftFeed.follow(want, fetch: read) { [weak self] source in self?.draftSource = source }
    }

    /// Whether `target` is still the page on screen (an answer for another page is dropped).
    private func isShowing(_ target: DesignActionTarget?) -> Bool {
        target?.samePage(as: actionTarget) == true
    }

    /// Re-read whenever the session's files change (`workspaceFilesRevision`).
    /// The listing spans every chat of the project; `sessionId` is the shown chat.
    /// `servesProject` is false while the runtime still serves another folder
    /// (a project switch in flight): its pages are not this project's.
    func refreshPreviews(sessionId: String?, servesProject: Bool = true) {
        previewTask?.cancel()
        guard let sessionId, let client, openProjectId != nil, servesProject else {
            units = []
            return
        }
        let project = openProjectId
        previewTask = Task { [weak self] in
            let next: [DesignPreviewUnit]
            do {
                next = try await client.designPreviews(sessionId: sessionId)
            } catch {
                // The pages already listed stay; a superseded read says nothing.
                guard !Task.isCancelled, (error as? URLError)?.code != .cancelled, let self, self.openProjectId == project else { return }
                self.previewError = DesignFailure.text(error)
                return
            }
            guard !Task.isCancelled, let self, self.openProjectId == project else { return }
            self.units = next
            self.followPresenter()
            self.selectedPageId = Self.nextSelection(
                units: next, current: self.selectedPageId, followNewest: self.followNewest, chat: sessionId
            )
            self.applyFirstListing(next)
            self.newVersionPageId = self.followNewest
                ? nil
                : Self.newerPage(units: next, than: self.selectedPageId, chat: sessionId)
        }
    }

    /// The first listing of an opened design that holds a page decides where it opens (`DesignOpenView`): the board
    /// comes up when its content asks for it, else the shown page takes the keyboard. A design that opens empty
    /// never takes the keyboard for a page that arrives later.
    func applyFirstListing(_ listed: [DesignPreviewUnit]) {
        guard focusesFirstListing else { return }
        focusesFirstListing = false
        guard let view = DesignOpenView.of(listed) else { return }
        if view == .board {
            isBoardOpen = true
        } else {
            preview.requestFocus()
        }
    }

    /// While following: the most recently written page of the shown chat, else
    /// of the whole project. Otherwise the user's pick while it still exists.
    static func nextSelection(units: [DesignPreviewUnit], current: String?, followNewest: Bool, chat: String?) -> String? {
        let pages = units.flatMap(\.pages)
        if !followNewest, let current, pages.contains(where: { $0.id == current }) { return current }
        return newest(pages, chat: chat)?.id
    }

    /// The page "New version ready — View" offers: the newest page (same rule
    /// as following), when it is not the shown one and was written after it.
    static func newerPage(units: [DesignPreviewUnit], than selected: String?, chat: String?) -> String? {
        let pages = units.flatMap(\.pages)
        guard let newest = newest(pages, chat: chat), newest.id != selected else { return nil }
        guard let shown = pages.first(where: { $0.id == selected }) else { return nil }
        return newest.modifiedAt > shown.modifiedAt ? newest.id : nil
    }

    private static func newest(_ pages: [DesignPreviewPage], chat: String?) -> DesignPreviewPage? {
        let own = pages.filter { $0.sessionId == chat }
        return (own.isEmpty ? pages : own).max { $0.modifiedAt < $1.modifiedAt }
    }

    /// The user picks a page. The chat stays where it is: picking is looking.
    /// Picking the selected page while a link led away from it shows it again.
    func selectPage(_ id: String) {
        guard allPages.contains(where: { $0.id == id }) else { return }
        if id == selectedPageId { preview.returnToTarget() }
        followNewest = false
        selectedPageId = id
        if newVersionPageId == id { newVersionPageId = nil }
        notice = nil
    }

    /// A link in the preview opened another page: leaving the page ends an
    /// earlier version, and a variant of the shown design becomes the selected
    /// page — already on screen, so the preview does not load it again.
    func followPreviewLink(_ page: DesignPreviewShownPage) {
        if versions.isViewingEarlier && page.version == nil { versions.showCurrent() }
        guard page.version == nil, let unit = selectedUnit,
              let variant = unit.pages.first(where: { $0.ref == page.ref }),
              variant.id != selectedPageId else { return }
        selectPage(variant.id)
    }

    func selectUnit(_ id: String) {
        guard let unit = units.first(where: { $0.id == id }) else { return }
        let newest = unit.pages.max { $0.modifiedAt < $1.modifiedAt } ?? unit.pages.first
        if let newest { selectPage(newest.id) }
    }

    /// "New version ready — View": show it and follow the newest again.
    func viewNewVersion() {
        guard let id = newVersionPageId else { return }
        selectPage(id)
        followNewest = true
    }

    /// An action on a page another chat wrote goes to that chat, so it comes up
    /// first — where the answer will appear.
    func focusChat(of page: DesignPreviewPage, shownChat: String?) async throws {
        guard !page.sessionId.isEmpty, page.sessionId != shownChat, let client else { return }
        try await client.focusDesignChat(sessionId: page.sessionId)
    }

    /// Improve, a blend with `other`, or a restyle against `changed` — the runtime words the message and sends it
    /// into the page's chat.
    func request(
        _ kind: DesignActionKind, other: DesignPreviewPage? = nil, changed: DesignPageDrift? = nil, shownChat: String?
    ) {
        guard actionLock() == nil, let page = shownPage, let client else { return }
        let started = actionTarget
        let view = actionView
        // One id per user action: the runtime sends a repeat of it (a retry) once.
        let messageId = UUID().uuidString
        previewError = nil
        notice = nil
        if kind == .blend { followNewest = true }
        Task { [weak self] in
            do {
                try await self?.focusChat(of: page, shownChat: shownChat)
                try await client.requestDesignAction(
                    kind, ref: page.ref, other: other, changed: changed, view: view,
                    sessionId: page.sessionId, clientMessageId: messageId
                )
            } catch {
                guard let self, self.isShowing(started) else { return }
                self.previewError = DesignFailure.text(error)
            }
        }
    }

    /// Pages a blend can combine with the shown one: every other page of the
    /// design (the runtime resolves another chat's page by its chat).
    var blendPartners: [DesignPreviewPage] {
        guard let page = shownPage else { return [] }
        return allPages.filter { $0.id != page.id }
    }

    // MARK: Device + zoom (client presentation, `DesignPreviewDisplay`)

    func setDevice(_ device: String) {
        preview.setDevice(device)
    }

    func setZoom(_ zoom: DesignCanvasZoom) {
        preview.setZoom(zoom)
    }

    /// How large the page is drawn.
    var shownZoom: Double? { preview.shownZoom }

    // MARK: Actions on the current file

    /// The selection, Edit and the page's colors and sizes act on the current file: when the
    /// preview switches to another version, they end (and their live preview leaves the page).
    func endActionsOnCurrentFile() {
        select.close()
        if edits.mode != .off { edits.end() }
    }

    /// History's "show": the Edit / Fine-tune changes the switch ends are written first.
    func showVersion(_ version: DesignPageVersion) {
        guard version.snapshotPath != nil else { return }
        edits.flushThen { [weak self] in self?.versions.show(version) }
    }

    /// Esc in the preview, from its chrome or typed into the page: one layer at a time, innermost first — the
    /// page's own selection or select mode and Comments / History back to Change, then, over the board, the
    /// zoom (back to the board), the board itself, then the expanded state. False when none was open.
    @discardableResult
    func closeInnermostLayer() -> Bool {
        if boardZoom.pageOverBoard {
            if !closePageLayer() { boardZoom.leave() }
        } else if isBoardOpen {
            isBoardOpen = false
        } else if !closePageLayer() {
            guard preview.isExpanded else { return false }
            preview.isExpanded = false
        }
        return true
    }

    /// The page's own layers, innermost first; false when none was open.
    private func closePageLayer() -> Bool {
        if select.hasSelection {
            select.close()
        } else if select.isPicking {
            select.cancelPicking()
        } else if showsPagePanel, pagePanel.tab != .change {
            pagePanel.show(.change)
        } else {
            return false
        }
        return true
    }
}
