import SwiftUI

extension BrowserPane {
    /// The drawn frame inside the page area and the viewport it shows.
    var agentGeometry: BrowserAgentGeometry {
        BrowserAgentGeometry(
            imageRect: BrowserPaneGeometry.imageRect(container: pageAreaSize, imageSize: store.frameSize),
            viewport: store.frameSize)
    }

    /// The agent's cursor and target frame over the page.
    @ViewBuilder
    var agentCursorLayer: some View {
        if paneState != nil, store.frameSessionId == sessionId {
            BrowserAgentCursorLayer(model: cursor, area: pageAreaSize)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }

    /// The dock while the agent acts or the user drives; it moves to the top where the bottom
    /// would cover the agent's target, and sits above the DevTools drawer.
    @ViewBuilder
    var agentDock: some View {
        if let mode = BrowserAgentDockMode.of(paneState), store.frameSessionId == sessionId {
            let drawer = devtoolsHeight
            let edge = BrowserAgentDockLayout.edge(
                dock: dockSize, area: pageAreaSize, drawerHeight: drawer, avoiding: dockAvoidance)
            BrowserAgentDock(
                mode: mode,
                detail: mode == .acting
                    ? BrowserAgentDockText.detail(
                        step: paneState?.agentIntent?.step,
                        label: BrowserAgentDockText.actionLabel(
                            lastAction: paneState?.lastAction, intent: paneState?.agentIntent))
                    : nil,
                onTake: { store.drive(.take, sessionId: sessionId) },
                onRelease: { store.drive(.release, sessionId: sessionId) },
                onStop: stopAgent
            )
            .onGeometryChange(for: CGSize.self) { $0.size } action: { dockSize = $0 }
            .padding(.top, edge == .top ? BrowserAgentDockLayout.margin : 0)
            .padding(.bottom, edge == .bottom ? BrowserAgentDockLayout.margin + drawer : 0)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: edge == .top ? .top : .bottom)
            .animation(MokunMotion.standard, value: edge)
            .transition(.opacity)
            .onAppear { MokunAnnouncer.announce(BrowserAgentDock.title(mode)) }
            .onChange(of: mode) { _, next in MokunAnnouncer.announce(BrowserAgentDock.title(next)) }
        }
    }

    private var devtoolsHeight: CGFloat {
        store.devtools.isOpen && paneState != nil ? BrowserDevtoolsDrawer.height : 0
    }

    /// Where the cursor currently points, while it shows.
    private var dockAvoidance: CGRect? {
        guard cursor.isVisible, let target = cursor.target else { return nil }
        return BrowserAgentDockLayout.avoidance(target, cursorReach: BrowserAgentCursorSpec.reach)
    }
}

/// Feeds the pane state to the cursor: plays each intent once, pauses it while the user drives,
/// redraws it when the page area changes, and clears it with the chat.
struct BrowserAgentPlaybackDriver: ViewModifier {
    let model: BrowserAgentCursorModel
    let intent: BrowserPaneAgentIntent?
    let paused: Bool
    let geometry: BrowserAgentGeometry
    let sessionId: String?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .onChange(of: intent?.seq, initial: true) { play() }
            .onChange(of: paused, initial: true) { _, now in model.setPaused(now) }
            .onChange(of: geometry) { _, now in
                if model.intent == nil { play() } else { model.remap(geometry: now) }
            }
            .onChange(of: sessionId) { model.reset() }
    }

    private func play() {
        guard let intent else { return }
        model.play(intent, geometry: geometry, reduceMotion: reduceMotion)
    }
}
