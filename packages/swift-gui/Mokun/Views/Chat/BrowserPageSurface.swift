import AppKit
import SwiftUI

/// What a pointer press in the page area does.
enum BrowserPageInputMode: Equatable, Sendable {
    /// Down / drag / up reach the page.
    case page
    /// A click picks the element under the pointer.
    case element
    /// A dragged rectangle marks an area of the page.
    case area
}

/// Input layer over the browser frame: a focusable AppKit view that maps
/// pointer, wheel, hover, keys and input-method text in the page area to
/// viewport CSS px and hands them to `onInput`. Drawing stays in SwiftUI underneath.
struct BrowserPageSurface: NSViewRepresentable {
    /// Size of the frame being drawn (CSS px = the remote viewport).
    let frameSize: CGSize
    var mode: BrowserPageInputMode = .page
    var title = ""
    /// Escape for the pane itself (cancel a prompt or the picker); false = the page gets it.
    var onEscape: () -> Bool = { false }
    var onShortcut: (BrowserPaneShortcut) -> Void = { _ in }
    /// A marked area, in viewport CSS px.
    var onArea: (CGRect) -> Void = { _ in }
    let onInput: (BrowserPaneUserInput) -> Void

    func makeNSView(context: Context) -> BrowserPageInputView {
        let view = BrowserPageInputView()
        updateNSView(view, context: context)
        return view
    }

    func updateNSView(_ view: BrowserPageInputView, context: Context) {
        view.frameSize = frameSize
        view.mode = mode
        view.pageTitle = title
        view.onEscape = onEscape
        view.onShortcut = onShortcut
        view.onArea = onArea
        view.onInput = onInput
    }
}

/// The page's latest frame. The only view that reads `frameImage`: a new
/// frame redraws this image, not the pane around it.
struct BrowserFrameImage: View {
    let title: String
    @Environment(BrowserPaneStore.self) private var store

    var body: some View {
        if let image = store.frameImage {
            Image(decorative: image, scale: 1)
                .resizable()
                .interpolation(.high)
                .aspectRatio(contentMode: .fit)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                .accessibilityLabel(title)
        }
    }
}
