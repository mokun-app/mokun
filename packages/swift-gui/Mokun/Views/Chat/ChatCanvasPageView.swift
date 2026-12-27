import MokunGUIKit
import SwiftUI

/// An HTML page in the chat Canvas: the Design preview's page view
/// (`ArtifactPageView`, one page agent) at the session's device view and
/// zoom, the model's draft while it writes this page, Select → ask in chat,
/// comment pins and earlier versions (`ChatCanvasDesign`), and under it the
/// deck and film bars of the pages that have one. The pane owns the host, so
/// its toolbar reads the same deck position and film.
struct ChatCanvasPageView: View {
    let artifact: InspectorArtifact
    let host: DesignPreviewHost
    /// Pins, the picked element's card and the earlier version shown.
    @Bindable var design: ChatCanvasDesign
    /// Bumped by a write or a reload.
    let revision: Int
    @Binding var pickError: String?
    @Binding var loadError: String?

    @Environment(ChatCanvasStore.self) private var canvasStore
    @Environment(MokunAPIService.self) private var apiService
    @Environment(ComposerReferenceInbox.self) private var references

    private var sessionId: String? { apiService.currentState?.sessionId }

    private var pageContext: ArtifactPageContext? {
        ArtifactPageContext(api: apiService, sessionId: sessionId)
    }

    private var draft: DesignDraftStep? { Self.draft(of: artifact, api: apiService) }

