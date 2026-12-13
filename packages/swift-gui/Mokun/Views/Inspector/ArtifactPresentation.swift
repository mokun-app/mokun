import AppKit
import MokunGUIKit
import CryptoKit
import SwiftUI
import WebKit

// MARK: - Page view

/// What a native page view needs besides the file: the runtime it loads from
/// and the chat whose folders the page may come from.
struct ArtifactPageContext {
    let sessionId: String
    /// The serving runtime instance: a restart reloads.
    var runtimeInstance: String?
    let endpoint: @MainActor () -> DesignPreviewEndpoint?

    /// A chat's context (default: the displayed chat); nil without a chat or a connected runtime.
    @MainActor
    init?(api: MokunAPIService, sessionId: String? = nil) {
        let sessionId = sessionId ?? api.displayedSessionId
        guard let sessionId, !sessionId.isEmpty, !api.baseURL.isEmpty else { return nil }
        self.sessionId = sessionId
        runtimeInstance = api.scope?.runtimeInstanceId
        endpoint = { [api] in api.pageViewEndpoint }
    }
}

/// An HTML page in a native web view, loaded only through the runtime's route
/// (`mokun-design:` → `/api/artifacts/<sid>/@fs/<path>?view=design`): the
/// runtime serves its CSP, MIME types and the page agent, relative assets
/// resolve inside the page's folder, and a reload after a write keeps the
/// reader's place. The chat Canvas, the inspector preview, pop-out windows and
/// Present share it with the Design tab's preview (`DesignPreviewHost` +
/// `DesignPreviewWebView`); whiteboards keep their editor host.
struct ArtifactPageView: View {
    let path: String
    let context: ArtifactPageContext
    /// The page's ref in the chat's folders (`InspectorArtifact.ref`) when it has one: the
    /// route a draft of the page (`draft`) is served on, so a draft and the file are one page.
    /// A page without one (a code session's file) is served, drafted too, on its `@fs/` path.
    var ref: String? = nil
    /// Bumped by a write or a reload: the page loads again where the reader is.
    var revision: Int = 0
    /// A `contracts/design-preview-devices.json` id; `fit` lays the page out at the view's size.
    var device: String = DesignPreviewDevice.fit.id
    var zoom: DesignCanvasZoom = .fit
    /// A deck page's one-based slide to start at (Present from the Canvas's current slide).
    var slide: Int? = nil
    /// The draft of this page the model is writing now (`DesignDraftPreview.shown`); shown in place of the file.
    var draft: DesignDraftStep? = nil
    /// The host of a surface that reads or drives the page itself (deck, film, zoom); nil = the view's own.
    var sharedHost: DesignPreviewHost? = nil
    /// The page scrolls when a fixed zoom or device draws it larger than the view (the Canvas).
    var scrollsOverflow = false
    var onLoadError: ((String?) -> Void)? = nil
    /// An earlier version of the page (`DesignPageVersion.runId`), served at the page's own URL;
    /// a draft never shows over it.
    var version: String? = nil
    /// Select: the next click in the page picks an element (the page agent's
    /// `pickMode`); a pick or Esc ends it.
    var picking: Binding<Bool>? = nil
    /// `reference` asks about the element in chat; `edit` also reports what a pin needs and refuses
    /// an element no selector reaches (`onPickRefused`).
    var pickMode: DesignPreviewMode = .reference
    var onPicked: ((DesignPreviewPick) -> Void)? = nil
    /// A Shift-/Cmd-/Ctrl-click added an element to the selection or took one out; picking stays on.
    var onCollected: ((DesignPreviewPick) -> Void)? = nil
    /// The collected selection shrank to nothing; picking stays on.
    var onCollectionEmptied: (() -> Void)? = nil
    var onPickRefused: ((DesignPreviewPickRefusal) -> Void)? = nil
    /// A layer on the page's frame (the selection bar); only where the page scrolls inside its own frame.
    var frameLayer: ((DesignPreviewDisplay) -> AnyView)? = nil

