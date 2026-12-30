import MokunGUIKit
import SwiftUI
import UIKit

/// The body of an opened tool row, drawn from the runtime's typed `StepDetail`: the failure text,
/// a monospace output block, labelled facts and the pictures the step read, made or captured.
struct StepDetailBody: View {
    let detail: StepDetail
    /// Whole texts from `fetchMessageDetails`; they replace the previews.
    var fullOutput: String? = nil
    var fullFailure: String? = nil
    var isLoadingFull = false
    var loadFailed = false
    var onShowAll: () -> Void = {}
    @State private var showsRaw = false

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s8) {
            if let failure = fullFailure ?? detail.failure, !failure.isEmpty {
                Text(failure)
                    .companionFont(MokunType.railTitle)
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
            if let findings = detail.findings, !findings.isEmpty {
                StepFindingsList(findings: findings)
            }
            if let output = detail.output {
                if let rawLabel = detail.rawControlLabel {
                    // The readable blocks are the body; the verbatim output stays one tap away.
                    Button {
                        showsRaw.toggle()
                    } label: {
                        Text(rawLabel)
                            .underline()
                            .companionFont(MokunType.railDetail)
                            .foregroundStyle(MokunTheme.inkMuted)
                            .frame(minHeight: 44, alignment: .leading)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityValue(showsRaw ? String(localized: "Expanded") : String(localized: "Collapsed"))
                    if showsRaw {
                        StepOutputBlock(
                            output: output, fullText: fullOutput, isLoading: isLoadingFull, loadFailed: loadFailed,
                            onShowAll: onShowAll)
                    }
                } else {
                    StepOutputBlock(
                            output: output, fullText: fullOutput, isLoading: isLoadingFull, loadFailed: loadFailed,
                            onShowAll: onShowAll)
                }
            }
            if let images = detail.images, !images.isEmpty {
                StepImageRow(paths: images)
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

/// The records of a listed result: a name per row, its excerpt and a few quiet values under it.
private struct StepRecordList: View {
    let list: StepDetailList

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s6) {
            ForEach(Array(list.records.enumerated()), id: \.offset) { _, record in
                VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                    Text(record.titleText)
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .accessibilityLabel(record.title)
                    if let snippet = record.snippet, !snippet.isEmpty {
                        Text(snippet)
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(3)
                    }
                    if let fields = record.fields, !fields.isEmpty {
                        Text(fields.map { "\($0.label): \($0.value)" }.joined(separator: " · "))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                }
                .companionFont(MokunType.railDetail)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            if let more = list.moreLabel {
                Text(more)
                    .companionFont(MokunType.railDetail)
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
    }
}

/// What a research run found, one line each under a quiet heading.
private struct StepFindingsList: View {
    let findings: [String]

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s4) {
            Text("Key findings")
                .fontWeight(.semibold)
            ForEach(Array(findings.enumerated()), id: \.offset) { _, finding in
                Text(finding)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .companionFont(MokunType.railDetail)
        .foregroundStyle(MokunTheme.inkMuted)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

enum StepDetailText {
    /// A value with its http(s) links made clickable.
    static func linked(_ value: String) -> AttributedString {
        var text = AttributedString(value)
        guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else {
            return text
        }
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
    static func scrolls(_ text: String) -> Bool { facts(text).scrolls }

    /// Lines one `Text` renders: a fetched full output can run to megabytes, which would block layout.
    /// @provenance design
    static let maxRenderedLines = 2_000
    /// Bytes one `Text` renders, for output of few but very long lines.
    /// @provenance design
    static let maxRenderedBytes = 200_000

    /// What one block shows of an output, found in a single pass over its bytes.
    struct Facts: Equatable {
        let shown: String
        let hiddenLines: Int
        let isCut: Bool
        let scrolls: Bool
    }

    static func facts(_ text: String) -> Facts {
        var text = text
        return text.withUTF8 { bytes in
            var newlines = 0
            var cutAt: Int?
            for (offset, byte) in bytes.enumerated() {
                if byte == 0x0A {
                    newlines += 1
                    if newlines == maxRenderedLines, cutAt == nil { cutAt = offset }
                }
                if offset == maxRenderedBytes, cutAt == nil { cutAt = offset }
            }
            let scrolls = bytes.count > 1_600 || newlines >= 14
            guard var end = cutAt else {
                return Facts(shown: String(decoding: bytes, as: UTF8.self), hiddenLines: 0, isCut: false, scrolls: scrolls)
            }
            while end > 0, bytes[end] & 0xC0 == 0x80 { end -= 1 }
            let prefix = UnsafeBufferPointer(rebasing: bytes[..<end])
            let shownLines = prefix.reduce(1) { $0 + ($1 == 0x0A ? 1 : 0) }
            return Facts(
                shown: String(decoding: prefix, as: UTF8.self), hiddenLines: max(0, newlines + 1 - shownLines),
                isCut: true, scrolls: scrolls)
        }
    }
}

/// Quiet label / value pairs; values select, links open.
private struct StepFactsList: View {
    let facts: [StepDetailFact]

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
                .companionFont(MokunType.railDetail)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// One line per check: a pass / fail glyph, the label (monospaced when it is code), a failed check's reason below.
private struct StepChecksList: View {
    let checks: [StepDetailCheck]

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s4) {
            ForEach(Array(checks.enumerated()), id: \.offset) { _, check in
                HStack(alignment: .firstTextBaseline, spacing: CompanionSpace.s6) {
                    Image(systemName: check.passed ? "checkmark.circle.fill" : "xmark.circle.fill")
                        .companionFont(MokunType.railDetail)
                        .foregroundStyle(check.passed ? MokunTheme.success : MokunTheme.danger)
                        .accessibilityLabel(check.passed ? String(localized: "Passed") : String(localized: "Failed"))
                    VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                        label(check)
                        if let note = check.note, !note.isEmpty {
                            Text(note)
                                .companionFont(MokunType.railDetail)
                                .foregroundStyle(MokunTheme.inkMuted)
                                .lineLimit(2)
                        }
                        if let place = check.place, !place.isEmpty {
                            Text(place)
                                .companionFont(MokunType.railMono)
                                .foregroundStyle(MokunTheme.inkMuted)
                                .lineLimit(1)
                                .truncationMode(.middle)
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
                .companionFont(MokunType.railMono)
                .lineLimit(1)
                .truncationMode(.middle)
        } else {
            text
                .companionFont(MokunType.railDetail)
                .lineLimit(2)
                .truncationMode(.tail)
        }
    }
}

/// Verbatim output under its `$ command`, height-capped with its own scrolling.
private struct StepOutputBlock: View {
    let output: StepDetailOutput
    let fullText: String?
    let isLoading: Bool
    var loadFailed = false
    let onShowAll: () -> Void

    private static let maxHeight: CGFloat = 240

    var body: some View {
        let facts = StepDetailText.facts(fullText ?? output.preview)
        VStack(alignment: .leading, spacing: CompanionSpace.s4) {
            block(facts)
            footer
        }
    }

    @ViewBuilder
    private func block(_ facts: StepDetailText.Facts) -> some View {
        let text = facts.shown
        let content = VStack(alignment: .leading, spacing: CompanionSpace.s4) {
            if let command = output.command, !command.isEmpty {
                Text(command.hasPrefix("$") ? command : "$ \(command)")
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            if !text.isEmpty {
                Text(text).foregroundStyle(MokunTheme.inkMuted)
            }
            if facts.isCut {
                Text(facts.hiddenLines > 0
                    ? String(localized: "… \(facts.hiddenLines) more lines not shown")
                    : String(localized: "… the rest of this output is not shown"))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
        }
        .companionFont(MokunType.railMono)
        .textSelection(.enabled)
        .frame(maxWidth: .infinity, alignment: .leading)

        Group {
            if facts.scrolls {
                ScrollView(.vertical) { content }.frame(height: Self.maxHeight)
            } else {
                content
            }
        }
        .padding(CompanionSpace.s8)
        .background(
            RoundedRectangle(cornerRadius: CompanionRadius.row, style: .continuous)
                .fill(MokunTheme.panelMuted.opacity(0.6))
        )
    }

    @ViewBuilder
    private var footer: some View {
        let showsExit = (output.exitCode ?? 0) != 0
        let showsAll = output.truncated && fullText == nil
        if showsExit || showsAll {
            HStack(spacing: CompanionSpace.s10) {
                if let code = output.exitCode, code != 0 {
                    Text("Exit code \(code)")
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                if showsAll {
                    if loadFailed, !isLoading {
                        Text("Couldn't load the full output.")
                            .foregroundStyle(MokunTheme.danger)
                    }
                    if isLoading {
                        ProgressView().controlSize(.small)
                    } else {
                        Button(loadFailed ? String(localized: "Try again") : String(localized: "Show all"), action: onShowAll)
                            .buttonStyle(.plain)
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .underline()
                    }
                }
            }
            .companionFont(MokunType.railDetail)
        }
    }
}

/// Thumbnails of the step's pictures, read from the Mac's workspace over `readWorkspaceFile`.
/// A file outside the chat's folders, or gone, shows a quiet placeholder.
private struct StepImageRow: View {
    let paths: [String]

    var body: some View {
        CompanionHorizontalStrip {
            HStack(alignment: .top, spacing: CompanionSpace.s8) {
                ForEach(Array(paths.enumerated()), id: \.offset) { _, path in
                    StepImageThumbnail(path: path, single: paths.count == 1)
                }
            }
        }
    }
}

private struct StepImageThumbnail: View {
    let path: String
    let single: Bool
    @EnvironmentObject private var api: CompanionAPI
    @State private var phase: Phase = .loading

    private enum Phase {
        case loading
        case loaded(UIImage)
        case missing
    }

    private var bounds: CGSize { single ? CGSize(width: 280, height: 200) : CGSize(width: 140, height: 110) }

    var body: some View {
        Group {
            switch phase {
            case .loading:
                RoundedRectangle(cornerRadius: CompanionRadius.row, style: .continuous)
                    .fill(MokunTheme.panelMuted.opacity(0.6))
                    .frame(width: bounds.width * 0.6, height: bounds.height * 0.6)
            case .loaded(let image):
                let size = Self.fitted(image.size, in: bounds)
                Image(uiImage: image)
                    .resizable()
                    .frame(width: size.width, height: size.height)
                    .clipShape(RoundedRectangle(cornerRadius: CompanionRadius.row, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: CompanionRadius.row, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(0.8), lineWidth: 1)
                    )
                    .accessibilityLabel((path as NSString).lastPathComponent)
            case .missing:
                Label("Image no longer available", systemImage: "photo")
                    .companionFont(MokunType.railDetail)
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
        .task(id: path) {
            phase = .loading
            if let image = await api.workspaceImage(atPath: path) {
                phase = .loaded(image)
            } else {
                phase = .missing
            }
        }
    }

    static func fitted(_ size: CGSize, in bounds: CGSize) -> CGSize {
        guard size.width > 0, size.height > 0 else { return bounds }
        let scale = min(bounds.width / size.width, bounds.height / size.height, 1)
        return CGSize(width: size.width * scale, height: size.height * scale)
    }
}
