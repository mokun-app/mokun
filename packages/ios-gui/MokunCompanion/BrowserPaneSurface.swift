import MokunGUIKit
import SwiftUI

/// The streamed page. One finger: a tap clicks, a long press right-clicks,
/// a drag scrolls the page like a wheel. Points map to viewport CSS px
/// through the frame's drawn rect.
struct BrowserPaneSurface: View {
    @ObservedObject var store: BrowserPaneStore
    @Environment(\.displayScale) private var displayScale
    @State private var touchBegan: Date?
    @State private var lastTranslation: CGSize = .zero
    @State private var panning = false
    /// True while a finger is down; it falls back by itself when the system cancels the touch, which
    /// `onEnded` never reports.
    @GestureState private var touching = false

    var body: some View {
        GeometryReader { proxy in
            let container = proxy.size
            ZStack(alignment: .top) {
                if let image = store.frameImage {
                    Image(decorative: image, scale: 1)
                        .resizable()
                        .aspectRatio(contentMode: .fit)
                        .frame(width: container.width, height: container.height, alignment: .top)
                }
                if let (rect, viewport) = geometry(container: container) {
                    BrowserAgentOverlay(
                        intent: freshIntent, driving: store.state?.userDriving == true,
                        imageRect: rect, viewport: viewport)
                }
            }
            .frame(width: container.width, height: container.height, alignment: .top)
            .contentShape(Rectangle())
            .gesture(touch(container: container))
            .onChange(of: touching) { _, down in
                // After `onEnded` has used the state; a cancelled touch never reaches it.
                if !down { Task { @MainActor in resetTouch() } }
            }
            .onChange(of: container, initial: true) { _, size in
                store.resize(to: size, screenScale: displayScale)
            }
        }
        .clipped()
    }

    private var freshIntent: BrowserPaneState.AgentIntent? {
        guard let state = store.state, let intent = state.agentIntent,
              BrowserAgentGeometry.isFresh(intent, activeTabId: state.activeTabId) else { return nil }
        return intent
    }

    private func touch(container: CGSize) -> some Gesture {
        DragGesture(minimumDistance: 0)
            .updating($touching) { _, state, _ in state = true }
            .onChanged { value in
                if touchBegan == nil {
                    touchBegan = Date()
                    lastTranslation = .zero
                    panning = false
                }
                let travel = hypot(value.translation.width, value.translation.height)
                if BrowserViewportMapping.classify(travel: travel, duration: 0) == .pan { panning = true }
                guard panning, let (rect, viewport) = geometry(container: container),
                      let point = BrowserViewportMapping.viewportPoint(
                        local: value.startLocation, imageRect: rect, viewport: viewport)
                else { return }
                let step = CGSize(
                    width: value.translation.width - lastTranslation.width,
                    height: value.translation.height - lastTranslation.height)
                lastTranslation = value.translation
                let delta = BrowserViewportMapping.wheelDelta(travel: step, imageRect: rect, viewport: viewport)
                store.send(.wheel(x: point.x, y: point.y, deltaX: delta.width, deltaY: delta.height))
            }
            .onEnded { value in
                defer { resetTouch() }
                guard !panning, let began = touchBegan, let (rect, viewport) = geometry(container: container),
                      let point = BrowserViewportMapping.viewportPoint(
                        local: value.startLocation, imageRect: rect, viewport: viewport)
                else { return }
                let travel = hypot(value.translation.width, value.translation.height)
                switch BrowserViewportMapping.classify(travel: travel, duration: Date().timeIntervalSince(began)) {
                case .tap: store.send(.click(x: point.x, y: point.y, button: "left"))
                case .longPress: store.send(.click(x: point.x, y: point.y, button: "right"))
                case .pan: break
                }
            }
    }

    private func resetTouch() {
        touchBegan = nil
        panning = false
        lastTranslation = .zero
    }

    private func geometry(container: CGSize) -> (CGRect, CGSize)? {
        guard store.frameSize != .zero else { return nil }
        let rect = BrowserViewportMapping.imageRect(container: container, imageSize: store.frameSize)
        return rect == .zero ? nil : (rect, store.frameSize)
    }
}