    @State private var ownHost = DesignPreviewHost()

    private var host: DesignPreviewHost { sharedHost ?? ownHost }

    private var target: DesignPreviewTarget {
        if let draft, version == nil {
            // The file's write time is no part of a draft's identity: each revision is its own load.
            return DesignPreviewTarget(
                sessionId: context.sessionId, ref: ref ?? DesignPreviewRoute.fileRef(path: path), version: nil, modifiedAt: 0,
                runtimeInstance: context.runtimeInstance, draftRevision: draft.revision
            )
        }
        return DesignPreviewTarget(
            sessionId: context.sessionId,
            ref: ref ?? DesignPreviewRoute.fileRef(path: path),
            version: version,
            modifiedAt: Double(revision),
            runtimeInstance: context.runtimeInstance,
            slide: slide
        )
    }

    var body: some View {
        let host = self.host
        Group {
            if scrollsOverflow {
                DesignPreviewFrame(host: host, endpoint: context.endpoint) { display in
                    frameLayer?(display) ?? AnyView(EmptyView())
                }
            } else {
                let frame = host.display.frameSize
                Color.clear
                    .overlay(alignment: .top) {
                        DesignPreviewWebView(host: host, endpoint: context.endpoint)
                            .frame(width: max(frame.width, 1), height: max(frame.height, 1))
                    }
                    .clipped()
            }
        }
        .onGeometryChange(for: CGSize.self) { $0.size } action: { host.slotSize = $0 }
        .designPreviewDialogs(host)
        .onChange(of: device, initial: true) { _, next in host.setDevice(next) }
        .onChange(of: zoom, initial: true) { _, next in host.setZoom(next) }
        .onChange(of: target, initial: true) { _, next in host.show(next) }
        .onChange(of: host.loadError) { _, error in onLoadError?(error) }
        .onChange(of: picking?.wrappedValue ?? false, initial: true) { _, on in
            host.onPicked = { pick in
                picking?.wrappedValue = false
                onPicked?(pick)
            }
            host.onCollected = { onCollected?($0) }
            host.onCollectionEmptied = { onCollectionEmptied?() }
            host.onPickRefused = { onPickRefused?($0) }
            host.onEscape = { picking?.wrappedValue = false }
            if on != (host.mode != .none) { host.setMode(on ? pickMode : .none) }
        }
        .onChange(of: pickMode) { _, next in
            if picking?.wrappedValue == true { host.setMode(next) }
        }
        // A host the surface keeps must not describe a page its next web view has not loaded.
        .onDisappear { if sharedHost != nil { host.reset() } }
    }
}

/// Reload for a page view hosted outside SwiftUI state (pop-out windows).
@MainActor
@Observable
final class ArtifactPageReload {
    private(set) var revision = 0
    func bump() { revision += 1 }
}

private struct ReloadableArtifactPage: View {
    let path: String
    let context: ArtifactPageContext
    let reload: ArtifactPageReload

    var body: some View {
        ArtifactPageView(path: path, context: context, revision: reload.revision)
    }
}

extension ArtifactWindowManager {
    /// A page view as a window's content; `reload` loads it again in place.
    static func pageContent(path: String, context: ArtifactPageContext, reload: ArtifactPageReload) -> NSView {
        NSHostingView(rootView: ReloadableArtifactPage(path: path, context: context, reload: reload))
    }
}

// MARK: - Open in the browser

/// Where the self-contained copy of a page waits for the browser: one folder
/// per page path under the user's caches, so opening a page again overwrites
/// its copy and the copies of two pages with one name never meet.
enum ArtifactBrowserCopy {
    static func fileURL(forPagePath path: String, in directory: URL? = nil) -> URL {
        let base = directory ?? FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("OpenInBrowser", isDirectory: true)
        let digest = SHA256.hash(data: Data(URL(fileURLWithPath: path).standardizedFileURL.path.utf8))
        let folder = digest.prefix(8).map { String(format: "%02x", $0) }.joined()
        let stem = URL(fileURLWithPath: path).deletingPathExtension().lastPathComponent.nilIfEmpty ?? "page"
        return base.appendingPathComponent(folder, isDirectory: true).appendingPathComponent("\(stem).html")
    }

