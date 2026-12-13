import AVKit
import MokunGUIKit
import PDFKit
import SwiftUI

/// Canvas body for a pinned file other than an HTML page, by `CanvasRenderer`.
/// HTML pages and whiteboards stay in `ChatCanvasPane`, which owns their web
/// view. Every body re-reads its file when `contentRevision` changes (disk
/// watcher + Reload), so an agent's edit shows up without a click.
struct CanvasFileBody: View {
    let artifact: InspectorArtifact
    let renderer: CanvasRenderer
    let contentRevision: Int

    var body: some View {
        switch renderer {
        case .markdown:
            CanvasTextBody(url: artifact.url, revision: contentRevision) { text in
                EditorMarkdownPreview(content: text)
            }
        case .source:
            CanvasTextBody(url: artifact.url, revision: contentRevision) { text in
                CanvasSourceView(text: text, path: artifact.path, revision: contentRevision)
            }
        case .image:
            EditorImagePreview(path: artifact.path, fileSize: Self.fileSize(of: artifact.url))
                .id(contentRevision)
        case .pdf:
            CanvasPDFView(url: artifact.url, revision: contentRevision)
        case .office:
            CanvasOfficeView(artifact: artifact, revision: contentRevision)
        case .table:
            CanvasTableView(artifact: artifact, revision: contentRevision)
        case .audio, .video:
            CanvasMediaView(artifact: artifact, isVideo: renderer == .video)
        case .html:
            EmptyView()
        }
    }

    private static func fileSize(of url: URL) -> Int? {
        (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize
    }
}

/// Reads a text file off the main actor (`ArtifactSourceText`: size cap,
/// binary files say so) and hands it to `content`.
struct CanvasTextBody<Content: View>: View {
    let url: URL
    let revision: Int
    @ViewBuilder let content: (String) -> Content

    @State private var text: String?
    /// Path + revision `text` belongs to — a late read never lands on another file.
    @State private var loadedKey: String?

    private var key: String { "\(url.path)#\(revision)" }

    var body: some View {
        Group {
            if let text {
                content(text)
            } else {
                CanvasLoadingState(text: String(localized: "Loading"))
            }
        }
        .task(id: key) {
            let requested = key
            // Keep the old text on screen while a disk change re-reads the same file.
            if loadedKey?.hasPrefix(url.path + "#") != true { text = nil }
            let fileURL = url
            let loaded = await Task.detached(priority: .userInitiated) {
                ArtifactSourceText.load(from: fileURL)
            }.value
            guard !Task.isCancelled, requested == key else { return }
            text = loaded
            loadedKey = requested
        }
    }
}

/// Code and plain text with the editor's highlighter (languages it knows,
/// files under its size limit); everything else as plain monospaced text.
struct CanvasSourceView: View {
    let text: String
    let path: String
    /// The parent's content revision — what re-highlights, instead of hashing the whole text per body.
    let revision: Int

    @Environment(\.colorScheme) private var colorScheme
    @State private var highlighted: AttributedString?

