// Chat/ToolImagePreview.swift
// The body of an opened tool row, drawn from the runtime's typed `StepDetail`: labelled facts,
// a monospace output block, the failure text and a row of pictures that open in the shell lightbox.

import SwiftUI

/// Where a picture of a tool row lives on disk.
enum ToolImagePreviewTarget {
    /// Absolute file URL for a tool path; relative paths start in the session's
    /// workspace root like every other tool. `nil` when there is nothing to anchor to.
    static func fileURL(forPath path: String, workspaceRoot: String) -> URL? {
        let trimmed = path.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        if trimmed.hasPrefix("file://") {
            return URL(string: trimmed).flatMap { $0.isFileURL ? $0 : nil }
        }
        if trimmed.hasPrefix("~") {
            return URL(fileURLWithPath: (trimmed as NSString).expandingTildeInPath)
        }
        if trimmed.hasPrefix("/") { return URL(fileURLWithPath: trimmed) }
        guard !workspaceRoot.isEmpty else { return nil }
        let root = URL(fileURLWithPath: workspaceRoot, isDirectory: true).standardizedFileURL
        let resolved = root.appendingPathComponent(trimmed).standardizedFileURL
        // A relative path stays in the workspace; `..` hops that leave it are not an anchor.
        guard resolved.path.hasPrefix(root.path.hasSuffix("/") ? root.path : root.path + "/") else { return nil }
        return resolved
    }
}

/// Plain-text helpers of the detail body.
enum StepDetailText {
    private static let linkDetector = try? NSDataDetector(
        types: NSTextCheckingResult.CheckingType.link.rawValue
    )

    /// A value with its http(s) links made clickable.
    static func linked(_ value: String) -> AttributedString {
        var text = AttributedString(value)
        guard let detector = linkDetector else { return text }
        let range = NSRange(value.startIndex..., in: value)
        for match in detector.matches(in: value, range: range) {
            guard let url = match.url, url.scheme == "http" || url.scheme == "https",
                  let span = Range<AttributedString.Index>(match.range, in: text) else { continue }
            text[span].link = url
            text[span].foregroundColor = MokunTheme.accent
            text[span].underlineStyle = .single
        }
        return text
    }

    /// Output past this many lines or characters scrolls inside its own block.
    static func scrolls(_ text: String) -> Bool {
        var characters = 0
        var newlines = 0
        for character in text {
            characters += 1
            if characters > 1_600 { return true }
            if character == "\n" {
                newlines += 1
                if newlines >= 14 { return true }
            }
        }
        return false
    }
}

struct TurnStepDetailBody: View {
    let detail: StepDetail
    /// Whole texts from `fetchMessageDetails`; they replace the previews.
    var fullOutput: String? = nil
    var fullFailure: String? = nil
    var isLoadingFull = false
    var onShowAll: () -> Void = {}
    @Environment(\.chatFontSize) private var fontSize
    @State private var showsRaw = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let failure = fullFailure ?? detail.failure, !failure.isEmpty {
                Text(failure)
                    .font(MokunType.chatUi(fontSize))
                    .foregroundStyle(MokunTheme.danger)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            if let facts = detail.facts, !facts.isEmpty {
                StepFactsList(facts: facts)
            }
            if let checks = detail.checks, !checks.isEmpty {
                StepChecksList(checks: checks)
            }
            if let list = detail.list {
                StepRecordList(list: list)
            }
            if let output = detail.output {
                if let rawLabel = detail.rawControlLabel {
                    // The readable blocks are the body; the verbatim output stays one click away.
                    Button {
                        showsRaw.toggle()
                    } label: {
                        Text(rawLabel)
                            .underline()
                            .font(MokunType.chatCaption(fontSize))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                    .buttonStyle(.plain)
                    if showsRaw {
                        StepOutputBlock(output: output, fullText: fullOutput, isLoading: isLoadingFull, onShowAll: onShowAll)
                    }
                } else {
                    StepOutputBlock(output: output, fullText: fullOutput, isLoading: isLoadingFull, onShowAll: onShowAll)
                }
            }
            if let images = detail.images, !images.isEmpty {
                ToolImageRow(paths: images)
            }
        }
    }
}

