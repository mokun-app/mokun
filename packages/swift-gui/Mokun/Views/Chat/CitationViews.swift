// Views/Chat/CitationViews.swift
// "Sources" chips for web citations attached to tool results.

import MokunGUIKit
import SwiftUI

/// What a click on a citation chip or an inline prose link may do. Pure so
/// the scheme decision is testable; the href is model output (it can quote a
/// fetched page), so anything outside this table is refused.
enum ChatLinkOpenPolicy {
    enum Decision: Equatable {
        /// Hand to the default handler (browser / mail).
        case openExternal(URL)
        /// Open a local file. A `#ref=Sheet!A1` anchor (folder citations) travels as
        /// `location` so the opener can show where the fact is; `NSWorkspace`
        /// itself has no cell/slide anchor for documents. A `#L42` / `#L42-L50`
        /// anchor (answer file references) travels as `line`.
        case openFile(URL, location: String? = nil, line: Int? = nil)
        /// A PDF citation with `#page=N` opens in-app on that page (PDFKit).
        case openPDFPage(URL, page: Int)
        /// Anything but an allowlisted document inside the chat's folders is revealed in Finder, never launched.
        case revealFile(URL)
        /// An http(s) link on one of this chat's dev origins opens in the browser pane.
        case openInPane(URL)
        /// `mokun://settings/<pane>` (`contracts/settings-panes.json`) opens that Settings pane.
        case openSettings(pane: String)
        case refuse
    }

    static let externalSchemes = ArtifactLinkRule.externalSchemes

    /// A page URL the browser may hand to the default browser: exactly http or https.
    static func isWebURL(_ url: URL?) -> Bool {
        guard let scheme = url?.scheme?.lowercased() else { return false }
        return scheme == "http" || scheme == "https"
    }

    /// `roots`: the folders a link may open from (nil skips the folder check);
    /// `inspect` reads the file facts (nil assumes a plain file at the path).
    /// `isDevOrigin`: the runtime's answer that an http(s) link is on one of this chat's dev origins.
    static func decide(
        _ url: URL,
        roots: [String]? = nil,
        inspect: ((String) -> FileLinkFacts)? = nil,
        isDevOrigin: Bool = false
    ) -> Decision {
        guard let scheme = url.scheme?.lowercased() else { return .refuse }
        if isDevOrigin, isWebURL(url) { return .openInPane(url) }
        if externalSchemes.contains(scheme) { return .openExternal(url) }
        if scheme == "mokun" { return settingsPane(url).map { .openSettings(pane: $0) } ?? .refuse }
        guard scheme == "file" else { return .refuse }
        let path = url.path(percentEncoded: false)
        guard path.hasPrefix("/"), path.count > 1 else { return .refuse }
        let fileURL = URL(fileURLWithPath: path)
        let facts = inspect?(path) ?? FileLinkFacts(resolvedPath: path, isExecutable: false, isDirectory: false)
        guard FileLinkOpenPolicy.disposition(path: path, facts: facts, roots: roots) != .reveal else {
            return .revealFile(fileURL)
        }
        let fragment = url.fragment(percentEncoded: false) ?? ""
        if fileURL.pathExtension.lowercased() == "pdf", fragment.hasPrefix("page="),
           let page = Int(fragment.dropFirst("page=".count)), page >= 1 {
            return .openPDFPage(fileURL, page: page)
        }
        if fragment.hasPrefix("ref="), !fragment.dropFirst("ref=".count).isEmpty {
            return .openFile(fileURL, location: String(fragment.dropFirst("ref=".count)))
        }
        if let line = lineAnchor(fragment) {
            return .openFile(fileURL, line: line)
        }
        return .openFile(fileURL)
    }

    /// The pane id of a `mokun://settings/<pane>` link; any other `mokun:` link is no settings link.
    static func settingsPane(_ url: URL) -> String? {
        guard url.host(percentEncoded: false)?.lowercased() == "settings" else { return nil }
        let parts = url.path(percentEncoded: false).split(separator: "/")
        guard parts.count == 1, let pane = parts.first, pane.allSatisfy({ $0.isASCII && $0.isLetter }) else {
            return nil
        }
        return String(pane)
    }

    /// First line of a runtime `#L42` / `#L42-L50` anchor.
    static func lineAnchor(_ fragment: String) -> Int? {
        guard fragment.hasPrefix("L") else { return nil }
        let digits = fragment.dropFirst().prefix(while: \.isNumber)
        guard let line = Int(digits), line >= 1 else { return nil }
        return line
    }

    /// In-app opener for local files (editor / Canvas), installed by the app
    /// shell, which owns those stores. Returns false to fall back to the
    /// default handling below. It never launches anything.
    @MainActor static var localFileRouter: ((URL, Int?) -> Bool)?