    /// The network policy of a served page, carried inside the copy: a `file://`
    /// document has no response headers, so without it the page would reach the
    /// network from the user's browser. Self-contained exports need no origin.
    static let policy = [
        "default-src 'none'", "script-src 'unsafe-inline' 'unsafe-eval' data: blob:",
        "style-src 'unsafe-inline' data:", "font-src data:", "img-src data: blob:", "media-src data: blob:",
        "connect-src 'none'", "frame-src 'none'", "object-src 'none'", "form-action 'none'", "base-uri 'none'"
    ].joined(separator: "; ")

    /// `html` with the policy as the first element of its head (before any script runs).
    static func guarded(_ html: Data) -> Data {
        let meta = "<meta http-equiv=\"Content-Security-Policy\" content=\"\(policy)\">"
        // Latin-1 maps every byte to one scalar, so the page's own charset survives the round trip.
        let text = String(data: html, encoding: .isoLatin1) ?? ""
        for tag in ["<head[^>]*>", "<html[^>]*>"] {
            if let range = text.range(of: tag, options: [.regularExpression, .caseInsensitive]) {
                let out = text.replacingCharacters(in: range.upperBound..<range.upperBound, with: meta)
                return out.data(using: .isoLatin1) ?? html
            }
        }
        return Data(meta.utf8) + html
    }

    /// Writes the runtime's single-file export of the page and returns where it is.
    static func write(_ html: Data, forPagePath path: String, in directory: URL? = nil) throws -> URL {
        let url = fileURL(forPagePath: path, in: directory)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try guarded(html).write(to: url, options: .atomic)
        return url
    }
}

extension ArtifactWindowManager {
    /// "Open" for a file of the artifacts list; see the page overload.
    static func openInBrowser(artifact: InspectorArtifact, api: MokunAPIService) {
        openInBrowser(pagePath: artifact.path, ref: artifact.kind == .html ? artifact.ref : nil, api: api) {
            NSWorkspace.shared.open(browserTarget(for: artifact))
        }
    }

    /// An HTML file opens as a policy-carrying copy of itself; any other kind as the file.
    static func browserTarget(for artifact: InspectorArtifact) -> URL {
        guard artifact.kind == .html, let html = try? Data(contentsOf: artifact.url),
              let copy = try? ArtifactBrowserCopy.write(html, forPagePath: artifact.path) else { return artifact.url }
        return copy
    }

    /// Opens the HTML page at `pagePath` in the browser. A page of the chat's
    /// folders (`ref` set) opens as the runtime's single-file export
    /// (`?export=html`, the same inliner as the Share menu): linked masks and
    /// fonts do not load over `file://`. Without a `ref`, a chat, or after any
    /// failure, `fallback` opens the file itself.
    static func openInBrowser(
        pagePath: String, ref: String?, api: MokunAPIService, fallback: @escaping @MainActor () -> Void
    ) {
        guard let ref, let sessionId = api.displayedSessionId else {
            fallback()
            return
        }
        Task { @MainActor in
            do {
                let file = try await api.exportDesignArtifact(
                    sessionId: sessionId, ref: ref, format: .html, duration: nil, device: nil
                )
                NSWorkspace.shared.open(try ArtifactBrowserCopy.write(file.data, forPagePath: pagePath))
            } catch {
                fallback()
            }
        }
    }
}

// MARK: - Present mode