    /// The draft of the page while the model writes it; the Canvas never follows another page.
    /// A chat page is named by its ref, a code session's mockup by its workspace-relative path.
    static func draft(of artifact: InspectorArtifact, api: MokunAPIService) -> DesignDraftStep? {
        guard let ref = CodeCanvasPage.draftRef(of: artifact), let chat = ArtifactPageContext(api: api)?.sessionId else { return nil }
        return DesignDraftPreview.shown(in: api.liveTurn.presentation?.steps, children: api.childDrafts, page: (chat, ref))
    }

    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                if let pageContext {
                    ArtifactPageView(
                        path: artifact.path,
                        context: pageContext,
                        ref: artifact.ref,
                        revision: revision,
                        device: canvasStore.device(for: sessionId),
                        zoom: canvasStore.zoom(for: sessionId),
                        draft: draft,
                        sharedHost: host,
                        scrollsOverflow: true,
                        onLoadError: { loadError = $0 },
                        version: design.versions.shownRunId,
                        picking: $design.isPicking,
                        pickMode: design.purpose == .comment ? .edit : .reference,
                        onPicked: { pick in
                            if design.purpose == .comment {
                                design.adopt(pick)
                            } else {
                                askInChat(pick, path: artifact.path, context: pageContext)
                            }
                        },
                        onCollected: { design.collect($0) },
                        onCollectionEmptied: { design.collectionEmptied() },
                        onPickRefused: { design.refuse($0) },
                        frameLayer: { display in
                            AnyView(DesignSelectionBarLayer(store: design, host: host, display: display))
                        }
                    )
                    .background(canvasStore.device(for: sessionId) == DesignPreviewDevice.fit.id ? Color.clear : MokunTheme.panelMuted.opacity(MokunOpacity.faint))
                }
                ChatCanvasDesignLayer(design: design) { pick in
                    if let pageContext { askInChat(pick, path: artifact.path, context: pageContext) }
                }
                captions
                if let message = pageContext == nil ? String(localized: "Mokun is not connected.") : loadError {
                    MokunEmptyState(
                        systemImage: "exclamationmark.triangle",
                        title: "Preview failed",
                        text: .verbatim(message)
                    )
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(MokunTheme.windowBackground.opacity(MokunOpacity.nearSolid))
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            ChatCanvasDeckBar(host: host)
            DesignMotionBar(host: host)
        }
        // The page ended the mode (a pick, Esc in it): a collected selection goes with it.
        .onChange(of: design.isPicking) { _, on in
            if !on { design.pickingEnded() }
        }
        // Opened by the user: the page takes the keyboard (arrows step a deck, ⌘+ zooms it).
        .onChange(of: canvasStore.wantsFocus(for: sessionId), initial: true) { _, wants in
            guard wants else { return }
            host.requestFocus()
            canvasStore.takeFocusRequest(sessionId: sessionId)
        }
        .onChange(of: apiService.chromeState?.generating == true, initial: true) { _, running in
            design.turnRunning(running)
        }
        // A zoom key inside the page moves the host's zoom; the session keeps it.
        .onChange(of: host.zoom) { _, zoom in
            if host.target != nil { canvasStore.setZoom(zoom, sessionId: sessionId) }
        }
    }

    private var captions: some View {
        VStack {
            Spacer()
            if design.collected != nil {
                if let pickError {
                    DesignCaptionPill(text: pickError, tint: MokunTheme.danger)
                        .mokunTapAction(takesFocus: false) { self.pickError = nil }
                }
                DesignCollectChip(
                    count: design.collected?.selection.count ?? 0,
                    quickEdit: design.offersEditing
                        ? DesignCollectChip.QuickEdit(
                            lock: design.quickEditLock, isSending: design.quickEdit.isSending, send: quickEditCollected
                        )
                        : nil,
                    onAsk: {
                        if let pick = design.collected, let pageContext { askInChat(pick, path: artifact.path, context: pageContext) }
                    },
                    onCancel: { design.endPicking() }
                )
            } else if design.isPicking {
                DesignCaptionPill(
                    text: design.purpose == .comment
                        ? String(localized: "Click an element to select it · Esc cancels")
                        : String(localized: "Click an element to ask about it · Esc cancels"),
                    tint: MokunTheme.accent
                )
            } else if let pickError {
                DesignCaptionPill(text: pickError, tint: MokunTheme.danger)
                    .mokunTapAction(takesFocus: false) { self.pickError = nil }
            } else if draft != nil {
                DesignCaptionPill(text: String(localized: "Drafting…"), tint: MokunTheme.inkSecondary)
            }
        }
        .padding(.bottom, 12)
    }

    /// Quick edit for the collected selection: the chip leaves once the runtime took the sentence.
    private func quickEditCollected(_ sentence: String) async -> Bool {
        guard let pick = design.collected else { return false }
        let sent = await design.sendQuickEdit(sentence, pick: pick)
        if sent { design.endPicking() }
        return sent
    }

    /// Ask in chat: the picked element becomes a reference chip in this chat's composer.
    private func askInChat(_ pick: DesignPreviewPick, path: String, context: ArtifactPageContext) {
        let sessionId = context.sessionId
        Task {
            // What the Canvas shows when the user asks, not when the answer arrives.
            let view = design.viewState
            switch await apiService.admitCanvasElementReference(path: path, pick: pick, view: view, sessionId: sessionId) {
            case .attached(let attachment):
                pickError = nil
                references.deliverReference(attachment, sessionId: sessionId)
                // From the comment card: the chip replaces the comment, so comment mode ends;
                // a collected selection is asked about in one go.
                if design.purpose == .comment || design.collected != nil { design.endPicking() }
            case .rejected(_, let reason):
                pickError = reason
            }
        }
    }
}

/// The slide bar under a deck page: previous, "Slide 3 of 12", next. It follows
/// what the page agent reports (`DesignPreviewHost.deckPosition`) and shows
/// nothing for any other page; the buttons are the agent's `deckGo`.
struct ChatCanvasDeckBar: View {
    let host: DesignPreviewHost

    var body: some View {
        if let position = host.deckPosition, position.total > 0 {
            VStack(spacing: 0) {
                MokunDivider(strength: .section)
                HStack(spacing: 8) {
                    MokunToolbarButton(
                        systemImage: "chevron.left", help: "Previous slide",
                        size: MokunControlSize.miniIcon
                    ) { host.goDeck(.prev) }
                    .disabled(position.index <= 0)
                    Text("Slide \(position.index + 1) of \(position.total)")
                        .font(MokunType.chrome(MokunType.caption))
                        .monospacedDigit()
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(1)
                    MokunToolbarButton(
                        systemImage: "chevron.right", help: "Next slide",
                        size: MokunControlSize.miniIcon
                    ) { host.goDeck(.next) }
                    .disabled(position.index >= position.total - 1)
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 10)
                .frame(minHeight: MokunControlSize.compactIcon)
            }
            .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
            .accessibilityElement(children: .contain)
        }
    }
}