    var body: some View {
        ScrollView([.horizontal, .vertical], showsIndicators: true) {
            Group {
                if let highlighted {
                    Text(highlighted)
                } else {
                    Text(text)
                        .font(MokunType.mono(MokunType.monoCaption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                }
            }
            .textSelection(.enabled)
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .task(id: "\(path)#\(revision)#\(colorScheme == .dark)") {
            // The previous highlight stays until the new one lands; no plain-text flash per edit.
            guard WorkspaceCodeEditor.withinHighlightLimit(text) else {
                highlighted = nil
                return
            }
            let result = await SyntaxHighlighter.highlightOffMain(
                code: text,
                language: WorkspaceFileTreeBuilder.language(for: path),
                fontSize: MokunType.monoCaption,
                colorScheme: colorScheme
            )
            guard !Task.isCancelled else { return }
            highlighted = result
        }
    }
}

/// A PDF at full size: PDFKit's continuous pages, zoom and text selection.
struct CanvasPDFView: NSViewRepresentable {
    let url: URL
    let revision: Int

    final class Coordinator {
        var loaded: (URL, Int)?
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> PDFView {
        let view = PDFView()
        view.autoScales = true
        view.displayMode = .singlePageContinuous
        view.displaysPageBreaks = true
        view.backgroundColor = .clear
        return view
    }

    func updateNSView(_ nsView: PDFView, context: Context) {
        if let loaded = context.coordinator.loaded, loaded.0 == url, loaded.1 == revision { return }
        context.coordinator.loaded = (url, revision)
        nsView.document = PDFDocument(url: url)
    }
}

/// Word / PowerPoint / Excel: the runtime's paged PDF (the pages the model
/// sees), shown like a PDF with the renderer named underneath.
struct CanvasOfficeView: View {
    let artifact: InspectorArtifact
    let revision: Int

    @Environment(MokunAPIService.self) private var api
    @State private var loader = DocumentPreviewLoader()

    var body: some View {
        Group {
            switch loader.phase {
            case .idle, .loading:
                CanvasLoadingState(text: String(localized: "Rendering pages"))
            case .ready(let preview):
                VStack(spacing: 0) {
                    CanvasPDFView(url: preview.pdfURL, revision: revision)
                    Text(DocumentPreviewLoader.caption(for: preview))
                        .font(MokunType.chrome(MokunType.caption, weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .padding(.vertical, 6)
                        .frame(maxWidth: .infinity)
                }
            case .failed(let message):
                MokunEmptyState(systemImage: artifact.kind.icon, title: "No preview", text: .verbatim(message))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .task(id: "\(artifact.path)#\(revision)") {
            loader.load(path: artifact.url.path, renderer: api)
        }
        .onDisappear { loader.cancelPendingWork() }
    }
}

/// CSV, TSV and spreadsheets as a grid with a pinned header and a sheet
/// switch — the runtime's tables (`readTablePreview`), never parsed here.
struct CanvasTableView: View {
    let artifact: InspectorArtifact
    let revision: Int

    @Environment(MokunAPIService.self) private var api
    @State private var tables: [TablePreview]?
    @State private var failure: String?
    @State private var selectedName: String?

    private var selected: TablePreview? {
        guard let tables else { return nil }
        return tables.first { $0.name == selectedName } ?? tables.first
    }

    var body: some View {
        Group {
            if let tables, let table = selected {
                VStack(spacing: 0) {
                    if tables.count > 1 {
                        MokunHorizontalStrip {
                            MokunSegmentedControl(
                                segments: tables.map { .init(value: $0.name, title: .verbatim($0.name), help: .verbatim($0.name)) },
                                selection: table.name,
                                accessibilityLabel: "Sheet"
                            ) { selectedName = $0 }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                        }
                        Divider()
                    }
                    CanvasTableGrid(table: table)
                    Divider()
                    Text(Self.footer(for: table))
                        .font(MokunType.chrome(MokunType.caption, weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .padding(.vertical, 6)
                        .frame(maxWidth: .infinity)
                }
            } else if let failure {
                MokunEmptyState(systemImage: "tablecells", title: "No table", text: .verbatim(failure))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                CanvasLoadingState(text: String(localized: "Reading table"))
            }
        }
        .task(id: "\(artifact.path)#\(revision)") {
            do {
                let loaded = try await api.readTablePreview(path: artifact.url.path)
                guard !Task.isCancelled else { return }
                tables = loaded
                failure = nil
            } catch APIError.serverError(let message) {
                guard !Task.isCancelled else { return }
                failure = message
            } catch {
                guard !Task.isCancelled else { return }
                failure = error.localizedDescription
            }
        }
    }

    /// "120 rows · 6 columns", or how many of how many rows are shown.
    nonisolated static func footer(for table: TablePreview) -> String {
        guard table.rows.count < table.totalRows else {
            return String(localized: "\(table.totalRows) rows · \(table.columns.count) columns")
        }
        return String(localized: "\(table.totalRows) rows · \(table.columns.count) columns · first \(table.rows.count) shown")
    }
}

/// The grid: row numbers, a header that stays on top while rows scroll, and
/// column widths from the longest text in the first rows.
struct CanvasTableGrid: View {
    let table: TablePreview

    private var widths: [CGFloat] {
        table.columns.indices.map { column in
            let sample = table.rows.prefix(80).map { column < $0.count ? $0[column] : "" }
            let longest = ([table.columns[column]] + sample).map(\.count).max() ?? 0
            return min(320, max(64, CGFloat(longest) * 7.2 + 20))
        }
    }

    var body: some View {
        let widths = widths
        ScrollView([.horizontal, .vertical]) {
            LazyVStack(alignment: .leading, spacing: 0, pinnedViews: [.sectionHeaders]) {
                Section {
                    ForEach(table.rows.indices, id: \.self) { index in
                        row(number: "\(index + 1)", cells: table.rows[index], widths: widths, isHeader: false)
                            .background(index.isMultiple(of: 2) ? Color.clear : MokunTheme.panelMuted.opacity(MokunOpacity.faint))
                    }
                } header: {
                    row(number: "", cells: table.columns, widths: widths, isHeader: true)
                        .background(MokunTheme.panelBackground)
                        .overlay(alignment: .bottom) { Divider() }
                }
            }
            .textSelection(.enabled)
        }
    }

    private func row(number: String, cells: [String], widths: [CGFloat], isHeader: Bool) -> some View {
        HStack(spacing: 0) {
            Text(number)
                .font(MokunType.mono(MokunType.monoCaption))
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(width: 44, alignment: .trailing)
                .padding(.trailing, 8)
            ForEach(widths.indices, id: \.self) { column in
                Text(column < cells.count ? cells[column] : "")
                    .font(MokunType.chrome(MokunType.caption, weight: isHeader ? .semibold : .regular))
                    .foregroundStyle(isHeader ? MokunTheme.ink : MokunTheme.inkSecondary)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .frame(width: widths[column], alignment: .leading)
                    .padding(.horizontal, 6)
            }
        }
        .padding(.vertical, 6)
    }
}


/// "What changed": the agent's latest change to the pinned file in this chat,
/// as the transcript's diff view (runtime `fileChangePreview` — the checkpoint
/// pre-image against the file now; Office / PDF as their text).
struct CanvasChangesView: View {
    let artifact: InspectorArtifact
    let revision: Int

    @Environment(MokunAPIService.self) private var api
    @State private var change: FileChangePreview?
    @State private var failure: String?

    var body: some View {
        Group {
            if let change {
                if change.created {
                    MokunEmptyState(
                        systemImage: "sparkles.rectangle.stack",
                        title: "New in this chat",
                        text: .verbatim(Self.summary(for: change))
                    )
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if let preview = ToolDiffPreviewData.parse(toolName: nil, text: "", structuredDiff: change.diff) {
                    VStack(alignment: .leading, spacing: 0) {
                        Text(Self.summary(for: change))
                            .font(MokunType.chrome(MokunType.caption, weight: .medium))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(2)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                        Divider()
                        ScrollView {
                            ToolDiffPreview(preview: preview, showsChromeHeader: false)
                                .padding(12)
                        }
                    }
                } else {
                    MokunEmptyState(systemImage: "equal.circle", title: "No differences", text: .verbatim(Self.summary(for: change)))
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            } else if let failure {
                MokunEmptyState(systemImage: "clock.arrow.circlepath", title: "No changes to show", text: .verbatim(failure))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                CanvasLoadingState(text: String(localized: "Comparing"))
            }
        }
        .task(id: "\(artifact.path)#\(revision)") {
            do {
                let loaded = try await api.fileChangePreview(path: artifact.url.path)
                guard !Task.isCancelled else { return }
                change = loaded
                failure = nil
            } catch APIError.serverError(let message) {
                guard !Task.isCancelled else { return }
                failure = message
            } catch {
                guard !Task.isCancelled else { return }
                failure = error.localizedDescription
            }
        }
    }

    /// "+12 −3 · Polish the plan · 5 min ago", what was compared, and a cut note.
    nonisolated static func summary(for change: FileChangePreview, now: Date = Date()) -> String {
        var parts: [String] = []
        if !change.created { parts.append("+\(change.additions) −\(change.deletions)") }
        let label = change.label.trimmingCharacters(in: .whitespacesAndNewlines)
        if !label.isEmpty { parts.append(label.count > 80 ? String(label.prefix(79)) + "…" : label) }
        if let changedAt = change.changedAt {
            parts.append(RelativeDateTimeFormatter().localizedString(for: changedAt, relativeTo: now))
        }
        if change.comparedAsDocument { parts.append(String(localized: "compared as text")) }
        if change.truncated { parts.append(String(localized: "diff cut short")) }
        return parts.joined(separator: " · ")
    }
}

/// Audio and video with AVKit's controls, and the recording's transcript
/// underneath when the document cache holds one (runtime `readMediaTranscript`
/// never starts a transcription). A line jumps the player to where it is spoken.
struct CanvasMediaView: View {
    let artifact: InspectorArtifact
    let isVideo: Bool

    @Environment(MokunAPIService.self) private var api
    @State private var player: AVPlayer?
    @State private var transcript: MediaTranscript?
    @State private var failure: String?

    var body: some View {
        VStack(spacing: 0) {
            if let player {
                VideoPlayer(player: player)
                    .frame(minHeight: isVideo ? 240 : 64, maxHeight: isVideo ? .infinity : 64)
                    .layoutPriority(isVideo ? 1 : 0)
            }
            Divider()
            transcriptPane
                .frame(maxHeight: isVideo ? 260 : .infinity)
        }
        .task(id: artifact.path) {
            player = AVPlayer(url: artifact.url)
            do {
                let loaded = try await api.readMediaTranscript(path: artifact.url.path)
                guard !Task.isCancelled else { return }
                transcript = loaded
            } catch APIError.serverError(let message) {
                guard !Task.isCancelled else { return }
                failure = message
            } catch {
                guard !Task.isCancelled else { return }
                failure = error.localizedDescription
            }
        }
        .onDisappear { player?.pause() }
    }

    @ViewBuilder
    private var transcriptPane: some View {
        if let transcript, !transcript.lines.isEmpty {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 2) {
                    ForEach(Array(transcript.lines.enumerated()), id: \.offset) { _, line in
                        Button {
                            player?.seek(to: CMTime(seconds: line.seconds, preferredTimescale: 600))
                            player?.play()
                        } label: {
                            HStack(alignment: .firstTextBaseline, spacing: 10) {
                                Text(Self.timestamp(line.seconds))
                                    .font(MokunType.mono(MokunType.monoCaption))
                                    .foregroundStyle(MokunTheme.accent)
                                    .frame(width: 58, alignment: .leading)
                                Text(line.text)
                                    .font(MokunType.chrome(MokunType.body))
                                    .foregroundStyle(MokunTheme.ink)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                            }
                            .padding(.vertical, 4)
                            .padding(.horizontal, 6)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .help("Play from here")
                    }
                }
                .padding(12)
            }
        } else if let failure {
            MokunEmptyState(systemImage: "text.bubble", title: "No transcript", text: .verbatim(failure))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if let transcript {
            MokunEmptyState(systemImage: "text.bubble", title: "No transcript yet", text: .verbatim(Self.missingText(transcript)))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            CanvasLoadingState(text: String(localized: "Looking for a transcript"))
        }
    }

    /// Why there is none, and how one comes about — nothing is started from here.
    nonisolated static func missingText(_ transcript: MediaTranscript) -> String {
        transcript.folderTranscriptionOn
            ? String(localized: "This folder is transcribed in the background; the transcript appears when it is done.")
            : String(localized: "Ask the agent about this recording and Mokun transcribes it, or turn on transcription for its folder.")
    }

    /// 83 → "01:23", 3725 → "1:02:05".
    nonisolated static func timestamp(_ seconds: Double) -> String {
        let total = max(0, Int(seconds.rounded(.down)))
        let hours = total / 3600, minutes = (total % 3600) / 60, rest = total % 60
        return hours > 0
            ? String(format: "%d:%02d:%02d", hours, minutes, rest)
            : String(format: "%02d:%02d", minutes, rest)
    }
}

