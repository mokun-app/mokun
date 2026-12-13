import AppKit
import SwiftUI

/// The windows of a deck presentation: the audience's slide full screen and
/// the presenter's notes on the other screen. Keys go through the session
/// before any web view hears them, so the stage never moves twice. Esc, or
/// leaving full screen, ends it.
@MainActor
enum DeckPresenterWindows {
    /// Present `page`: the presenter view for a deck, the page alone full screen otherwise.
    static func present(_ page: DesignPreviewPage, store: DesignTabStore, context: ArtifactPageContext) async {
        switch await store.presentation(of: page) {
        case .deck(let slides):
            let session = DeckPresenterSession(
                sessionId: page.sessionId, ref: page.ref, title: page.label, slides: slides, modifiedAt: page.modifiedAt,
                runtimeInstance: context.runtimeInstance, endpoint: context.endpoint
            )
            store.presenter?.end()
            store.presenter = session
            present(session)
        case .page:
            ArtifactWindowManager.presentFullScreen(url: URL(fileURLWithPath: page.absolutePath), title: page.label, context: context)
        }
    }

    /// Opens the audience window (and the presenter window when there is a second screen).
    static func present(_ session: DeckPresenterSession) {
        let screens = NSScreen.screens
        let here = NSApp.keyWindow?.screen ?? NSScreen.main
        let plan = DeckPresenterLayout.plan(
            screens: screens.map(\.frame), current: screens.firstIndex { $0 == here } ?? 0
        )
        var windows: [DeckPresentationWindow] = []

        let audience = DeckPresentationWindow(session: session, endsOnLeavingFullScreen: true, fullScreenOnOpen: true)
        audience.contentView = NSHostingView(rootView: DeckAudienceView(session: session))
        audience.title = session.title
        audience.titlebarAppearsTransparent = true
        audience.titleVisibility = .hidden
        place(audience, on: screens.indices.contains(plan.audience) ? screens[plan.audience] : nil, size: NSSize(width: 1280, height: 800))
        windows.append(audience)

        if let presenterScreen = plan.presenter, screens.indices.contains(presenterScreen) {
            let presenter = DeckPresentationWindow(session: session, endsOnLeavingFullScreen: false, fullScreenOnOpen: false)
            presenter.contentView = NSHostingView(rootView: DeckPresenterView(session: session))
            presenter.title = String(localized: "\(session.title) · Presenter view")
            presenter.minSize = NSSize(width: 720, height: 460)
            place(presenter, on: screens[presenterScreen], size: NSSize(width: 1100, height: 700))
            windows.append(presenter)
        }

        session.hasPresenterWindow = windows.count > 1
        session.onEnd = { [windows] in
            for window in windows { window.closeQuietly() }
        }
        NSApp.activate(ignoringOtherApps: true)
        for window in windows.reversed() {
            window.makeKeyAndOrderFront(nil)
            AuxiliaryWindowRetention.shared.retain(window)
        }
        audience.makeKeyAndOrderFront(nil)
        audience.goFullScreen()
    }

    private static func place(_ window: NSWindow, on screen: NSScreen?, size: NSSize) {
        guard let screen else {
            window.center()
            return
        }
        let frame = screen.visibleFrame
        window.setFrame(
            NSRect(x: frame.midX - size.width / 2, y: frame.midY - size.height / 2, width: size.width, height: size.height),
            display: false
        )
    }
}

/// A presentation window: its keys are the session's, and closing it ends the presentation.
private final class DeckPresentationWindow: NSWindow, NSWindowDelegate {
    private let session: DeckPresenterSession
    private let endsOnLeavingFullScreen: Bool
    private let fullScreenOnOpen: Bool
    private var closingQuietly = false

    init(session: DeckPresenterSession, endsOnLeavingFullScreen: Bool, fullScreenOnOpen: Bool) {
        self.session = session
        self.endsOnLeavingFullScreen = endsOnLeavingFullScreen
        self.fullScreenOnOpen = fullScreenOnOpen
        super.init(
            contentRect: NSRect(x: 0, y: 0, width: 1280, height: 800),
            styleMask: [.titled, .closable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        delegate = self
    }

    func goFullScreen() {
        if fullScreenOnOpen { toggleFullScreen(nil) }
    }

    /// Closes without ending the presentation again (the session already ended).
    func closeQuietly() {
        closingQuietly = true
        close()
    }

    override func sendEvent(_ event: NSEvent) {
        if event.type == .keyDown, !event.isARepeat || Self.repeats(event.keyCode) {
            let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask).subtracting([.function, .numericPad, .capsLock])
            let other = !flags.subtracting(.shift).isEmpty
            if let action = session.action(keyCode: event.keyCode, shift: flags.contains(.shift), hasOtherModifiers: other) {
                session.perform(action)
                return
            }
        }
        super.sendEvent(event)
    }

    /// Holding an arrow keeps paging; the other keys act once.
    private static func repeats(_ keyCode: UInt16) -> Bool { [123, 124, 125, 126, 116, 121].contains(keyCode) }

    func windowDidExitFullScreen(_ notification: Notification) {
        if endsOnLeavingFullScreen { session.end() }
    }

    func windowWillClose(_ notification: Notification) {
        if !closingQuietly { session.end() }
    }

    override func cancelOperation(_ sender: Any?) {
        session.end()
    }
}