    /// Opens Settings at a pane id, installed by the app shell (which owns the Settings dialog).
    @MainActor static var settingsRouter: ((String) -> Void)?

    /// Folders a file link may open from (workspace and working folder), set by the app shell.
    @MainActor static var rootsProvider: (() -> [String])?

    /// Reads symlink-resolved path, executable bit and directory-ness from disk.
    static func inspectOnDisk(_ path: String) -> FileLinkFacts {
        let resolved = URL(fileURLWithPath: path).resolvingSymlinksInPath().path
        var isDirectory: ObjCBool = false
        FileManager.default.fileExists(atPath: resolved, isDirectory: &isDirectory)
        return FileLinkFacts(
            resolvedPath: resolved,
            isExecutable: !isDirectory.boolValue && FileManager.default.isExecutableFile(atPath: resolved),
            isDirectory: isDirectory.boolValue
        )
    }

    /// Performs the decision. Returns false when the link was refused.
    @MainActor
    @discardableResult
    static func open(_ url: URL) -> Bool {
        if isWebURL(url), let ask = BrowserPaneChatRouter.isDevOrigin {
            Task { @MainActor in perform(decide(url, isDevOrigin: await ask(url)), roots: []) }
            return true
        }
        let roots = (rootsProvider?() ?? []).map { URL(fileURLWithPath: $0).resolvingSymlinksInPath().path }
        return perform(decide(url, roots: roots, inspect: inspectOnDisk), roots: roots)
    }

    @MainActor
    @discardableResult
    private static func perform(_ decision: Decision, roots: [String]) -> Bool {
        switch decision {
        case .openInPane(let target):
            guard let open = BrowserPaneChatRouter.openInPane else { return NSWorkspace.shared.open(target) }
            open(target)
            return true
        case .openExternal(let target):
            return NSWorkspace.shared.open(target)
        case .openFile(let target, _, let line):
            if localFileRouter?(target, line) == true { return true }
            // Only document types the system shows may leave the app; a source
            // file nobody routed in-app is revealed (its default app may run it).
            let facts = inspectOnDisk(target.path)
            if FileLinkOpenPolicy.disposition(path: target.path, facts: facts, roots: roots) == .openWithSystem {
                return NSWorkspace.shared.open(target)
            }
            NSWorkspace.shared.activateFileViewerSelecting([target])
            return true
        case .openPDFPage(let target, let page):
            ArtifactWindowManager.openPDF(at: target, page: page)
            return true
        case .openSettings(let pane):
            guard let route = settingsRouter else { return false }
            route(pane)
            return true
        case .revealFile(let target):
            // A workspace script revealed for its executable bit still opens as text in the editor.
            if FileLinkOpenPolicy.isInAppText(path: target.path), localFileRouter?(target, nil) == true { return true }
            NSWorkspace.shared.activateFileViewerSelecting([target])
            return true
        case .refuse:
            return false
        }
    }
}

/// Where an in-app local file link goes. Pure so the routing is testable; the
/// app shell applies it with its stores. The runtime only links files inside
/// the workspace and the chat's granted folders.
enum LocalFileLinkRoute: Equatable {
    /// Code mode: a file under the workspace opens in the editor (it shows
    /// images, binaries and previews itself).
    case editor(workspaceRoot: String, relativePath: String, line: Int?)
    /// An HTML page opens in the Canvas: any in chat mode, a design mockup
    /// (`.mokun/mockups/`) of the workspace in code mode.
    case canvas(path: String)
    /// Everything else keeps the default handling.
    case system

    static let canvasExtensions: Set<String> = ["html", "htm"]

    static func decide(
        file: URL,
        line: Int?,
        surfaceMode: MokunSurfaceMode,
        workspaceRoot: String?
    ) -> LocalFileLinkRoute {
        let path = file.standardizedFileURL.path
        switch surfaceMode {
        case .code:
            guard let root = workspaceRoot?.trimmingCharacters(in: .whitespacesAndNewlines), !root.isEmpty,
                  let relative = DiffApplyPlane.relativePathForEditor(filePath: path, workspaceRoot: root),
                  !relative.hasPrefix("/"), !relative.hasPrefix("..")
            else { return .system }
            if CodeCanvasPage.isMockup(path: path) { return .canvas(path: path) }
            return .editor(workspaceRoot: root, relativePath: relative, line: line)
        case .chat:
            return canvasExtensions.contains(file.pathExtension.lowercased()) ? .canvas(path: path) : .system
        }
    }
}

/// A horizontal row of clickable source chips. Each chip shows the source's
/// domain; title + snippet appear in a hover card.
struct CitationChipsView: View {
    let citations: [MessageCitation]
    /// Show the "Sources" caption before the chips (used under assistant answers).
    var showLabel: Bool = false
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        if !citations.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                if showLabel {
                    Text("Sources")
                        .mokunSectionLabel()
                }
                MokunHorizontalStrip {
                    HStack(spacing: 5) {
                        ForEach(Array(citations.enumerated()), id: \.element.id) { index, citation in
                            CitationChip(citation: citation, number: index + 1)
                        }
                    }
                }
            }
        }
    }
}

