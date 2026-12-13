import SwiftUI

/// What the Design preview's page tools add over a page in the Canvas,
/// drawn over the page: the "earlier version" banner on top, and the card in
/// the top-trailing corner — the selection card of the element just picked
/// (Change, Comment; for a page whose kind has no `edit`, the comment alone),
/// or the page's comments or History. All of it is the Design tab's own views.
struct ChatCanvasDesignLayer: View {
    let design: ChatCanvasDesign
    /// "Ask in chat" from the comment card: the picked element goes to the composer instead.
    let onAskInChat: (DesignPreviewPick) -> Void

    @State private var text = ""

    var body: some View {
        ZStack(alignment: .topTrailing) {
            VStack(spacing: 8) {
                if design.versions.isViewingEarlier {
                    DesignHistoryBanner(versions: design.versions)
                }
                Spacer(minLength: 0)
            }
            .padding(.top, 12)
            .frame(maxWidth: .infinity)
            card
                .padding(12)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
        // A card closed with text in it does not hand that text to the next element.
        .onChange(of: design.comments.pending) { _, pending in
            if pending == nil { text = "" }
        }
        // The selection card closed (its own close, saved, sent): comment mode picks the next element.
        .onChange(of: design.select.picked) { previous, next in
            if previous != nil, next == nil { design.finishComment() }
        }
    }

    @ViewBuilder
    private var card: some View {
        if design.offersEditing, design.select.picked != nil {
            // The selection bar rides on the page's frame.
            EmptyView()
        } else if let anchor = design.comments.pending, let pick = design.picked {
            DesignPanelCard(title: anchor.label, onClose: { design.finishComment() }) {
                DesignCommentForm(
                    comments: design.comments,
                    text: $text,
                    save: { await design.comments.add(text: $0) },
                    onSaved: { design.finishComment() },
                    onAskInChat: { onAskInChat(pick) }
                )
                .padding(.horizontal, 10)
                .padding(.bottom, 10)
            }
        } else if let panel = design.panel {
            DesignPanelCard(title: title(of: panel), onClose: { design.panel = nil }) { content(of: panel) }
        }
    }

    private func title(of panel: ChatCanvasDesign.Panel) -> String {
        switch panel {
        case .comments: return MokunAction.designComment.text()
        case .history: return String(localized: "History")
        }
    }

    @ViewBuilder
    private func content(of panel: ChatCanvasDesign.Panel) -> some View {
        switch panel {
        case .comments:
            DesignCommentsPanel(comments: design.comments, chatSessionId: nil, maxListHeight: 320)
        case .history:
            DesignVersionsPanel(
                store: design.versions,
                onShow: { design.versions.show($0) },
                onShowCurrent: { design.versions.showCurrent() },
                onRestore: { version in Task { await design.versions.restore(version) } },
                copiedFrom: design.history.copiedFrom
            )
            // Read when it opens, again for another page and after each write of it.
            .task(id: design.versions.page) { await design.versions.load() }
        }
    }
}

/// Improve, Undo / Redo and History: the Canvas page's rows in "…".
struct ChatCanvasDesignItems: View {
    let design: ChatCanvasDesign
    /// Mokun is working: the requests that put it to work wait.
    let isRunning: Bool

    var body: some View {
        if design.offersReview {
            let lock = design.lock(running: isRunning)
            Button { design.request(.improve, running: isRunning) } label: {
                Label(DesignActionKind.improve.label, systemImage: DesignActionKind.improve.systemImage)
            }
            .help(lock ?? DesignActionKind.improve.help)
            .disabled(lock != nil)
        }
        if design.offersEditing {
            DesignHistoryMenuItems(history: design.history) { design.stepHistory($0) }
        }
        Button { design.togglePanel(.history) } label: {
            Label("History", systemImage: "clock.arrow.circlepath")
        }
    }
}