extension ArtifactWindowManager {
    /// Present mode for an HTML page or deck: the page alone, full screen, with
    /// the keyboard on the page (decks page with the arrow keys themselves).
    /// Esc, or leaving full screen, ends the presentation.
    /// A deck starts at `slide` (one-based) when given — the slide the Canvas shows.
    static func presentFullScreen(url: URL, title: String, context: ArtifactPageContext, slide: Int? = nil) {
        presentFullScreen(urls: [url], start: 0, title: title, context: context, slide: slide)
    }

    /// Present several pages of one folder (a design's variants): ← and →
    /// step between them; with one page the arrow keys stay the page's own.
    static func presentFullScreen(urls: [URL], start: Int, title: String, context: ArtifactPageContext, slide: Int? = nil) {
        guard !urls.isEmpty else { return }
        let index = min(max(start, 0), urls.count - 1)
        let window = PresentationWindow(
            contentRect: NSRect(origin: .zero, size: NSSize(width: 1280, height: 800)),
            styleMask: [.titled, .closable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.context = context
        window.playlist = PresentationPlaylist(urls: urls, index: index)
        window.title = title
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.show(urls[index], slide: slide)
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        AuxiliaryWindowRetention.shared.retain(window)
        window.toggleFullScreen(nil)
    }
}

/// The pages a presentation steps through and where it is (pure, testable).
struct PresentationPlaylist: Equatable {
    let urls: [URL]
    private(set) var index: Int

    init(urls: [URL], index: Int) {
        self.urls = urls
        self.index = urls.isEmpty ? 0 : min(max(index, 0), urls.count - 1)
    }

    /// The arrow keys step only when there is more than one page.
    var stepsWithArrows: Bool { urls.count > 1 }

    /// Moves by `delta` (wrapping) and returns the page to show.
    mutating func step(_ delta: Int) -> URL? {
        guard stepsWithArrows else { return nil }
        index = ((index + delta) % urls.count + urls.count) % urls.count
        return urls[index]
    }
}

/// The presentation window closes with Esc and when it leaves full screen —
/// a presentation has no windowed state to return to.
private final class PresentationWindow: NSWindow, NSWindowDelegate {
    var playlist = PresentationPlaylist(urls: [], index: 0)
    var context: ArtifactPageContext?

    private static let leftArrow: UInt16 = 123
    private static let rightArrow: UInt16 = 124

    override init(
        contentRect: NSRect,
        styleMask style: NSWindow.StyleMask,
        backing backingStoreType: NSWindow.BackingStoreType,
        defer flag: Bool
    ) {
        super.init(contentRect: contentRect, styleMask: style, backing: backingStoreType, defer: flag)
        delegate = self
    }

    /// Shows `url` as the window's page, with the keyboard on it.
    func show(_ url: URL, slide: Int? = nil) {
        guard let context else { return }
        contentView = NSHostingView(rootView: ArtifactPageView(path: url.path, context: context, slide: slide))
        DispatchQueue.main.async { [weak self] in
            guard let self, let page = Self.webView(in: self.contentView) else { return }
            self.makeFirstResponder(page)
        }
    }

    private static func webView(in view: NSView?) -> WKWebView? {
        guard let view else { return nil }
        if let web = view as? WKWebView { return web }
        return view.subviews.lazy.compactMap { webView(in: $0) }.first
    }

    /// Variants step before the page sees the key (a page would scroll).
    override func sendEvent(_ event: NSEvent) {
        if event.type == .keyDown, playlist.stepsWithArrows,
           event.modifierFlags.intersection(.deviceIndependentFlagsMask).subtracting([.function, .numericPad]).isEmpty,
           event.keyCode == Self.leftArrow || event.keyCode == Self.rightArrow,
           let next = playlist.step(event.keyCode == Self.rightArrow ? 1 : -1) {
            show(next)
            return
        }
        super.sendEvent(event)
    }

    func windowDidExitFullScreen(_ notification: Notification) {
        close()
    }

    override func cancelOperation(_ sender: Any?) {
        if styleMask.contains(.fullScreen) {
            toggleFullScreen(nil)
        } else {
            close()
        }
    }
}