private struct CitationChip: View {
    let citation: MessageCitation
    let number: Int
    @Environment(\.chatFontSize) private var fontSize
    @State private var isHovering = false

    private var hasCardBody: Bool {
        let title = citation.title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let snippet = citation.snippet?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return !title.isEmpty || !snippet.isEmpty
    }

    var body: some View {
        Button {
            if let url = URL(string: citation.url) {
                ChatLinkOpenPolicy.open(url)
            }
        } label: {
            HStack(spacing: 5) {
                Image(nsImage: CitationInlineChip.chipBadgeImage(number: number, fontSize: fontSize))
                    .accessibilityHidden(true)
                Image(systemName: citation.url.lowercased().hasPrefix("file:") ? "doc.text" : "globe")
                    .font(MokunType.glyph(MokunIconSize.tiny, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted.opacity(MokunOpacity.strong))
                    .accessibilityHidden(true)
                Text(citation.domain)
                    .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption, weight: .medium))
                    .foregroundStyle(isHovering ? MokunTheme.accent : MokunTheme.inkSecondary)
                    .lineLimit(1)
            }
            .padding(.horizontal, 7)
            .padding(.vertical, 3)
            .background(
                Capsule(style: .continuous)
                    .fill(MokunTheme.panelBackground.opacity(isHovering ? 0.4 : 0.22))
                    .overlay(
                        Capsule(style: .continuous)
                            .stroke(
                                isHovering
                                    ? MokunTheme.accentFill.opacity(MokunOpacity.faint)
                                    : MokunTheme.borderSoft.opacity(MokunOpacity.faint),
                                lineWidth: 0.8
                            )
                    )
            )
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .onHover { isHovering = $0 }
        .popover(isPresented: Binding(
            get: { isHovering && hasCardBody },
            set: { if !$0 { isHovering = false } }
        ), arrowEdge: .top) {
            CitationHoverCard(citation: citation, number: number)
        }
        .help(hasCardBody ? citation.domain : citation.url)
        .accessibilityLabel("Open source \(citation.domain)")
    }
}

/// Round accent chip used for inline citation markers inside markdown prose.
enum CitationURLMatcher {
    static func matches(_ lhs: String, _ rhs: String) -> Bool {
        normalize(lhs) == normalize(rhs)
    }

    static func matches(_ lhs: String, _ rhs: URL) -> Bool {
        matches(lhs, rhs.absoluteString)
    }

    static func normalize(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: trimmed), let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else {
            return trimmed.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        }
        var host = (url.host ?? "").lowercased()
        if host.hasPrefix("www.") { host = String(host.dropFirst(4)) }
        var path = url.path
        if path == "/" { path = "" }
        if path.hasSuffix("/") { path = String(path.dropLast()) }
        let query = url.query.map { "?\($0)" } ?? ""
        return "\(scheme)://\(host)\(path)\(query)"
    }
}

enum CitationInlineChip {
    static func number(
        fromLinkLabel label: String,
        url: URL,
        sources: [MessageCitation]
    ) -> Int? {
        let trimmed = label.trimmingCharacters(in: .whitespacesAndNewlines)
        if let parsed = Int(trimmed), parsed >= 1, parsed <= 99 {
            return parsed
        }
        if let parsed = Int(fromSuperscriptDigits(trimmed)), parsed >= 1, parsed <= 99 {
            return parsed
        }
        guard let index = sources.firstIndex(where: { CitationURLMatcher.matches($0.url, url) }) else {
            return nil
        }
        if trimmed.isEmpty || trimmed.allSatisfy({ $0.isNumber || isSuperscriptDigit($0) }) {
            return index + 1
        }
        if CitationURLMatcher.matches(trimmed, url) || CitationURLMatcher.matches(trimmed, sources[index].url) {
            return index + 1
        }
        return nil
    }

    /// SwiftUI `Text` does not paint `NSTextAttachment` chips — style the link run in place instead.
    static func applyChipStyle(
        to attributed: inout AttributedString,
        range: Range<AttributedString.Index>,
        number: Int,
        url: URL,
        fontSize: CGFloat
    ) {
        var chip = AttributedString(chipLabel(number))
        chip.link = url
        chip.foregroundColor = MokunTheme.onAccent
        chip.backgroundColor = MokunTheme.accentFill
        chip.font = MokunType.glyph(chipFontSize(number: number, fontSize: fontSize), weight: .semibold)
        chip.baselineOffset = fontSize * 0.18
        chip.underlineStyle = .none
        attributed.replaceSubrange(range, with: chip)
    }