extension StepDetailRecord {
    /// The title as a link to its page, then the site in muted text; the plain title without a web address.
    var titleText: AttributedString {
        var text = AttributedString(title)
        guard let url, let target = URL(string: url), target.scheme == "http" || target.scheme == "https" else {
            return text
        }
        text.link = target
        text.foregroundColor = MokunTheme.accent
        if let site, !site.isEmpty {
            var suffix = AttributedString(" · \(site)")
            suffix.foregroundColor = MokunTheme.inkMuted
            text.append(suffix)
        }
        return text
    }
}

/// The records of a listed result: a name per row, a few quiet values beside it.
private struct StepRecordList: View {
    let list: StepDetailList
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(list.records.enumerated()), id: \.offset) { _, record in
                VStack(alignment: .leading, spacing: 1) {
                    Text(record.titleText)
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .accessibilityLabel(record.title)
                    if let fields = record.fields, !fields.isEmpty {
                        Text(fields.map { "\($0.label): \($0.value)" }.joined(separator: " · "))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                }
                .font(MokunType.chatCaption(fontSize))
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            if let more = list.moreLabel {
                Text(more)
                    .font(MokunType.chatCaption(fontSize))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
    }
}

/// Quiet label / value pairs; values select, links open.
private struct StepFactsList: View {
    let facts: [StepDetailFact]
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        Grid(alignment: .topLeading, horizontalSpacing: 12, verticalSpacing: 3) {
            ForEach(Array(facts.enumerated()), id: \.offset) { _, fact in
                GridRow {
                    Text(fact.label)
                        .foregroundStyle(MokunTheme.inkMuted)
                    Text(StepDetailText.linked(fact.value))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .font(MokunType.chatCaption(fontSize))
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// One line per check: a pass / fail glyph, the label (monospaced when it is code), a failed check's reason below.
private struct StepChecksList: View {
    let checks: [StepDetailCheck]
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(checks.enumerated()), id: \.offset) { _, check in
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Image(systemName: check.passed ? "checkmark.circle.fill" : "xmark.circle.fill")
                        .font(MokunType.chatCaption(fontSize))
                        .foregroundStyle(check.passed ? MokunTheme.success : MokunTheme.danger)
                        .accessibilityLabel(check.passed ? String(localized: "Passed") : String(localized: "Failed"))
                    VStack(alignment: .leading, spacing: 1) {
                        label(check)
                        if let note = check.note, !note.isEmpty {
                            Text(note)
                                .font(MokunType.chatCaption(fontSize))
                                .foregroundStyle(MokunTheme.inkMuted)
                                .lineLimit(2)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    @ViewBuilder
    private func label(_ check: StepDetailCheck) -> some View {
        let text = Text(check.label).foregroundStyle(MokunTheme.inkSecondary)
        if check.code == true {
            text
                .font(MokunType.chatMono(fontSize, offset: -1, min: 11, max: fontSize))
                .lineLimit(1)
                .truncationMode(.middle)
                .help(check.label)
        } else {
            text
                .font(MokunType.chatCaption(fontSize))
                .lineLimit(2)
                .truncationMode(.tail)
                .help(check.label)
        }
    }
}

/// Verbatim output under its `$ command`, height-capped with its own scrolling.
private struct StepOutputBlock: View {
    let output: StepDetailOutput
    let fullText: String?
    let isLoading: Bool
    let onShowAll: () -> Void
    @Environment(\.chatFontSize) private var fontSize

    private static let maxHeight: CGFloat = 240

    var body: some View {
        let text = fullText ?? output.preview
        VStack(alignment: .leading, spacing: 4) {
            block(text)
            footer
        }
    }

    @ViewBuilder
    private func block(_ text: String) -> some View {
        let content = VStack(alignment: .leading, spacing: 4) {
            if let command = output.command, !command.isEmpty {
                Text(formattedShellCommand(command))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            if !text.isEmpty {
                Text(text).foregroundStyle(MokunTheme.inkMuted)
            }
        }
        .font(MokunType.chatMono(fontSize, offset: -1, min: 11, max: fontSize))
        .textSelection(.enabled)
        .frame(maxWidth: .infinity, alignment: .leading)

        Group {
            if StepDetailText.scrolls(text) {
                ScrollView(.vertical) { content }.frame(height: Self.maxHeight)
            } else {
                content
            }
        }
        .padding(8)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                .fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
        )
    }

    @ViewBuilder
    private var footer: some View {
        let showsExit = (output.exitCode ?? 0) != 0
        let showsAll = output.truncated && fullText == nil
        if showsExit || showsAll {
            HStack(spacing: 10) {
                if let code = output.exitCode, code != 0 {
                    Text("Exit code \(code)")
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                if showsAll {
                    if isLoading {
                        MokunSpinner()
                    } else {
                        Button("Show all", action: onShowAll)
                            .buttonStyle(.plain)
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .underline()
                    }
                }
            }
            .font(MokunType.chatCaption(fontSize))
        }
    }
}

/// The pictures a step read, made or captured. One shows large; several sit side by side.
struct ToolImageRow: View {
    let paths: [String]

    var body: some View {
        if paths.count == 1 {
            ToolImagePreview(path: paths[0])
        } else {
            MokunHorizontalStrip {
                HStack(alignment: .top, spacing: 8) {
                    ForEach(Array(paths.enumerated()), id: \.offset) { _, path in
                        ToolImagePreview(path: path, compact: true)
                    }
                }
            }
        }
    }
}

struct ToolImagePreview: View {
    let path: String
    /// Side-by-side thumbnails in a multi-picture row.
    var compact = false
    @Environment(MokunAppState.self) private var appState
    @Environment(\.chatSessionFacts) private var session
    @Environment(\.chatFontSize) private var fontSize
    @State private var phase: Phase = .loading

    private enum Phase {
        case loading
        case loaded(NSImage)
        case missing
    }

    private static let maxHeight: CGFloat = 220
    private static let maxWidth: CGFloat = 420
    private static let compactBounds = CGSize(width: 160, height: 120)
    /// Pixels decoded for the thumbnail: twice the largest display side (Retina).
    private static let thumbnailPixels = 880

    private var fileURL: URL? {
        ToolImagePreviewTarget.fileURL(forPath: path, workspaceRoot: session.workspaceRoot)
    }

    var body: some View {
        Group {
            switch phase {
            case .loaded(let image):
                thumbnail(image)
            case .loading:
                RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                    .fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
                    .frame(width: 180, height: 120)
            case .missing:
                Label("Image no longer available", systemImage: "photo")
                    .font(MokunType.chatCaption(fontSize))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .frame(maxWidth: compact ? 160 : .infinity, alignment: .leading)
            }
        }
        .task(id: fileURL) { await load() }
    }

    private func thumbnail(_ image: NSImage) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        let size = Self.fittedSize(image.size, in: compact ? Self.compactBounds : nil)
        return Button {
            if let fileURL { appState.presentImage(path: fileURL.path) }
        } label: {
            Image(nsImage: image)
                .resizable()
                .frame(width: size.width, height: size.height)
                .clipShape(shape)
                .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1))
                .contentShape(shape)
        }
        .buttonStyle(.plain)
        .pointerStyle(.link)
        .accessibilityLabel(fileURL?.lastPathComponent ?? path)
        .frame(maxWidth: compact ? nil : .infinity, alignment: .leading)
    }

    /// The image's own aspect inside the thumbnail bounds, so the corners and hairline hug the picture.
    static func fittedSize(_ size: CGSize, in bounds: CGSize? = nil) -> CGSize {
        let limit = bounds ?? CGSize(width: maxWidth, height: maxHeight)
        guard size.width > 0, size.height > 0 else { return limit }
        let scale = min(limit.width / size.width, limit.height / size.height, 1)
        return CGSize(width: size.width * scale, height: size.height * scale)
    }

    private func load() async {
        guard let url = fileURL else { return phase = .missing }
        if let cached = LocalImageCache.cachedThumbnail(for: url, maxPixel: Self.thumbnailPixels) {
            return phase = .loaded(cached)
        }
        phase = .loading
        let pixels = Self.thumbnailPixels
        let image = await Task.detached(priority: .userInitiated) {
            LocalImageCache.thumbnail(for: url, maxPixel: pixels)
        }.value
        guard !Task.isCancelled else { return }
        phase = image.map(Phase.loaded) ?? .missing
    }
}