    /// True circular chip rendered via `NSTextAttachment` (works in `NSTextView`).
    static func attachmentAttributedString(number: Int, url: URL, fontSize: CGFloat) -> NSAttributedString {
        let diameter = chipDiameter(for: number, fontSize: fontSize)
        let image = chipBadgeImage(number: number, diameter: diameter)
        let attachment = NSTextAttachment()
        attachment.image = image
        // Sit slightly above the baseline so the chip reads as a reference marker.
        let yOffset = (fontSize * 0.18) - (diameter * 0.30)
        attachment.bounds = CGRect(x: 0, y: yOffset, width: diameter, height: diameter)

        let result = NSMutableAttributedString(attachment: attachment)
        result.addAttribute(.link, value: url, range: NSRange(location: 0, length: result.length))
        return result
    }

    /// Shared round badge bitmap for inline attachments and source chips.
    static func chipBadgeImage(number: Int, fontSize: CGFloat) -> NSImage {
        chipBadgeImage(number: number, diameter: chipDiameter(for: number, fontSize: fontSize))
    }

    static func chipBadgeImage(number: Int, diameter: CGFloat) -> NSImage {
        let key = "\(number)|\(diameter)" as NSString
        if let hit = chipImageCache.object(forKey: key) { return hit }
        let image = renderChipImage(number: number, diameter: diameter)
        chipImageCache.setObject(image, forKey: key)
        return image
    }

    // The image draws lazily with the appearance it is shown under, so one bitmap per
    // (number, diameter) serves both themes. NSCache is thread-safe.
    private nonisolated(unsafe) static let chipImageCache: NSCache<NSString, NSImage> = {
        let cache = NSCache<NSString, NSImage>()
        cache.countLimit = 64
        return cache
    }()

    private static func chipLabel(_ number: Int) -> String {
        " \(number) "
    }

    private static func chipFontSize(number: Int, fontSize: CGFloat) -> CGFloat {
        let base = max(9, min(11, fontSize * 0.62))
        return number >= 10 ? base - 0.5 : base
    }

    private static func chipDiameter(for number: Int, fontSize: CGFloat) -> CGFloat {
        let base = max(14, min(20, fontSize * 0.92))
        return number >= 10 ? base + 3 : base
    }

    private static func renderChipImage(number: Int, diameter: CGFloat) -> NSImage {
        let size = NSSize(width: diameter, height: diameter)
        return NSImage(size: size, flipped: true) { rect in
            NSColor(MokunTheme.accentFill).setFill()
            NSBezierPath(ovalIn: rect).fill()

            let textFontSize = diameter * (number >= 10 ? 0.46 : 0.54)
            let font = NSFont.monospacedDigitSystemFont(ofSize: textFontSize, weight: .semibold)
            let paragraph = NSMutableParagraphStyle()
            paragraph.alignment = .center

            let attrs: [NSAttributedString.Key: Any] = [
                .font: font,
                .foregroundColor: NSColor(MokunTheme.onAccent),
                .paragraphStyle: paragraph,
            ]

            let lineHeight = ceil(font.ascender - font.descender + font.leading)
            let textRect = NSRect(
                x: 0,
                y: floor((rect.height - lineHeight) / 2),
                width: rect.width,
                height: lineHeight
            )
            ("\(number)" as NSString).draw(in: textRect, withAttributes: attrs)
            return true
        }
    }

    private static func isSuperscriptDigit(_ character: Character) -> Bool {
        "⁰¹²³⁴⁵⁶⁷⁸⁹".contains(character)
    }

    private static func fromSuperscriptDigits(_ text: String) -> String {
        let map: [Character: Character] = [
            "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
            "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
        ]
        return String(text.map { map[$0] ?? $0 })
    }
}

private struct CitationHoverCard: View {
    let citation: MessageCitation
    let number: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Text("\(number)")
                    .font(MokunType.mono(MokunType.badge, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
                Text(citation.domain)
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                Spacer(minLength: 0)
            }
            if let title = citation.title?.trimmingCharacters(in: .whitespacesAndNewlines), !title.isEmpty {
                Text(title)
                    .font(MokunType.chrome(MokunType.label, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let snippet = citation.snippet?.trimmingCharacters(in: .whitespacesAndNewlines), !snippet.isEmpty {
                Text(snippet)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(4)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let date = citation.publishedAt?.trimmingCharacters(in: .whitespacesAndNewlines), !date.isEmpty {
                Text(date)
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted.opacity(MokunOpacity.nearSolid))
            }
            Text(citation.url)
                .font(MokunType.mono(MokunType.badge))
                .foregroundStyle(MokunTheme.inkMuted.opacity(MokunOpacity.strong))
                .lineLimit(2)
        }
        .padding(12)
        .frame(width: 280, alignment: .leading)
        .background(MokunTheme.panelBackground)
    }
}
